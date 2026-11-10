"""One exclusive renderer process; only a drained generation may be reused.

Generations: every utterance has its own generation number, and a message from another
generation fails closed. A generation ends normally (done), or aborted (the parent sets
the stop event; the render stops at its next chunk and the child waits until the
utterance's GPU thread and queued compositions have finished). Either way the parent
releases it, the child answers idle, and only then may the next generation prepare.
A failure inside the child ends the process; the parent never reuses it.
"""
import asyncio
import multiprocessing
import os
import signal
from pathlib import Path
import sys
import threading
import time
import diagnostics as diag

ROOT = Path(__file__).resolve().parent
# Fixed production recipe: the desktop MIN_RUTOR=0 override is not inherited.
# bake.py renders saved takes with this same object.
RENDER_ENVIRONMENT = dict(TRADAR="4", MIN_RUTOR="30", DEL="12",
                          JAMNA="0.3", LAPP_CRF="20", OMP_NUM_THREADS="4",
                          OPENBLAS_NUM_THREADS="4", MKL_NUM_THREADS="4",
                          TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD="1",
                          HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
# The game's admission gate and session.serve both require this measured throughput.
MIN_FPS = 30
# After an abort the utterance's GPU thread stops after its current batch and its queued
# compositions finish; longer than this means the engine is not in a known state.
QUIESCE_SECONDS = 2.0
# A loaded engine's readiness (the three-second measurement, about 1.5 s, or the liveness probe,
# milliseconds) answers within this; a GPU that hangs instead of failing counts as dead.
READY_SECONDS = 10


class Aborted(Exception):
    """The parent ended this generation; the rest of the utterance is not rendered."""


def render(engine, avatar, payload, emit, stop=None):
    # This call frame (including PCM/plan/futures in Motor) is gone before done.
    start, pcm = payload
    if stop is None:
        return engine.utterance(avatar, pcm, 24000, start["karta"], emit, start["fran_ruta"])
    # Motor.utterance's own stop: its GPU loop breaks at the next frame (vendor/motor.py).
    return engine.utterance(avatar, pcm, 24000, start["karta"], emit, start["fran_ruta"], stop)


def gpu_alive(torch):
    """The loaded CUDA context answers now: one tiny op and a synchronize, no render."""
    value = torch.ones(1, device="cuda:0").add_(1).item()
    torch.cuda.synchronize()
    if value != 2:
        raise RuntimeError("engine_gpu_unresponsive")


def pool_alive(engine, seconds=5):
    """The composition pool still accepts and runs work."""
    pool = getattr(engine, "pool", None)
    if pool is not None and pool.submit(int).result(timeout=seconds) != 0:
        raise RuntimeError("engine_pool_unresponsive")


def quiesce(engine, before, seconds=QUIESCE_SECONDS):
    """After an aborted utterance: its own threads have ended and every composition it queued has run."""
    deadline = time.monotonic() + seconds
    pool = getattr(engine, "pool", None)
    pooled = set(getattr(pool, "_threads", ()))
    for thread in threading.enumerate():
        if thread in before or thread in pooled or thread is threading.current_thread():
            continue
        thread.join(max(0.0, deadline - time.monotonic()))
        if thread.is_alive():
            raise RuntimeError("engine_abort_stuck")
    if pool is not None:
        # FIFO queue: every worker takes one barrier task only after its earlier tasks finished.
        workers = pool._max_workers
        barrier = threading.Barrier(workers + 1, timeout=max(0.001, deadline - time.monotonic()))
        tasks = [pool.submit(barrier.wait) for _ in range(workers)]
        barrier.wait()
        for task in tasks:
            task.result(timeout=max(0.001, deadline - time.monotonic()))


def serve_engine(connection, engine, avatar, torch, initial, stop=None, alive=None, clock=time.monotonic):
    """Internal generation protocol only; no callback or provider credentials.

    prepared --probe--> prepared   reuse a passing measurement younger than maxAgeS after a liveness
                                   probe, otherwise measure again
    prepared --render--> rendered  done, or aborted when the parent set stop
    prepared|rendered --release--> idle
    idle --prepare(next generation)--> prepared   a fresh three-second synthetic measurement
    """
    alive = alive or (lambda: gpu_alive(torch))
    generation = 0
    last = {key: value for key, value in initial.items() if key != "_diagnostics"}
    last_at = clock()
    state = "prepared"
    connection.send((generation, "ready", initial))

    def failed(diagnostics):
        connection.send((-1, {"t": "error", "reason": "engine_failed", "_diagnostics": diagnostics.snapshot()}, None))

    while True:
        received, kind, payload = connection.recv()
        if type(received) is not int:
            raise ValueError("engine_protocol_error")
        if state == "idle":
            if received != generation + 1 or kind != "prepare" or payload is not None:
                raise ValueError("engine_protocol_error")
            generation = received
            # A cached startup number is not current readiness. Measure the same
            # fixed three-second synthetic plan again, without rebuilding Motor.
            with diag.collect() as diagnostics:
                try:
                    with diag.phase("warmupCheckMs"):
                        measurement = engine.measure(avatar)
                    last, last_at = measurement, clock()
                    diag.record(warmupCheck="measured", warmupFps=measurement.get("rutor_per_s"),
                                warmupFirstChunkMs=measurement.get("forsta_bit_ms"))
                    diag.resources(torch, engine=True)
                    connection.send((generation, "ready", {**measurement, "_diagnostics": diagnostics.snapshot()}))
                except BaseException:
                    failed(diagnostics)
                    return
            state = "prepared"
            continue
        if received != generation:
            raise ValueError("engine_protocol_error")
        if state == "prepared" and kind == "probe":
            if (type(payload) is not dict or set(payload) != {"maxAgeS"} or type(payload["maxAgeS"]) is not int
                    or not 0 <= payload["maxAgeS"] <= 3600):
                raise ValueError("engine_protocol_error")
            with diag.collect() as diagnostics:
                try:
                    age = clock() - last_at
                    speed = last.get("rutor_per_s")
                    if (type(speed) in (int, float) and speed >= MIN_FPS
                            and 0 <= age <= payload["maxAgeS"]):
                        # Same process, same loaded model and bank, a passing measurement within the
                        # window: prove that the GPU context and the composition pool answer now.
                        with diag.phase("engineProbeMs"):
                            alive()
                            pool_alive(engine)
                        measurement = last
                        diag.record(warmupCheck="reused", warmupAgeMs=age * 1000)
                    else:
                        with diag.phase("warmupCheckMs"):
                            measurement = engine.measure(avatar)
                        last, last_at = measurement, clock()
                        diag.record(warmupCheck="measured")
                    diag.record(warmupFps=measurement.get("rutor_per_s"),
                                warmupFirstChunkMs=measurement.get("forsta_bit_ms"))
                    diag.resources(torch, engine=True)
                    connection.send((generation, "ready", {**measurement, "_diagnostics": diagnostics.snapshot()}))
                except BaseException:
                    failed(diagnostics)
                    return
            continue
        if state in ("prepared", "rendered") and kind == "release" and payload is None:
            # Also from prepared: a session that ended before its render leaves nothing to drain.
            connection.send((generation, "idle", None))
            state = "idle"
            continue
        if state == "prepared" and kind == "render":
            before = set(threading.enumerate())
            with diag.collect() as diagnostics:
                def emit(metadata, data):
                    if stop is not None and stop.is_set():
                        raise Aborted()
                    connection.send((generation, metadata, data))
                try:
                    try:
                        measurement = render(engine, avatar, payload, emit, stop)
                        result = {"t": "done", **measurement}
                        diag.render_measurement(measurement)
                    except Aborted:
                        quiesce(engine, before)
                        result = {"t": "aborted"}
                    finally:
                        # The PCM and plan of this session leave the process with this generation.
                        payload = None
                    diag.resources(torch, engine=True)
                    connection.send((generation, {**result, "_diagnostics": diagnostics.snapshot()}, None))
                except BaseException:
                    failed(diagnostics)
                    return
            state = "rendered"
            continue
        raise ValueError("engine_protocol_error")


def worker(connection, bank_root, avatar, stop=None):
    sys.stdout = sys.stderr
    if hasattr(os, "setsid"):
        os.setsid()
    if hasattr(os, "sched_getaffinity"):
        os.sched_setaffinity(0, sorted(os.sched_getaffinity(0))[:4])
    os.environ.update(AVATAR_DIR=bank_root, **RENDER_ENVIRONMENT)
    with diag.collect() as diagnostics:
        try:
            # Never call vendor Motor.session/pcm_from_url/prefetch. Only the exact
            # pinned renderer plus reviewed frame-contract patches runs after bank verification.
            with diag.phase("pythonImportsMs"):
                sys.path.insert(0, str(ROOT / "vendor"))
                import motor
                import torch
                torch.set_num_threads(4)
            # Combined by design: Motor owns model, avatar and two warmup runs.
            with diag.phase("modelAvatarWarmupMs"):
                engine = motor.Motor([avatar])
            diag.record(warmupCheck="measured", warmupFps=engine.matt.get("rutor_per_s"),
                        warmupFirstChunkMs=engine.matt.get("forsta_bit_ms"))
            diag.resources(torch, engine=True)
            serve_engine(connection, engine, avatar, torch,
                         {**engine.matt, "_diagnostics": diagnostics.snapshot()}, stop)
        except BaseException:
            # No traceback, path, PCM or credential-bearing provider payloads.
            try:
                connection.send((-1, {"t": "error", "reason": "engine_failed", "_diagnostics": diagnostics.snapshot()}, None))
            except (OSError, EOFError):
                pass
        finally:
            connection.close()


def _consume(task):
    # A reader orphaned by a closed engine must not log its EOF as an unretrieved exception.
    if not task.cancelled():
        task.exception()


class ProcessEngine:
    def __init__(self, bank_root, avatar):
        context = multiprocessing.get_context("spawn")
        self.connection, child = context.Pipe()
        self.stop = context.Event()
        self.process = context.Process(target=worker, args=(child, str(bank_root), avatar, self.stop), daemon=True)
        self.process.start()
        child.close()
        self.closed = False
        self.measurement = None
        self.generation = 0
        self.state = "preparing"
        # True while the pending ready answers a measurement started between jobs.
        self.background = False
        self._reader = None
        self._close_lock = threading.Lock()

    def alive(self):
        return not self.closed and self.process.is_alive()

    async def _receive(self):
        # One reader at a time: a caller cancelled while a message is in flight (a render
        # chunk racing a cancel) leaves that message to the next receive, never to a second
        # thread reading the same pipe. The reader is dropped only once its result has been
        # read here: a cancel that lands after the reader already holds a message (the
        # engine's done racing the game's avbryt) keeps that finished reader, so abort() reads
        # the message instead of waiting for one that never comes.
        if self._reader is None:
            self._reader = asyncio.ensure_future(asyncio.to_thread(self.connection.recv))
            self._reader.add_done_callback(_consume)
        reader = self._reader
        try:
            generation, metadata, data = await asyncio.shield(reader)
        except asyncio.CancelledError:
            # Finished or not, the reader stays for the next receive.
            raise
        except BaseException:
            # The reader's own failure (a closed pipe) was read here.
            if self._reader is reader:
                self._reader = None
            raise
        if self._reader is reader:
            self._reader = None
        if type(generation) is not int or generation != self.generation:
            if generation == -1 and isinstance(metadata, dict):
                diag.merge_engine(metadata.get("_diagnostics"))
            raise ValueError("engine_generation_mismatch")
        return metadata, data

    async def _ready(self, idle=False):
        kind, measurement = await self._receive()
        if isinstance(kind, dict):
            diag.merge_engine(kind.get("_diagnostics"))
        if kind != "ready" or not isinstance(measurement, dict):
            raise ValueError("engine_start_failed")
        diag.merge_engine(measurement.get("_diagnostics"), idle=idle)
        return {key: value for key, value in measurement.items() if key != "_diagnostics"}

    async def _send_prepare(self, background):
        self.generation += 1
        self.state = "preparing"
        self.background = background
        await asyncio.to_thread(self.connection.send, (self.generation, "prepare", None))

    async def prepare(self, reuse_seconds=None):
        """Ready for one utterance. A measurement that ran between jobs is reused only within
        reuse_seconds and only after the child proves that its GPU and pool answer now.

        On a loaded engine (the measurement between jobs, the liveness probe) a GPU that hangs
        instead of failing would hold the job until its deadline: past READY_SECONDS the engine
        counts as dead and is stopped here, before the session sends pong."""
        if self.closed or self.state not in ("preparing", "prepared", "idle"):
            raise ValueError("engine_state_mismatch")
        if self.state == "prepared":
            return self.measurement
        if self.state == "idle":
            await self._send_prepare(False)
        background = self.background
        try:
            # Generation 0 is the first start, which loads model and bank (about a minute) within
            # the job's own deadline. Every later measurement runs on the loaded engine.
            self.measurement = await asyncio.wait_for(self._ready(idle=background),
                                                      READY_SECONDS if self.generation else None)
            self.background = False
            if background and reuse_seconds is not None:
                self.state = "probing"
                await asyncio.to_thread(self.connection.send, (self.generation, "probe", {"maxAgeS": int(reuse_seconds)}))
                self.measurement = await asyncio.wait_for(self._ready(), READY_SECONDS)
        except TimeoutError:
            await self.close()
            raise ValueError("engine_unresponsive") from None
        self.state = "prepared"
        return self.measurement

    async def begin(self, start, pcm):
        if self.closed or self.state != "prepared":
            raise ValueError("engine_state_mismatch")
        self.state = "rendering"
        # Cleared before the render exists, so an abort right after begin is never lost.
        self.stop.clear()
        await asyncio.to_thread(self.connection.send, (self.generation, "render", (start, pcm)))

    async def next(self):
        if self.closed or self.state != "rendering":
            raise ValueError("engine_state_mismatch")
        metadata, data = await self._receive()
        if isinstance(metadata, dict):
            diag.merge_engine(metadata.get("_diagnostics"))
            metadata = {key: value for key, value in metadata.items() if key != "_diagnostics"}
            if metadata.get("t") == "done":
                self.state = "completed"
            elif metadata.get("t") == "aborted":
                raise ValueError("engine_state_mismatch")
        return metadata, data

    async def _release(self, remeasure):
        await asyncio.to_thread(self.connection.send, (self.generation, "release", None))
        if await self._receive() != ("idle", None):
            raise ValueError("engine_state_mismatch")
        self.measurement = None
        self.state = "idle"
        if remeasure:
            # The next job's readiness measurement runs now, while no job waits for it.
            await self._send_prepare(True)

    async def finish(self, remeasure=True):
        if self.closed or self.state != "completed":
            raise ValueError("engine_state_mismatch")
        await self._release(remeasure)

    async def abort(self, remeasure=True):
        """End this generation without its result and keep the process loaded.

        Before a render there is nothing to stop. During one, the stop event ends it at the
        next chunk; the chunks still in the pipe are read and dropped until the child reports
        aborted (or done, when it finished first). Any other message fails like next()."""
        if self.closed or self.state not in ("prepared", "rendering", "completed"):
            raise ValueError("engine_state_mismatch")
        if self.state == "rendering":
            self.stop.set()
            while True:
                metadata, data = await self._receive()
                data = None
                if not isinstance(metadata, dict):
                    raise ValueError("engine_state_mismatch")
                diag.merge_engine(metadata.get("_diagnostics"))
                if metadata.get("t") in ("done", "aborted"):
                    break
                if metadata.get("t") != "lapp":
                    raise ValueError("engine_state_mismatch")
            self.state = "completed"
        await self._release(remeasure)

    async def close(self):
        # Await process death even if a second cancellation arrives during cleanup.
        task = asyncio.create_task(asyncio.to_thread(self.close_sync))
        interrupted = False
        while not task.done():
            try:
                await asyncio.shield(task)
            except asyncio.CancelledError:
                interrupted = True
        task.result()
        if interrupted:
            raise asyncio.CancelledError()

    def close_sync(self):
        with self._close_lock:
            self._close_sync()

    def _close_sync(self):
        if self.closed:
            return
        if self.process.is_alive():
            try:
                if hasattr(os, "getpgid") and os.getpgid(self.process.pid) == self.process.pid:
                    os.killpg(self.process.pid, signal.SIGTERM)
                else:
                    self.process.terminate()
            except ProcessLookupError:
                pass
        self.process.join(3)
        if self.process.is_alive():
            try:
                if hasattr(os, "getpgid") and os.getpgid(self.process.pid) == self.process.pid:
                    os.killpg(self.process.pid, signal.SIGKILL)
                else:
                    self.process.kill()
            except ProcessLookupError:
                pass
            self.process.join(3)
        self.connection.close()
        if self.process.is_alive():
            raise RuntimeError("owned_engine_did_not_stop")
        self.closed = True
        self.state = "closed"
