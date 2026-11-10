import asyncio
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import queue
import sys
import threading
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import engine
import diagnostics as diag

def idle_worker(connection, bank_root, avatar, stop=None):
    if hasattr(os,"setsid"):
        os.setsid()
    connection.send((0,"ready",{"rutor_per_s":45.9,"forsta_bit_ms":496}))
    while True:
        time.sleep(1)

def measured_worker(connection, bank_root, avatar, stop=None):
    connection.send((0,"ready", {"rutor_per_s":45.9,"forsta_bit_ms":496,
                              "_diagnostics":{"warmupFps":45.9,"gpuName":"NVIDIA A40","callback":"private"}}))
    connection.recv()
    connection.send((0,{"t":"done","rutor":42,"_diagnostics":{"encodeMs":120,"renderMs":900,"nonce":"private"}},None))
    connection.close()


class SyntheticMotor:
    def measure(self, avatar):
        return {"rutor_per_s":39,"forsta_bit_ms":12}
    def utterance(self, avatar, pcm, rate, plan, emit, first, stopp=None):
        emit({"t":"lapp","source":plan[0],"fran":first},pcm)
        if pcm==b"fail-after-chunk":
            raise ValueError("hidden_composition_failed")
        return {"rutor":1,"ms":1,"rutor_per_s":1000}


def reusable_worker(connection, bank_root, avatar, stop=None):
    if hasattr(os,"setsid"): os.setsid()
    try:
        engine.serve_engine(connection,SyntheticMotor(),avatar,
            SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda:False)),
            {"rutor_per_s":45,"forsta_bit_ms":20},stop,alive=lambda:None)
    except EOFError:
        pass
    finally:
        connection.close()


def dead_gpu_worker(connection, bank_root, avatar, stop=None):
    if hasattr(os,"setsid"): os.setsid()
    def dead():
        raise RuntimeError("engine_gpu_unresponsive")
    try:
        engine.serve_engine(connection,SyntheticMotor(),avatar,
            SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda:False)),
            {"rutor_per_s":45,"forsta_bit_ms":20},stop,alive=dead)
    except EOFError:
        pass
    finally:
        connection.close()


class AbortableMotor:
    """Twenty chunks from a GPU-like thread through a composition pool; honours stopp like vendor Motor."""
    def __init__(self):
        self.pool=ThreadPoolExecutor(2)
    def measure(self, avatar):
        return {"rutor_per_s":39,"forsta_bit_ms":12}
    def utterance(self, avatar, pcm, rate, plan, emit, first, stopp=None):
        produced=queue.Queue()
        def gpu():
            for index in range(20):
                if stopp is not None and stopp.is_set():
                    break
                time.sleep(.02)
                produced.put(self.pool.submit(lambda: (plan[0],pcm)))
            produced.put(None)
        thread=threading.Thread(target=gpu,daemon=True)
        thread.start()
        count=0
        while (item:=produced.get()) is not None:
            source,data=item.result()
            emit({"t":"lapp","source":source,"del":count},data)
            count+=1
        thread.join()
        return {"rutor":count,"ms":1,"rutor_per_s":1000}


def abortable_worker(connection, bank_root, avatar, stop=None):
    if hasattr(os,"setsid"): os.setsid()
    try:
        engine.serve_engine(connection,AbortableMotor(),avatar,
            SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda:False)),
            {"rutor_per_s":45,"forsta_bit_ms":20},stop,alive=lambda:None)
    except EOFError:
        pass
    finally:
        connection.close()


def hung_probe_worker(connection, bank_root, avatar, stop=None):
    """The GPU hangs instead of failing: the liveness probe never returns."""
    if hasattr(os,"setsid"): os.setsid()
    try:
        engine.serve_engine(connection,SyntheticMotor(),avatar,
            SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda:False)),
            {"rutor_per_s":45,"forsta_bit_ms":20},stop,alive=lambda:time.sleep(60))
    except EOFError:
        pass
    finally:
        connection.close()


class HangingMeasureMotor(SyntheticMotor):
    def measure(self, avatar):
        time.sleep(60)


def hung_measure_worker(connection, bank_root, avatar, stop=None):
    """The GPU hangs in the measurement between jobs."""
    if hasattr(os,"setsid"): os.setsid()
    try:
        engine.serve_engine(connection,HangingMeasureMotor(),avatar,
            SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda:False)),
            {"rutor_per_s":45,"forsta_bit_ms":20},stop,alive=lambda:None)
    except EOFError:
        pass
    finally:
        connection.close()


def stale_worker(connection, bank_root, avatar, stop=None):
    connection.send((0,"ready",{"rutor_per_s":45}))
    connection.recv()
    connection.send((99,{"t":"done"},None))
    time.sleep(10)


def stalled_reuse_worker(connection, bank_root, avatar, stop=None):
    if hasattr(os,"setsid"): os.setsid()
    connection.send((0,"ready",{"rutor_per_s":45}))
    connection.recv()
    connection.send((0,{"t":"done"},None))
    connection.recv()
    connection.send((0,"idle",None))
    connection.recv()
    time.sleep(60)

class OwnedProcess(unittest.IsolatedAsyncioTestCase):
    async def test_failed_utterance_never_reaches_reusable_idle(self):
        with patch.object(engine,"worker",reusable_worker):
            owned=engine.ProcessEngine("unused","dragan")
        try:
            await asyncio.wait_for(owned.prepare(),5)
            await owned.begin({"karta":[1],"fran_ruta":2},b"fail-after-chunk")
            self.assertEqual((await owned.next())[0]["t"],"lapp")
            with self.assertRaisesRegex(ValueError,"engine_generation_mismatch"):
                await owned.next()
            with self.assertRaisesRegex(ValueError,"engine_state_mismatch"):
                await owned.finish()
        finally:
            await owned.close()
        self.assertFalse(owned.process.is_alive())

    async def test_cancelled_reuse_prepare_is_reaped_before_new_process(self):
        with patch.object(engine,"worker",stalled_reuse_worker):
            owned=engine.ProcessEngine("unused","dragan")
        await asyncio.wait_for(owned.prepare(),5)
        await owned.begin({},b"pcm")
        await owned.next()
        await owned.finish()
        waiting=asyncio.create_task(owned.prepare())
        await asyncio.sleep(.02)
        waiting.cancel()
        with self.assertRaises(asyncio.CancelledError): await waiting
        await owned.close()
        self.assertFalse(owned.process.is_alive())
        self.assertTrue(owned.closed)
        with self.assertRaisesRegex(ValueError,"engine_state_mismatch"):
            await owned.prepare()

    async def test_two_distinct_utterances_share_process_but_not_payload_or_measurement(self):
        with patch.object(engine,"worker",reusable_worker):
            owned=engine.ProcessEngine("unused","dragan")
        pid=owned.process.pid
        try:
            for index in range(2):
                with diag.collect() as collector:
                    readiness=await asyncio.wait_for(owned.prepare(300),5)
                    self.assertEqual(readiness["rutor_per_s"],45 if index==0 else 39)
                    payload=b"first-pcm" if index==0 else b"different-pcm"
                    await owned.begin({"karta":[index],"fran_ruta":index},payload)
                    self.assertEqual(await owned.next(),({"t":"lapp","source":index,"fran":index},payload))
                    self.assertEqual((await owned.next())[0]["t"],"done")
                    await asyncio.wait_for(owned.finish(),2)
                    # The next readiness measurement already runs, between the jobs.
                    self.assertEqual(owned.state,"preparing")
                    self.assertTrue(owned.background)
                    self.assertIsNone(owned.measurement)
                    snapshot=collector.snapshot()
                    if index:
                        # Measured after the first job, reused after a liveness probe: not on this job's path.
                        self.assertGreaterEqual(snapshot["idleWarmupMs"],0)
                        self.assertIsNone(snapshot["warmupCheckMs"])
                        self.assertEqual(snapshot["warmupCheck"],"reused")
                        self.assertGreaterEqual(snapshot["engineProbeMs"],0)
                        self.assertGreaterEqual(snapshot["warmupAgeMs"],0)
                        self.assertIsNone(snapshot["modelAvatarWarmupMs"])
                    self.assertEqual(owned.process.pid,pid)
        finally:
            await owned.close()
        self.assertFalse(owned.process.is_alive())

    async def test_an_old_or_slow_measurement_is_measured_again_before_the_next_job(self):
        with patch.object(engine,"worker",reusable_worker):
            owned=engine.ProcessEngine("unused","dragan")
        try:
            await asyncio.wait_for(owned.prepare(300),5)
            await owned.begin({"karta":[0],"fran_ruta":0},b"pcm")
            await owned.next(); await owned.next()
            await owned.finish()
            with diag.collect() as collector:
                # A window of zero seconds: the measurement after the last job is already too old.
                self.assertEqual((await asyncio.wait_for(owned.prepare(0),5))["rutor_per_s"],39)
                snapshot=collector.snapshot()
            self.assertEqual(snapshot["warmupCheck"],"measured")
            self.assertGreaterEqual(snapshot["warmupCheckMs"],0)
            self.assertIsNone(snapshot["engineProbeMs"])
        finally:
            await owned.close()

    async def test_a_failed_liveness_probe_never_reports_ready(self):
        with patch.object(engine,"worker",dead_gpu_worker):
            owned=engine.ProcessEngine("unused","dragan")
        try:
            await asyncio.wait_for(owned.prepare(300),5)
            await owned.begin({"karta":[0],"fran_ruta":0},b"pcm")
            await owned.next(); await owned.next()
            await owned.finish()
            with self.assertRaisesRegex(ValueError,"engine_generation_mismatch"):
                await asyncio.wait_for(owned.prepare(300),5)
            with self.assertRaisesRegex(ValueError,"engine_state_mismatch"):
                await owned.begin({},b"pcm")
        finally:
            await owned.close()
        self.assertFalse(owned.process.is_alive())

    async def test_a_hanging_gpu_after_the_first_job_is_stopped_within_the_readiness_bound(self):
        for worker in (hung_probe_worker,hung_measure_worker):
            with self.subTest(worker=worker.__name__):
                with patch.object(engine,"worker",worker):
                    owned=engine.ProcessEngine("unused","dragan")
                try:
                    await asyncio.wait_for(owned.prepare(300),5)
                    await owned.begin({"karta":[0],"fran_ruta":0},b"pcm")
                    await owned.next(); await owned.next()
                    await owned.finish()
                    started=time.monotonic()
                    with patch.object(engine,"READY_SECONDS",.5):
                        with self.assertRaisesRegex(ValueError,"engine_unresponsive"):
                            await asyncio.wait_for(owned.prepare(300),10)
                    # Bounded, not the job's deadline: the engine counts as dead and is already stopped.
                    self.assertLess(time.monotonic()-started,5)
                    self.assertTrue(owned.closed)
                    self.assertFalse(owned.process.is_alive())
                finally:
                    await owned.close()

    async def test_a_cancel_after_the_reader_holds_done_leaves_it_for_abort(self):
        # The game's avbryt and the engine's done arrive together: session.release() cancels the
        # pending next() after its reader already took done. abort() must read that done at once.
        with patch.object(engine,"worker",reusable_worker):
            owned=engine.ProcessEngine("unused","dragan")
        pid=owned.process.pid
        try:
            await asyncio.wait_for(owned.prepare(300),5)
            await owned.begin({"karta":[0],"fran_ruta":0},b"pcm")
            self.assertEqual((await asyncio.wait_for(owned.next(),5))[0]["t"],"lapp")
            pending=asyncio.create_task(owned.next())
            deadline=time.monotonic()+5
            while not (owned._reader is not None and owned._reader.done()) and not pending.done():
                self.assertLess(time.monotonic(),deadline)
                await asyncio.sleep(0)
            pending.cancel()
            await asyncio.gather(pending,return_exceptions=True)
            self.assertTrue(pending.cancelled(),"the cancel landed after the reader held done")
            started=time.monotonic()
            await asyncio.wait_for(owned.abort(),3)
            self.assertLess(time.monotonic()-started,1)
            self.assertEqual(owned.state,"preparing")
            self.assertEqual((await asyncio.wait_for(owned.prepare(300),5))["rutor_per_s"],39)
            self.assertEqual(owned.process.pid,pid)
            self.assertTrue(owned.process.is_alive())
        finally:
            await owned.close()
        self.assertFalse(owned.process.is_alive())

    async def test_abort_mid_render_keeps_the_process_and_leaves_nothing_for_the_next_utterance(self):
        with patch.object(engine,"worker",abortable_worker):
            owned=engine.ProcessEngine("unused","dragan")
        pid=owned.process.pid
        try:
            await asyncio.wait_for(owned.prepare(300),5)
            await owned.begin({"karta":["first"],"fran_ruta":0},b"first-pcm")
            meta,data=await asyncio.wait_for(owned.next(),5)
            self.assertEqual((meta["source"],data),("first",b"first-pcm"))
            with diag.collect() as collector:
                await asyncio.wait_for(owned.abort(),5)
                self.assertIsNone(collector.snapshot()["renderFrames"],"the render was stopped, not completed")
            self.assertEqual((owned.state,owned.background),("preparing",True))
            self.assertEqual((await asyncio.wait_for(owned.prepare(300),5))["rutor_per_s"],39)
            await owned.begin({"karta":["second"],"fran_ruta":0},b"second-pcm")
            chunks=[]
            while True:
                meta,data=await asyncio.wait_for(owned.next(),5)
                if meta["t"]=="done":
                    break
                chunks.append((meta["source"],data))
            # The whole second utterance, and only its own plan and PCM.
            self.assertEqual(chunks,[("second",b"second-pcm")]*20)
            self.assertEqual(meta["rutor"],20)
            await owned.finish()
            self.assertEqual(owned.process.pid,pid)
            self.assertTrue(owned.process.is_alive())
        finally:
            await owned.close()
        self.assertFalse(owned.process.is_alive())

    async def test_abort_before_render_and_after_done_return_the_same_process_idle(self):
        with patch.object(engine,"worker",abortable_worker):
            owned=engine.ProcessEngine("unused","dragan")
        try:
            await asyncio.wait_for(owned.prepare(300),5)
            await asyncio.wait_for(owned.abort(),5)
            await asyncio.wait_for(owned.prepare(300),5)
            await owned.begin({"karta":["whole"],"fran_ruta":0},b"pcm")
            while (await asyncio.wait_for(owned.next(),5))[0]["t"]!="done":
                pass
            await asyncio.wait_for(owned.abort(),5)
            self.assertEqual(owned.state,"preparing")
            self.assertEqual((await asyncio.wait_for(owned.prepare(300),5))["rutor_per_s"],39)
            with self.assertRaisesRegex(ValueError,"engine_state_mismatch"):
                await owned.finish()
        finally:
            await owned.close()

    async def test_stale_generation_is_rejected_and_cannot_be_finished(self):
        with patch.object(engine,"worker",stale_worker):
            owned=engine.ProcessEngine("unused","dragan")
        try:
            await asyncio.wait_for(owned.prepare(),5)
            await owned.begin({},b"pcm")
            with self.assertRaisesRegex(ValueError,"engine_generation_mismatch"):
                await owned.next()
            with self.assertRaisesRegex(ValueError,"engine_state_mismatch"):
                await owned.finish()
        finally:
            await owned.close()
        self.assertFalse(owned.process.is_alive())

    async def test_internal_diagnostics_never_reach_callback_metadata(self):
        with diag.collect() as collector, patch.object(engine,"worker",measured_worker):
            owned=engine.ProcessEngine("unused","dragan")
            try:
                self.assertEqual(await asyncio.wait_for(owned.prepare(),5),{"rutor_per_s":45.9,"forsta_bit_ms":496})
                await owned.begin({},b"synthetic")
                self.assertEqual(await asyncio.wait_for(owned.next(),5),({"t":"done","rutor":42},None))
                self.assertEqual(collector.snapshot()["gpuName"],"NVIDIA A40")
                self.assertEqual(collector.snapshot()["encodeMs"],120)
                self.assertNotIn("private",str(collector.snapshot()))
            finally:
                await owned.close()
            self.assertFalse(owned.process.is_alive())

    async def test_cancel_reaps_only_attempt_owned_process_and_prepare_is_cached(self):
        with patch.object(engine,"worker",idle_worker):
            owned=engine.ProcessEngine("unused","dragan")
        try:
            result=await asyncio.wait_for(owned.prepare(),5)
            self.assertEqual(result["rutor_per_s"],45.9)
            self.assertIs(await owned.prepare(),result)
            self.assertTrue(owned.process.is_alive())
        finally:
            await owned.close()
        self.assertFalse(owned.process.is_alive())
        await owned.close()
