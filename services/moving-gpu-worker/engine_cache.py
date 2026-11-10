"""One SDK-owned model and extracted bank, never a cache of utterances.

The engine is spawned only after this process verified the release, the bank (archive and
receipt hashes, every extracted file, sources, geometry) and the model files, and it loads
all of them into memory once (vendor/motor.py Avatar and R.models()). A later job with the
same identity therefore reuses that verification (memo) instead of hashing disk copies the
engine never reads again; an identity change, a dead process or any engine fault drops the
engine and the memo together, so the next job verifies from scratch.
"""
import asyncio
import json
import diagnostics as diag

KEY_FIELDS = ("releaseSha256", "dealerId", "workerAvatar", "profileRevision",
              "avatarSha256", "bankReceiptSha256", "sourceSetSha256")
# A readiness measurement that ran after the previous job is reused for this long, after a
# liveness probe of the same process (engine.serve_engine). Questions at a table usually come
# within minutes; after a longer pause the job measures again, as before (about 1.5 s).
WARMUP_REUSE_SECONDS = 300
# An aborted render stops at its next chunk (about 0.5 s of frames) and the child waits for its
# GPU thread and compositions. The game waits 4 s (selfCancelGraceMs) before it cancels the job.
ABORT_SECONDS = 3
FINISH_SECONDS = 5


def _stale(engine):
    alive = getattr(engine, "alive", None)
    return engine.closed or (callable(alive) and not alive())


class EngineCache:
    def __init__(self, reuse_seconds=WARMUP_REUSE_SECONDS):
        self.engine = self.temporary = self.key = self.active = self.verified = None
        self.reuse_seconds = reuse_seconds

    async def check(self, binding):
        if self.active is not None:
            raise ValueError("engine_lease_busy")
        key = tuple(binding[name] for name in KEY_FIELDS)
        if self.engine is not None and (self.key != key or _stale(self.engine)):
            await self.close()
        return key

    def verified_bank(self, binding):
        """The bank mapping the live engine was verified and loaded with, for exactly this identity."""
        key = tuple(binding[name] for name in KEY_FIELDS)
        if self.engine is None or self.key != key or self.verified is None or _stale(self.engine):
            return None
        return json.loads(self.verified)

    async def acquire(self, binding, temporary, factory, verified=None):
        key = await self.check(binding)
        retained = self.engine is None
        if retained:
            # Only a fresh verification may spawn an engine; its result becomes the memo.
            if temporary is None or not isinstance(verified, dict):
                raise ValueError("engine_unverified")
            with diag.phase("engineSpawnMs"):
                self.engine = factory()
            self.temporary, self.key = temporary, key
            self.verified = json.dumps(verified, separators=(",", ":"))
        diag.record(modelCache="miss" if retained else "hit")
        lease = Lease(self, retained)
        self.active = lease
        return lease

    async def close(self):
        if self.engine is not None:
            # Do not discard ownership or the bank while a process might live.
            try:
                with diag.phase("engineStopMs"):
                    await self.engine.close()
            except BaseException:
                # ProcessEngine waits for death even under repeated cancellation.
                # Propagate cancellation, but don't strand a dead active lease.
                if self.engine.closed:
                    self._discard()
                raise
        self._discard()

    def close_sync(self):
        if self.engine is not None:
            self.engine.close_sync()
        self._discard()

    def _discard(self):
        if self.temporary is not None:
            self.temporary.cleanup()
        self.engine = self.temporary = self.key = self.active = self.verified = None


class Lease:
    def __init__(self, owner, retained_temporary):
        self.owner = owner
        self.retained_temporary = retained_temporary
        # True once this job handed a drained, idle engine back to the cache.
        self.returned = False

    def _engine(self):
        if self.owner.active is not self:
            raise ValueError("engine_lease_inactive")
        return self.owner.engine

    async def prepare(self):
        return await self._engine().prepare(self.owner.reuse_seconds)

    async def begin(self, start, pcm):
        return await self._engine().begin(start, pcm)

    async def next(self):
        return await self._engine().next()

    async def finish(self):
        # Internal idle acknowledgement is bounded by both this timeout and the
        # caller's job deadline. Only the owner can return a fully drained lease.
        await asyncio.wait_for(self._engine().finish(), FINISH_SECONDS)
        self._returned()

    async def abort(self):
        """The session ended without an engine fault: stop its render, keep model and bank."""
        await asyncio.wait_for(self._engine().abort(), ABORT_SECONDS)
        self._returned()

    def _returned(self):
        self.owner.active = None
        self.returned = True

    async def close(self):
        if self.owner.active is self:
            await self.owner.close()
