"""One bound utterance over the existing moving-worker callback protocol."""
import asyncio
import json
import diagnostics as diag
from frame_contract import resolve_plan
from contracts import attest_ack, fail, validate_start, validate_pcm, MAX_PCM_BYTES

MAX_CHUNK_BYTES = 2 * 1024 * 1024
# After bind, the product finishes TTS (30s), issues a browser ticket (15s
# from descriptor creation), and authorizes the first transfer (15s).
# This phase stays inside entrypoint.run's existing total job deadline.
START_WAIT_SECONDS = 30 + 15 + 15
MAX_UTTERANCE_ID = 240  # validate_start's own limit for an utterance id


def early_abort(message):
    """avbryt instead of start: the id it names, or None. False for anything else.

    11 Nov 2026: the game ends a bound session that never started (a preload that ends in order, an answer
    cancelled before its first PCM message) with {"t":"avbryt"} (moving-speech-transport.mjs cancel). An avbryt
    that names an id here has no start to be compared with either, so it ends the session the same way."""
    if not isinstance(message, dict) or message.get("t") != "avbryt" or not set(message) <= {"t", "id"}:
        return False
    utterance = message.get("id")
    if utterance is None and "id" not in message:
        return None
    if isinstance(utterance, str) and 0 < len(utterance) <= MAX_UTTERANCE_ID:
        return utterance
    return False


def control(value):
    if not isinstance(value, str) or len(value) > 65536:
        fail("invalid_control")
    message = json.loads(value)
    if not isinstance(message, dict):
        fail("invalid_control")
    return message


async def serve(socket, engine, attestation, mapping, idle_seconds=15,
                start_seconds=START_WAIT_SECONDS, retain_engine=False):
    """No frame or done leaves after an abort until the render is stopped.

    Without retain_engine the engine belongs to this attempt and is killed. With it (a
    cached lease), a session that ends without an engine fault (avbryt, the callback closes
    or times out, the game breaks the protocol) aborts the render and keeps model and bank
    loaded for the next job; the PCM, plan, chunks and attestation of this session go with
    it. An engine fault, a failed abort and a cancelled job (provider cancel or the job's
    deadline) still stop the process."""
    async def send(message):
        await asyncio.wait_for(socket.send(json.dumps(message, separators=(",", ":"))), idle_seconds)

    async def receive(timeout=idle_seconds):
        return await asyncio.wait_for(socket.recv(), timeout)

    ended = False
    engine_fault = False

    def engine_failed(code):
        nonlocal engine_fault
        engine_fault = True
        fail(code)

    def wall():
        nonlocal render_started
        if render_started is not None:
            diag.record(renderWallMs=diag.elapsed(render_started))
            render_started = None

    async def stop():
        nonlocal ended
        if not ended:
            ended = True
            wall()
            with diag.phase("engineStopMs"):
                await engine.close()
            diag.record(engineAfterJob="stopped")

    async def release():
        """This session no longer uses the engine; a healthy retained engine stays loaded."""
        nonlocal ended, engine_fault
        if ended:
            return
        # The engine has one reader: a pending output read is settled before the abort drains.
        if output is not None and not output.done():
            output.cancel()
            await asyncio.gather(output, return_exceptions=True)
        if output is not None and output.done() and not output.cancelled() and output.exception() is not None:
            engine_fault = True
        if not retain_engine or engine_fault:
            await stop()
            return
        wall()
        try:
            with diag.phase("engineAbortMs"):
                await engine.abort()
        except asyncio.CancelledError:
            await stop()
            raise
        except BaseException:
            # Not drained in time or not in a known state: never reused.
            await stop()
            return
        ended = True
        diag.record(engineAfterJob="kept")

    async def aborted(utterance):
        """The game's avbryt: the render stops (a healthy retained engine stays loaded) before it is acknowledged.

        The game closes the channel right after avbryt and reads nothing more from it (moving-transport.mjs hangUp:
        a close frame follows at once), so an acknowledgement that no longer reaches it leaves the ordered end
        an ordered end. A cancelled job (provider cancel, the job's deadline) is never swallowed here."""
        await release()
        message = {"t": "done", "aborted": True} if utterance is None else {"t": "done", "id": utterance, "aborted": True}
        try:
            await send(message)
        except Exception:
            pass
        return "cancelled"

    pcm = bytearray()
    output = incoming = final_send = None
    render_started = None
    first_chunk = True
    completed = False
    cancelled = False
    try:
        try:
            measurement = await engine.prepare()
        except asyncio.CancelledError:
            raise
        except BaseException:
            engine_fault = True
            raise
        diag.record(warmupFps=measurement.get("rutor_per_s") if isinstance(measurement, dict) else None,
                    warmupFirstChunkMs=measurement.get("forsta_bit_ms") if isinstance(measurement, dict) else None)
        if (not isinstance(measurement, dict)
                or type(measurement.get("rutor_per_s")) not in (int, float)
                or not 30 <= measurement["rutor_per_s"] <= 10000):
            engine_failed("worker_below_realtime_limit")
        await send({"t": "pong", "avatar": attestation["workerAvatar"], "motor": "rorlig-9",
                    "ljud_fore_s": 0.22, "pad_after_s": 0.53, "fps": 24, "del_rutor": 12, "chunk_ack": True, "samma_ljud": False, "spar": 1,
                    "rutor_per_s": measurement["rutor_per_s"],
                    "forsta_bit_ms": measurement.get("forsta_bit_ms"),
                    "attestation": attestation})
        with diag.phase("bindWaitMs"):
            attest_ack(control(await receive()), attestation)
        with diag.phase("startWaitMs"):
            start = control(await receive(start_seconds))
        utterance = early_abort(start)
        if utterance is not False:
            return await aborted(utterance)
        frames = validate_start(start, mapping)
        plan = resolve_plan(mapping, start["karta"], frames)
        while True:
            with diag.phase("pcmReceiveMs"):
                item = await receive()
            if isinstance(item, bytes):
                if len(item) % 2 or not item or len(item) > 32768 or len(pcm) + len(item) > MAX_PCM_BYTES:
                    fail("invalid_pcm")
                pcm.extend(item)
                continue
            message = control(item)
            if message == {"t": "avbryt", "id": start["id"]}:
                return await aborted(start["id"])
            if message != {"t": "end", "id": start["id"]}:
                fail("invalid_end")
            break
        generated = validate_pcm(pcm, frames, start["fran_ruta"])
        if generated != frames:
            fail("frame_plan_length_mismatch")
        render_started = diag.clock()
        try:
            await engine.begin(start, bytes(pcm))
        except asyncio.CancelledError:
            raise
        except BaseException:
            engine_fault = True
            raise
        pcm[:] = b"\0" * len(pcm)
        next_frame = start["fran_ruta"]
        next_chunk = 0
        incoming = asyncio.create_task(socket.recv())
        while True:
            output = asyncio.create_task(engine.next())
            done, _ = await asyncio.wait((output, incoming), return_when=asyncio.FIRST_COMPLETED,
                                         timeout=idle_seconds)
            if not done:
                engine_failed("worker_output_timeout")
            # A simultaneous cancel always wins over a newly produced chunk.
            if incoming in done:
                message = control(incoming.result())
                if message != {"t": "avbryt", "id": start["id"]}:
                    fail("unexpected_input_during_render")
                return await aborted(start["id"])
            try:
                meta, data = output.result()
            except BaseException:
                engine_fault = True
                raise
            if not isinstance(meta, dict):
                engine_failed("invalid_worker_output")
            if meta.get("t") == "done":
                if data is not None or next_frame != frames:
                    engine_failed("incomplete_worker_output")
                diag.render_measurement(meta)
                if not retain_engine:
                    await stop()
                # The final send may yield while recv already accepts a cancel
                # or peer close. Neither may be discarded as successful reuse.
                final_send = asyncio.create_task(send({**meta, "id": start["id"]}))
                async def final_input():
                    final_send.cancel()
                    await asyncio.gather(final_send, return_exceptions=True)
                    message = control(incoming.result())  # Also propagates recv failure.
                    if message != {"t": "avbryt", "id": start["id"]}:
                        fail("unexpected_input_during_render")
                    return await aborted(start["id"])
                await asyncio.wait((final_send, incoming), return_when=asyncio.FIRST_COMPLETED)
                if incoming.done():
                    return await final_input()
                final_send.result()  # A failed or timed-out send cannot finish a lease.
                # Settle recv before declaring completion. If recv wins this
                # cancellation race, inspect its result rather than swallowing it.
                incoming.cancel()
                await asyncio.gather(incoming, return_exceptions=True)
                if not incoming.cancelled():
                    return await final_input()
                completed = True
                return "complete"
            if (meta.get("t") != "lapp" or not isinstance(data, bytes)
                    or type(meta.get("del")) is not int or meta["del"] != next_chunk
                    or not 0 < len(data) <= MAX_CHUNK_BYTES
                    or type(meta.get("fran")) is not int or meta["fran"] != next_frame
                    or type(meta.get("till")) is not int or not next_frame < meta["till"] <= frames
                    or meta["till"] - next_frame > 12
                    or not isinstance(meta.get("rutor"), list)
                    or len(meta["rutor"]) != meta["till"] - next_frame):
                engine_failed("invalid_worker_output")
            for index, row in enumerate(meta["rutor"], next_frame):
                if row is not None and (not isinstance(row, dict)
                        or (row.get("tagning"), row.get("ruta")) != plan[index][:2]):
                    engine_failed("worker_frame_identity_mismatch")
            next_frame = meta["till"]
            if first_chunk:
                first_chunk = False
                diag.record(receivedFirstChunkMs=diag.elapsed(render_started))
            with diag.phase("chunkSendMs"):
                await send({**meta, "id": start["id"]})
                await asyncio.wait_for(socket.send(data), idle_seconds)
            diag.add("sentFrames", len(meta["rutor"]))
            diag.add("sentChunks", 1)
            diag.add("encodedBytes", len(data))
            # One delivered chunk in flight. The game acknowledges only after
            # its bounded consumer accepts both metadata and exact binary bytes.
            with diag.phase("chunkAckWaitMs"):
                message = control(await asyncio.wait_for(incoming, idle_seconds))
            if message == {"t": "avbryt", "id": start["id"]}:
                return await aborted(start["id"])
            if (message != {"t": "ack", "id": start["id"], "del": next_chunk}
                    or type(message.get("del")) is not int):
                fail("invalid_chunk_ack")
            next_chunk += 1
            incoming = asyncio.create_task(socket.recv())
    except asyncio.CancelledError:
        # The provider cancelled the job or its deadline passed: no time to drain, stop the process.
        cancelled = True
        raise
    finally:
        wall()
        pcm[:] = b"\0" * len(pcm)
        try:
            if not (completed and retain_engine):
                if cancelled:
                    await stop()
                else:
                    await release()
        finally:
            for task in (incoming, output, final_send):
                if task is not None:
                    task.cancel()
            await asyncio.gather(*(t for t in (incoming, output, final_send) if t is not None), return_exceptions=True)
