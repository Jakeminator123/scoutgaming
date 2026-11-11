import asyncio
from concurrent.futures import ThreadPoolExecutor
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import time
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import diagnostics as diag
import engine
import entrypoint
from engine_cache import EngineCache
from test_contracts import H, job


class RunDiagnostics(unittest.IsolatedAsyncioTestCase):
    def setup_run(self, stack, *, prepare=None, verify=None, connect=None):
        engine=SimpleNamespace(prepare=prepare or AsyncMock(return_value={}), close=AsyncMock())
        stack.enter_context(patch.object(entrypoint,"verify_release",return_value=H))
        stack.enter_context(patch.object(entrypoint,"verify_bank",verify or Mock(return_value={})))
        models=stack.enter_context(patch.object(entrypoint,"verify_models"))
        factory=stack.enter_context(patch.object(entrypoint,"ProcessEngine",return_value=engine))
        socket=SimpleNamespace(__aenter__=AsyncMock(return_value=object()),__aexit__=AsyncMock(return_value=False))
        class Connection:
            async def __aenter__(self): return await socket.__aenter__()
            async def __aexit__(self,*args): return await socket.__aexit__(*args)
        stack.enter_context(patch.dict(sys.modules,{"websockets":SimpleNamespace(connect=connect or Mock(return_value=Connection()))}))
        serve=stack.enter_context(patch.object(entrypoint,"serve",AsyncMock(return_value="complete")))
        return engine,models,factory,serve,socket

    async def test_cache_hit_reuses_the_live_engine_s_verification_and_finishes_after_socket_exit(self):
        with contextlib.ExitStack() as stack:
            engine,models,factory,serve,socket=self.setup_run(stack)
            engine.closed=False
            engine.finish=AsyncMock()
            cache=EngineCache()
            paths=[]
            def verify(*args):
                paths.append(args[2])
                return {"takes":{"clip-x":[0]}}
            bank=stack.enter_context(patch.object(entrypoint,"verify_bank",side_effect=verify))
            async def finish():
                self.assertEqual(socket.__aexit__.await_count,engine.finish.await_count)
            engine.finish.side_effect=finish
            try:
                for index in range(2):
                    with diag.collect() as collector:
                        self.assertEqual(await entrypoint.run({"id":f"job-{index}","input":job()},"/unused","https://engine.example",cache),"complete")
                        snapshot=collector.snapshot()
                    self.assertEqual(snapshot["modelCache"],"miss" if index==0 else "hit")
                    self.assertEqual((snapshot["bankVerify"],snapshot["modelsVerify"]),("verified",)*2 if index==0 else ("memo",)*2)
                    self.assertEqual(snapshot["engineAfterJob"],"kept")
                    if index:
                        # Nothing on disk is hashed again for the engine that already holds it in memory.
                        for key in ("bankExtractVerifyMs","modelsVerifyMs","bankArchiveCacheVerifyMs","engineSpawnMs"):
                            self.assertIsNone(snapshot[key],key)
                        self.assertGreaterEqual(snapshot["releaseVerifyMs"],0)
                    self.assertEqual(serve.await_args.args[3],{"takes":{"clip-x":[0]}})
                self.assertEqual(bank.call_count,1)
                self.assertEqual(models.call_count,1)
                self.assertEqual(factory.call_count,1)
                self.assertTrue(paths[0].parent.exists())
                self.assertIsNone(cache.active)
                engine.close.assert_not_awaited()
            finally:
                await cache.close()
            self.assertFalse(paths[0].parent.exists())

    async def test_a_new_bank_identity_verifies_again_and_its_failure_evicts_the_old_model(self):
        for field in ("avatarSha256","bankReceiptSha256","sourceSetSha256","profileRevision"):
            with self.subTest(field=field),contextlib.ExitStack() as stack:
                engine,models,factory,serve,socket=self.setup_run(stack)
                engine.closed=False
                engine.finish=AsyncMock()
                cache=EngineCache()
                await entrypoint.run({"id":"one","input":job()},"/unused","https://engine.example",cache)
                path=Path(cache.temporary.name)
                changed=job()
                changed["binding"][field]="b"*64
                stack.enter_context(patch.object(entrypoint,"verify_models",side_effect=ValueError("model_bytes_changed")))
                with self.assertRaisesRegex(ValueError,"model_bytes_changed"):
                    await entrypoint.run({"id":"two","input":changed},"/unused","https://engine.example",cache)
                engine.close.assert_awaited_once()
                self.assertFalse(path.exists())
                self.assertIsNone(cache.engine)
                self.assertIsNone(cache.verified)

    async def test_a_prepared_engine_whose_callback_never_opened_is_kept(self):
        with contextlib.ExitStack() as stack:
            engine,models,factory,serve,socket=self.setup_run(stack,connect=Mock(side_effect=OSError("private callback")))
            engine.closed=False
            engine.abort=AsyncMock()
            cache=EngineCache()
            with diag.collect() as collector:
                with self.assertRaises(OSError):
                    await entrypoint.run({"id":"one","input":job()},"/unused","https://engine.example",cache)
                snapshot=collector.snapshot()
            engine.abort.assert_awaited_once()
            engine.close.assert_not_awaited()
            self.assertIs(cache.engine,engine)
            self.assertIsNone(cache.active)
            self.assertEqual(snapshot["engineAfterJob"],"kept")
            serve.assert_not_awaited()
            engine.abort.side_effect=ValueError("engine_state_mismatch")
            with self.assertRaises(OSError):
                await entrypoint.run({"id":"two","input":job()},"/unused","https://engine.example",cache)
            engine.close.assert_awaited_once()
            self.assertIsNone(cache.engine)

    async def test_the_job_deadline_before_the_callback_stops_the_engine_but_the_callback_timeout_keeps_it(self):
        class Hanging:
            async def __aenter__(self): await asyncio.Future()
            async def __aexit__(self,*args): return False
        short=job()
        short["ttlSeconds"]=1
        for name,connect,kept in (("job deadline",Mock(return_value=Hanging()),False),
                                  ("callback open_timeout",Mock(side_effect=TimeoutError()),True)):
            with self.subTest(name),contextlib.ExitStack() as stack:
                engine,models,factory,serve,socket=self.setup_run(stack,connect=connect)
                engine.closed=False
                engine.abort=AsyncMock()
                cache=EngineCache()
                with diag.collect() as collector:
                    # Outside asyncio.timeout the job's deadline is a TimeoutError, like the callback's own.
                    with self.assertRaises(TimeoutError):
                        await asyncio.wait_for(entrypoint.run({"id":"one","input":short},"/unused",
                                                              "https://engine.example",cache),5)
                    snapshot=collector.snapshot()
                serve.assert_not_awaited()
                self.assertIsNone(cache.active)
                if kept:
                    engine.abort.assert_awaited_once()
                    engine.close.assert_not_awaited()
                    self.assertIs(cache.engine,engine)
                    self.assertEqual(snapshot["engineAfterJob"],"kept")
                    await cache.close()
                else:
                    engine.abort.assert_not_awaited()
                    engine.close.assert_awaited_once()
                    self.assertIsNone(cache.engine)
                    self.assertEqual(snapshot["engineAfterJob"],"stopped")

    async def test_failed_release_check_also_evicts_idle_model(self):
        for name,code in (("verify_release","release_file_changed"),):
            with self.subTest(name=name),contextlib.ExitStack() as stack:
                engine,models,factory,serve,socket=self.setup_run(stack)
                engine.closed=False
                engine.finish=AsyncMock()
                cache=EngineCache()
                await entrypoint.run({"id":"one","input":job()},"/unused","https://engine.example",cache)
                path=Path(cache.temporary.name)
                stack.enter_context(patch.object(entrypoint,name,side_effect=ValueError(code)))
                with self.assertRaisesRegex(ValueError,code):
                    await entrypoint.run({"id":"two","input":job()},"/unused","https://engine.example",cache)
                engine.close.assert_awaited_once()
                self.assertFalse(path.exists())
                self.assertIsNone(cache.engine)

    async def test_cancelled_or_timed_out_cached_job_is_never_returned_idle(self):
        for failure in (asyncio.CancelledError(),TimeoutError()):
            with self.subTest(kind=type(failure).__name__),contextlib.ExitStack() as stack:
                engine,models,factory,serve,socket=self.setup_run(stack)
                engine.closed=False
                engine.finish=AsyncMock()
                cache=EngineCache()
                serve.side_effect=failure
                with self.assertRaises(type(failure)):
                    await entrypoint.run({"id":"one","input":job()},"/unused","https://engine.example",cache)
                engine.finish.assert_not_awaited()
                engine.close.assert_awaited_once()
                self.assertIsNone(cache.engine)

    async def test_callback_cleanup_failure_evicts_instead_of_finish(self):
        with contextlib.ExitStack() as stack:
            engine,models,factory,serve,socket=self.setup_run(stack)
            engine.closed=False
            engine.finish=AsyncMock()
            socket.__aexit__.side_effect=OSError("close failure")
            cache=EngineCache()
            with self.assertRaises(OSError):
                await entrypoint.run({"id":"one","input":job()},"/unused","https://engine.example",cache)
            engine.finish.assert_not_awaited()
            engine.close.assert_awaited_once()
            self.assertIsNone(cache.engine)

    async def test_valid_run_records_only_completed_stages_and_keeps_close_order(self):
        with contextlib.ExitStack() as stack, diag.collect() as collector:
            engine,models,factory,serve,socket=self.setup_run(stack)
            self.assertEqual(await entrypoint.run({"id":"actual","input":job()},"/unused","https://engine.example"),"complete")
            snapshot=collector.snapshot()
        self.assertEqual(snapshot["releaseSha256"],H)
        self.assertEqual(snapshot["bankArchiveCache"],"not_requested")
        for key in ("releaseVerifyMs","bankExtractVerifyMs","modelsVerifyMs","engineSpawnMs","enginePrepareMs","callbackConnectMs","engineStopMs"):
            self.assertGreaterEqual(snapshot[key],0,key)
        self.assertNotIn("engine.example",json.dumps(snapshot))
        self.assertEqual(engine.close.await_count,1)
        models.assert_called_once()
        serve.assert_awaited_once()
        socket.__aexit__.assert_awaited_once()

    async def test_failed_verification_does_not_load_models_or_hide_original_error(self):
        with contextlib.ExitStack() as stack, diag.collect() as collector:
            engine,models,factory,serve,socket=self.setup_run(stack,verify=Mock(side_effect=ValueError("bank_bytes_changed")))
            with self.assertRaisesRegex(ValueError,"bank_bytes_changed"):
                await entrypoint.run({"id":"actual","input":job()},"/unused","https://engine.example")
            snapshot=collector.snapshot()
        self.assertEqual(snapshot["firstFailedPhase"],"bankExtractVerifyMs")
        self.assertIsNone(snapshot["modelsVerifyMs"])
        models.assert_not_called()
        factory.assert_not_called()

    async def test_cancel_during_prepare_closes_engine_and_records_partial_phase(self):
        entered=asyncio.Event()
        async def prepare():
            entered.set()
            await asyncio.Future()
        with contextlib.ExitStack() as stack, diag.collect() as collector:
            engine,models,factory,serve,socket=self.setup_run(stack,prepare=prepare)
            task=asyncio.create_task(entrypoint.run({"id":"actual","input":job()},"/unused","https://engine.example"))
            await entered.wait()
            task.cancel()
            with self.assertRaises(asyncio.CancelledError): await task
            snapshot=collector.snapshot()
        self.assertEqual(snapshot["firstFailedPhase"],"enginePrepareMs")
        self.assertGreaterEqual(snapshot["enginePrepareMs"],0)
        self.assertGreaterEqual(snapshot["engineStopMs"],0)
        engine.close.assert_awaited_once()
        serve.assert_not_awaited()

    async def test_connection_failure_is_timed_and_always_closes_owned_engine(self):
        with contextlib.ExitStack() as stack, diag.collect() as collector:
            engine,models,factory,serve,socket=self.setup_run(stack,connect=Mock(side_effect=OSError("private callback")))
            with self.assertRaises(OSError):
                await entrypoint.run({"id":"actual","input":job()},"/unused","https://engine.example")
            snapshot=collector.snapshot()
        self.assertEqual(snapshot["firstFailedPhase"],"callbackConnectMs")
        self.assertGreaterEqual(snapshot["callbackConnectMs"],0)
        engine.close.assert_awaited_once()
        self.assertNotIn("private",json.dumps(snapshot))


class StreamMotor:
    """Real chunk metadata for session.serve, one chunk per 50 ms, data bound to this utterance's PCM;
    honours stopp like vendor Motor. Records every PCM it rendered."""
    def __init__(self):
        self.pool=ThreadPoolExecutor(2)
    def measure(self, avatar):
        return {"rutor_per_s":39,"forsta_bit_ms":12}
    def utterance(self, avatar, pcm, rate, plan, emit, first, stopp=None):
        rows=[(take,start+offset) for take,start,count in plan for offset in range(count)]
        digest=hashlib.sha256(pcm).digest()
        for chunk,low in enumerate(range(first,len(rows),12)):
            high=min(low+12,len(rows))
            if stopp is not None and stopp.is_set():
                break
            time.sleep(.05)
            data=self.pool.submit(lambda: digest).result()
            emit({"t":"lapp","del":chunk,"fran":low,"till":high,
                  "rutor":[{"tagning":take,"ruta":frame,"rect":[0,0,2,2]} for take,frame in rows[low:high]]},data)
        return {"rutor":len(rows),"fran":first,"ms":1,"rutor_per_s":1000,"forsta_bit_ms":1}


def stream_worker(connection, bank_root, avatar, stop=None):
    if hasattr(os,"setsid"): os.setsid()
    try:
        engine.serve_engine(connection,StreamMotor(),avatar,
            SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda:False)),
            {"rutor_per_s":45,"forsta_bit_ms":20},stop,alive=lambda:None)
    except EOFError:
        pass
    finally:
        connection.close()


def hung_probe_stream_worker(connection, bank_root, avatar, stop=None):
    """Serves one job, then its GPU hangs in the liveness probe instead of failing."""
    if hasattr(os,"setsid"): os.setsid()
    try:
        engine.serve_engine(connection,StreamMotor(),avatar,
            SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda:False)),
            {"rutor_per_s":45,"forsta_bit_ms":20},stop,alive=lambda:time.sleep(60))
    except EOFError:
        pass
    finally:
        connection.close()


class AbortKeepsEngine(unittest.IsolatedAsyncioTestCase):
    async def test_a_hanging_liveness_probe_refuses_the_next_job_before_pong(self):
        from test_session import Socket, START, TAKE
        mapping={"takes":{TAKE:list(range(42))}}
        sockets=[]
        def connect(*args,**kwargs):
            socket=sockets[-1]
            class Connection:
                async def __aenter__(self): return socket
                async def __aexit__(self,*args): return False
            return Connection()
        cache=EngineCache()
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.object(entrypoint,"verify_release",return_value=H))
            stack.enter_context(patch.object(entrypoint,"verify_bank",return_value=mapping))
            stack.enter_context(patch.object(entrypoint,"verify_models"))
            stack.enter_context(patch.object(engine,"worker",hung_probe_stream_worker))
            stack.enter_context(patch.object(engine,"READY_SECONDS",.5))
            connector=Mock(side_effect=connect)
            stack.enter_context(patch.dict(sys.modules,{"websockets":SimpleNamespace(connect=connector)}))
            try:
                attestation={**job()["binding"],"jobId":"job-1"}
                pcm=bytes(48000)
                sockets.append(Socket([{"t":"bind","attestation":attestation},START,pcm[:24000],pcm[24000:],
                                       {"t":"end","id":START["id"]}]))
                self.assertEqual(await asyncio.wait_for(entrypoint.run({"id":"job-1","input":job()},"/unused",
                    "https://engine.example",cache),10),"complete")
                process=cache.engine.process
                with diag.collect() as second:
                    with self.assertRaisesRegex(ValueError,"engine_unresponsive"):
                        await asyncio.wait_for(entrypoint.run({"id":"job-2","input":job()},"/unused",
                            "https://engine.example",cache),10)
                    second=second.snapshot()
                # Refused before the callback opened: no pong, no binding, no frames.
                self.assertEqual(connector.call_count,1)
                self.assertEqual(second["engineAfterJob"],"stopped")
                self.assertEqual(second["firstFailedPhase"],"enginePrepareMs")
                self.assertIsNone(cache.engine)
                self.assertFalse(process.is_alive())
            finally:
                await cache.close()


    async def test_abort_mid_render_then_next_job_hits_the_same_loaded_engine_without_residue(self):
        from test_session import Socket, START, TAKE
        mapping={"takes":{TAKE:list(range(42))}}
        sockets=[]
        def connect(*args,**kwargs):
            socket=sockets[-1]
            class Connection:
                async def __aenter__(self): return socket
                async def __aexit__(self,*args): return False
            return Connection()
        def script(job_id,pcm,abort_after_first):
            attestation={**job()["binding"],"jobId":job_id}
            class Script(Socket):
                async def send(self,value):
                    await Socket.send(self,value)
                    if abort_after_first and isinstance(value,bytes):
                        # The game acknowledges nothing more and aborts after the first chunk.
                        self.messages.get_nowait()
                        self.messages.put_nowait(json.dumps({"t":"avbryt","id":START["id"]}))
            return Script([{"t":"bind","attestation":attestation},START,pcm[:24000],pcm[24000:],{"t":"end","id":START["id"]}])
        cache=EngineCache()
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.object(entrypoint,"verify_release",return_value=H))
            bank=stack.enter_context(patch.object(entrypoint,"verify_bank",return_value=mapping))
            models=stack.enter_context(patch.object(entrypoint,"verify_models"))
            stack.enter_context(patch.object(engine,"worker",stream_worker))
            stack.enter_context(patch.dict(sys.modules,{"websockets":SimpleNamespace(connect=connect)}))
            try:
                first_pcm,second_pcm=bytes(48000),bytes(range(256))*187+bytes(128)
                sockets.append(script("job-1",first_pcm,True))
                with diag.collect() as first:
                    self.assertEqual(await asyncio.wait_for(entrypoint.run({"id":"job-1","input":job()},"/unused",
                        "https://engine.example",cache),10),"cancelled")
                    first=first.snapshot()
                pid=cache.engine.process.pid
                self.assertEqual(first["engineAfterJob"],"kept")
                self.assertGreaterEqual(first["engineAbortMs"],0)
                self.assertIsNone(first["renderFrames"],"the render was stopped, not completed")
                self.assertEqual(sockets[0].sent[-1],{"t":"done","id":START["id"],"aborted":True})
                self.assertEqual(sum(isinstance(item,bytes) for item in sockets[0].sent),1)
                self.assertIsNone(cache.active)

                sockets.append(script("job-2",second_pcm,False))
                with diag.collect() as second:
                    self.assertEqual(await asyncio.wait_for(entrypoint.run({"id":"job-2","input":job()},"/unused",
                        "https://engine.example",cache),10),"complete")
                    second=second.snapshot()
                self.assertEqual(cache.engine.process.pid,pid)
                self.assertEqual((second["modelCache"],second["bankVerify"],second["modelsVerify"],second["warmupCheck"]),
                                 ("hit","memo","memo","reused"))
                self.assertGreaterEqual(second["idleWarmupMs"],0)
                self.assertIsNone(second["warmupCheckMs"])
                self.assertEqual(second["engineAfterJob"],"kept")
                chunks=[item for item in sockets[1].sent if isinstance(item,bytes)]
                # Every chunk of the second job was rendered from its own PCM, none from the aborted one.
                self.assertEqual(chunks,[hashlib.sha256(second_pcm).digest()]*4)
                self.assertEqual(sockets[1].sent[-1]["t"],"done")
                self.assertEqual(sockets[1].sent[0]["attestation"]["jobId"],"job-2")
                self.assertEqual((bank.call_count,models.call_count),(1,1))
            finally:
                await cache.close()
        self.assertIsNone(cache.engine)

    async def test_abort_before_start_is_a_cancelled_job_and_the_next_job_hits_the_loaded_engine(self):
        # 11 Nov 2026: a preload that ends in order sends {"t":"avbryt"} to a bound worker waiting for start, and
        # closes the channel at once. Before, that was invalid_start: the engine was kept but the job failed.
        from test_session import Socket, START, TAKE
        mapping={"takes":{TAKE:list(range(42))}}
        sockets=[]
        def connect(*args,**kwargs):
            socket=sockets[-1]
            class Connection:
                async def __aenter__(self): return socket
                async def __aexit__(self,*args): return False
            return Connection()
        class ClosedAfterAbort(Socket):
            async def send(self,value):
                if isinstance(value,str) and json.loads(value).get("aborted"):
                    raise ConnectionError("received 1000 (OK)")
                await Socket.send(self,value)
        cache=EngineCache()
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.object(entrypoint,"verify_release",return_value=H))
            stack.enter_context(patch.object(entrypoint,"verify_bank",return_value=mapping))
            stack.enter_context(patch.object(entrypoint,"verify_models"))
            stack.enter_context(patch.object(engine,"worker",stream_worker))
            stack.enter_context(patch.dict(sys.modules,{"websockets":SimpleNamespace(connect=connect)}))
            try:
                attestation=lambda job_id:{**job()["binding"],"jobId":job_id}
                sockets.append(ClosedAfterAbort([{"t":"bind","attestation":attestation("job-1")},{"t":"avbryt"}]))
                with diag.collect() as first:
                    self.assertEqual(await asyncio.wait_for(entrypoint.run({"id":"job-1","input":job()},"/unused",
                        "https://engine.example",cache),10),"cancelled")
                    first=first.snapshot()
                self.assertEqual(first["engineAfterJob"],"kept")
                self.assertIsNone(first["firstFailedPhase"])
                pid=cache.engine.process.pid
                self.assertIsNone(cache.active)

                pcm=bytes(48000)
                sockets.append(Socket([{"t":"bind","attestation":attestation("job-2")},START,pcm[:24000],pcm[24000:],
                                       {"t":"end","id":START["id"]}]))
                with diag.collect() as second:
                    self.assertEqual(await asyncio.wait_for(entrypoint.run({"id":"job-2","input":job()},"/unused",
                        "https://engine.example",cache),10),"complete")
                    second=second.snapshot()
                self.assertEqual(cache.engine.process.pid,pid)
                self.assertEqual(second["modelCache"],"hit")
            finally:
                await cache.close()
        self.assertIsNone(cache.engine)


class HandlerDiagnostics(unittest.TestCase):
    def test_cli_failure_reports_fixed_code_and_safe_partial_timings(self):
        async def failed(*args):
            with diag.phase("modelsVerifyMs"):
                raise ValueError("https://private?token=secret")
        output=io.StringIO()
        with patch.object(entrypoint,"run",failed),patch.object(sys,"stderr",output):
            result=entrypoint.handler({"id":"private-job","input":{"token":"secret"}})
        self.assertEqual(result["status"],"failed")
        self.assertEqual(result["code"],"moving_worker_failed")
        self.assertEqual(result["diagnostics"]["firstFailedPhase"],"modelsVerifyMs")
        self.assertEqual(result["diagnostics"],json.loads(output.getvalue())["diagnostics"])
        self.assertNotIn("private",output.getvalue()+json.dumps(result))
