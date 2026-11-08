"""Dealerns talbank förbereds på RunPod i stället för på den lokala GPU:n (`cli.py speech-bank --endpoint`).

Samma steg som lokalt fram till CPU-poolen (källset ur viloklippet → tools/build-moving-speech-bank.py). Sedan:

1. Poolen packas som en tar med exakt bank-receipt.json + <avatar>/{pool.mp4,takes.json,sources.json}.
2. tools/moving-bank-blob.mjs `stage` lägger tar-filen privat i Blob och gör tre kortlivade, presignerade kapabiliteter: GET
   för exakt poolen och PUT för exakt arkivet och kvittot (inget överskrivande, fast namn, typ och storlek).
3. Jobbet `op: "prep"` skickas till endpointen (services/moving-gpu-worker/prep.py). Workern har ingen Blob- eller
   leverantörsnyckel; den hämtar poolen, förbereder banken med den granskade renderaren, kontrollerar den med samma
   verify_bank som talet och bakningen och laddar upp arkiv och kvitto. Svaret har kvittots bytes och en attestering.
4. Svaret kontrolleras mot jobbet; `finish` läser tillbaka båda filerna ur Blob (arkivet strömmas till <bank>.partial/),
   jämför sha256 och storlek, kopierar till bankens slutliga plats och skriver manifestet efter motorns
   validateMovingBankArtifacts. Först därefter blir den lokala banken (samma mapp som den lokala förberedelsen) med
   bankposten moving-bank-record.json (för CROUPIER_MOVING_SPEECH_BANK_RECORDS) synlig i ett enda namnbyte. Miljön
   ändras inte här.
5. Misslyckas jobbet, svaret eller finish innan manifestet finns raderas mellanfilerna i Blob (bara under
   moving-bank-input/ och moving-bank-prep/). När manifestet finns raderas ingenting mer; en avbruten körning skriver
   bara den lokala banken vid nästa start.

Betalt kräver `--pay-runpod`; utan den byggs bara den gratis CPU-poolen och planen skrivs ut. Jobbet journalförs före
och efter /run (bank_journal.jsonl): ett jobb med okänt utfall skickas aldrig om, ett känt jobb-id läses av.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
import secrets
import shutil
import subprocess
import tarfile
from pathlib import Path
from typing import Any, Callable

from .utils import load_json, save_json, sha256_file

POOL_FILES = ("pool.mp4", "takes.json", "sources.json")
HELPER = Path(__file__).resolve().parents[2] / "tools" / "moving-bank-blob.mjs"
RECORD_NAME = "moving-bank-record.json"
JOURNAL_NAME = "bank_journal.jsonl"
DEFAULT_TTL_SECONDS = 900
ATTESTATION_KEYS = {"schemaVersion", "releaseSha256", "dealerId", "workerAvatar", "sourceSetSha256",
                    "poolReceiptSha256", "requestId", "jobId", "avatarSha256", "bankReceiptSha256",
                    "archiveBytes", "receiptBytes", "poolFrames"}


class PlanOnly(RuntimeError):
    """Inget betalt steg utan --pay-runpod; CPU-poolen är byggd och planen utskriven."""


def pack_pool(pool_dir: Path, out_tar: Path) -> tuple[str, int, dict[str, Any]]:
    """Deterministisk tar av poolen (inga kataloger, mtime 0, uid 0) med exakt de fyra filerna workern tar emot."""
    pool_dir = Path(pool_dir)
    receipt = load_json(pool_dir / "bank-receipt.json")
    if receipt.get("status") != "pool-only":
        raise ValueError("Poolen ska ha status pool-only")
    avatar = receipt["workerAvatar"]
    names = ["bank-receipt.json", *(f"{avatar}/{name}" for name in POOL_FILES)]
    for name in POOL_FILES:
        if sha256_file(pool_dir / avatar / name) != receipt["files"][name]:
            raise ValueError(f"Poolens {name} stämmer inte med kvittot")
    out_tar = Path(out_tar)
    out_tar.parent.mkdir(parents=True, exist_ok=True)
    out_tar.unlink(missing_ok=True)
    with tarfile.open(out_tar, "x", format=tarfile.PAX_FORMAT) as tar:
        for name in names:
            path = pool_dir / name
            info = tarfile.TarInfo(name)
            info.size, info.mtime, info.mode, info.uid, info.gid = path.stat().st_size, 0, 0o644, 0, 0
            with path.open("rb") as source:
                tar.addfile(info, source)
    return sha256_file(out_tar), out_tar.stat().st_size, receipt


class BlobHelper:
    """Node-hjälparen tools/moving-bank-blob.mjs (@vercel/blob ur services/studio-worker). Nyckeln läses av Node ur env-filen;
    den passerar aldrig Python, jobbet eller loggen."""

    def __init__(self, env_file: Path | None, token_env: str = "BLOB_READ_WRITE_TOKEN", expect_store: str | None = None,
                 *, node: str = "node", run: Callable[..., subprocess.CompletedProcess] = subprocess.run):
        self.env_file, self.token_env, self.expect_store = env_file, token_env, expect_store
        self.node, self.run = node, run

    def check(self) -> None:
        if not shutil.which(self.node):
            raise RuntimeError("node saknas; Blob-stegen körs med services/studio-worker:s @vercel/blob")
        if self.env_file and not Path(self.env_file).is_file():
            raise RuntimeError(f"Env-filen {self.env_file} finns inte")

    def call(self, command: str, payload: dict[str, Any]) -> dict[str, Any]:
        body = {**payload, "envFile": str(self.env_file) if self.env_file else None, "tokenEnv": self.token_env,
                "expectStore": self.expect_store}
        r = self.run([self.node, str(HELPER), command], input=json.dumps(body), capture_output=True, text=True,
                     encoding="utf-8", timeout=1800)
        try:
            answer = json.loads(r.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError):
            answer = {"ok": False, "code": f"exit {r.returncode}"}
        if not answer.get("ok"):
            # Bara koden: stdout/stderr kan innehålla presignerade adresser.
            raise RuntimeError(f"Blob-steget {command} misslyckades: {answer.get('code')}")
        return answer


def build_prep_job(*, receipt: dict[str, Any], receipt_sha256: str, release_sha256: str, stage: dict[str, Any],
                   request_id: str, ttl_seconds: int = DEFAULT_TTL_SECONDS) -> dict[str, Any]:
    return {"schemaVersion": 1, "op": "prep", "ttlSeconds": ttl_seconds,
            "binding": {"schemaVersion": 1, "releaseSha256": release_sha256, "dealerId": receipt["dealerId"],
                        "workerAvatar": receipt["workerAvatar"], "sourceSetSha256": receipt["sourceSetSha256"],
                        "poolReceiptSha256": receipt_sha256, "requestId": request_id},
            "pool": stage["pool"], "upload": stage["upload"]}


def verify_prep_result(output: Any, binding: dict[str, Any], staged: dict[str, str], job_id: str) -> tuple[dict, bytes]:
    """Workerns svar mot jobbet: attesteringen, kvittots bytes och de två uppladdade namnen."""
    if not isinstance(output, dict) or output.get("status") != "complete":
        code = output.get("code") if isinstance(output, dict) else None
        raise RuntimeError(f"Bankförberedelsen gav inget färdigt svar: {code or 'okänt'}")
    att = output.get("attestation")
    if not isinstance(att, dict) or set(att) != ATTESTATION_KEYS or att["jobId"] != job_id \
            or any(att[key] != value for key, value in binding.items()):
        raise ValueError("prep_attestation_mismatch")
    receipt_part = output.get("receipt") or {}
    try:
        data = base64.b64decode(str(receipt_part.get("base64", "")).encode("ascii"), validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("prep_receipt_invalid") from None
    digest = hashlib.sha256(data).hexdigest()
    if (digest != att["bankReceiptSha256"] or digest != receipt_part.get("sha256") or len(data) != att["receiptBytes"]
            or len(data) != receipt_part.get("bytes")):
        raise ValueError("prep_receipt_changed")
    receipt = json.loads(data.decode("utf-8"))
    if (receipt.get("status") != "prepared" or receipt.get("avatarSha256") != att["avatarSha256"]
            or receipt.get("inputReceiptSha256") != binding["poolReceiptSha256"] or receipt.get("visualApproval") is not False
            or any(receipt.get(k) != binding[k] for k in ("dealerId", "workerAvatar", "sourceSetSha256"))):
        raise ValueError("prep_receipt_invalid")
    uploads = output.get("uploads") or {}
    if ((uploads.get("archive") or {}).get("pathname") != staged["archive"]
            or (uploads.get("receipt") or {}).get("pathname") != staged["receipt"]
            or (uploads.get("archive") or {}).get("bytes") != att["archiveBytes"]
            or (uploads.get("receipt") or {}).get("bytes") != att["receiptBytes"]):
        raise ValueError("prep_uploads_mismatch")
    return att, data


class RunPodBankPrep:
    """Samma gränssnitt som LocalDocker.check/prep i speech_series.prepare_bank, men på en RunPod-endpoint."""

    kind = "runpod"

    def __init__(self, *, endpoint: Any, blob: BlobHelper, journal: Any, release_sha256: str, admin_id: str,
                 work: Path, pay_runpod: bool, ttl_seconds: int = DEFAULT_TTL_SECONDS, log: Callable[[str], None] = print):
        self.endpoint, self.blob, self.journal, self.release = endpoint, blob, journal, release_sha256
        self.admin_id, self.work, self.pay, self.ttl, self.log = admin_id, Path(work), pay_runpod, ttl_seconds, log

    def check(self, _image: str | None = None) -> str:
        self.blob.check()
        return self.endpoint.check()

    def prep(self, pool_dir: Path, receipt_sha256: str, out_dir: Path, _image: str | None = None) -> None:
        from .speech_series import PREP_STEP, UncertainCall, unresolved
        out_dir = Path(out_dir)
        last = self.journal.last(PREP_STEP, self.admin_id, "-")
        if unresolved(last):
            raise UncertainCall("Ett tidigare bankjobb har okänt utfall och skickas inte om; kontrollera RunPods "
                                "historik och kör sedan med --clear-uncertain")
        state_file = self.work / "prep-state.json"
        staging = out_dir.with_name(out_dir.name + ".partial")
        known = last.get("jobId") if last and last.get("status") == "submitted" else None
        if known:
            if not state_file.is_file():
                raise UncertainCall(f"Bankjobbet {known} är skickat men tillståndsfilen saknas; skickas inte om")
            state = load_json(state_file)
            if state.get("finished"):
                # Banken finns redan i Blob (manifestet är skrivet); bara den lokala kopian och bankposten saknas.
                self.log(f"Bankjobbet {known} är redan klart i Blob; den lokala banken skrivs nu")
                self._commit(state, out_dir, staging, state_file)
                return
            self.log(f"Läser av det redan skickade bankjobbet {known} (gratis)")
        else:
            pool_tar = self.work / "pool.tar"
            pool_sha, pool_bytes, receipt = pack_pool(pool_dir, pool_tar)
            if sha256_file(Path(pool_dir) / "bank-receipt.json") != receipt_sha256:
                raise ValueError("Poolens kvitto ändrades under packningen")
            self.log(f"RunPod-bankjobb: {receipt.get('poolFrames')} rutor, pool {pool_bytes / 1e6:.1f} MB, "
                     f"endpoint {self.endpoint.endpoint}, högst {self.ttl} s GPU-tid; Blob: pool in, arkiv och kvitto ut")
            if not self.pay:
                raise PlanOnly("--pay-runpod krävs för RunPod-jobbet (betalt, GPU-sekunder) och Blob-skrivningarna")
            stage = self.blob.call("stage", {"dealerId": receipt["dealerId"], "poolTar": str(pool_tar),
                                             "poolSha256": pool_sha, "poolBytes": pool_bytes, "ttlSeconds": self.ttl})
            request_id = f"{self.admin_id[:30]}-bank-{secrets.token_hex(4)}"
            job = build_prep_job(receipt=receipt, receipt_sha256=receipt_sha256, release_sha256=self.release,
                                 stage=stage, request_id=request_id, ttl_seconds=self.ttl)
            # Bara namn, bindning och jobbets egen livslängd sparas; de presignerade adresserna lämnar aldrig minnet.
            state = {"binding": job["binding"], "staged": stage["staged"], "ttlSeconds": self.ttl,
                     "sourceSet": load_json(Path(pool_dir) / receipt["workerAvatar"] / "sources.json")}
            try:
                save_json(state_file, state)
            except Exception:
                self._cleanup(state)
                raise
        # Ett återupptaget jobb väntas in med sin egen livslängd, inte med den här körningens --ttl-seconds
        # (tillståndsfiler från före 8 nov saknar fältet).
        ttl = int(state.get("ttlSeconds", self.ttl))
        try:
            if known:
                job_id, output, meta = self.endpoint.prep({"ttlSeconds": ttl, "binding": state["binding"]},
                                                          self.admin_id, known)
            else:
                job_id, output, meta = self.endpoint.prep(job, self.admin_id)
        except UncertainCall:
            raise  # jobbet kan fortfarande köra och använda sina adresser; inget raderas
        except Exception:
            self._cleanup(state)
            raise
        try:
            att, receipt_bytes = verify_prep_result(output, state["binding"], state["staged"], job_id)
            if staging.exists():
                shutil.rmtree(staging)  # ett avbrutet försök; inget manifest pekar på det
            staging.mkdir(parents=True)
            result = self.blob.call("finish", {
                "dealerId": state["binding"]["dealerId"], "staged": state["staged"],
                "archiveSha256": att["avatarSha256"], "archiveBytes": att["archiveBytes"],
                "receiptSha256": att["bankReceiptSha256"], "receiptBytes": att["receiptBytes"],
                "sourceSet": state["sourceSet"],
                "archiveFile": str(staging / f"{state['binding']['workerAvatar']}.tar")})
            if result.get("bankHash") != att["avatarSha256"] or result.get("receiptSha256") != att["bankReceiptSha256"]:
                raise ValueError("finish_result_mismatch")
        except Exception:
            # Inget manifest finns: mellanfilerna i Blob (poolen, arkivet, kvittot) och den lokala halvbanken går.
            self._cleanup(state)
            shutil.rmtree(staging, ignore_errors=True)
            self.journal.write(step=PREP_STEP, line=self.admin_id, language="-", status="failed", jobId=job_id,
                               reason="verification")
            raise
        if result.get("leftovers"):
            self.log(f"Banken är klar, men {len(result['leftovers'])} mellanfiler i Blob kunde inte raderas")
        # Manifestet finns: från och med här raderas ingenting i Blob, och en avbruten körning skriver bara den lokala
        # banken vid nästa start (state.finished).
        state["finished"] = {"jobId": job_id, "meta": meta, "result": result,
                             "receipt": base64.b64encode(receipt_bytes).decode("ascii"),
                             "archiveBytes": att["archiveBytes"]}
        save_json(state_file, state)
        self._commit(state, out_dir, staging, state_file)

    def _commit(self, state: dict[str, Any], out_dir: Path, staging: Path, state_file: Path) -> None:
        """Den lokala banken (kvitto, arkiv, bankpost) blir synlig i ett enda namnbyte, sist av allt."""
        from .speech_series import PREP_STEP
        finished = state["finished"]
        result, job_id, meta = finished["result"], finished["jobId"], finished["meta"]
        receipt_bytes = base64.b64decode(finished["receipt"])
        archive = staging / f"{state['binding']['workerAvatar']}.tar"
        if not archive.is_file() or archive.stat().st_size != finished["archiveBytes"]:
            raise RuntimeError(f"Banken finns i Blob ({result['record']['pathname']}) men den lokala arkivkopian i "
                               f"{staging} saknas eller är ändrad")
        (staging / "bank-receipt.json").write_bytes(receipt_bytes)
        record = {"dealerId": state["binding"]["dealerId"], "record": result["record"], "bankHash": result["bankHash"],
                  "receiptSha256": result["receiptSha256"], "manifestSha256": result["manifestSha256"],
                  "frames": result.get("frames"), "bytes": result.get("bytes"),
                  "releaseSha256": state["binding"]["releaseSha256"], "job": {"id": job_id, **meta},
                  "env": {"CROUPIER_MOVING_SPEECH_BANK_RECORDS": {state["binding"]["dealerId"]: result["record"]}}}
        save_json(staging / RECORD_NAME, record)
        if out_dir.is_dir() and not any(out_dir.iterdir()):
            out_dir.rmdir()  # en tom mapp efter ett avbrutet försök; en bank skrivs aldrig över
        out_dir.parent.mkdir(parents=True, exist_ok=True)
        staging.rename(out_dir)
        self.journal.write(step=PREP_STEP, line=self.admin_id, language="-", status="complete", jobId=job_id,
                           bankHash=result["bankHash"], manifest=result["record"]["pathname"], **meta)
        state_file.unlink(missing_ok=True)
        self.log(f"Banken i Blob: {result['folder']} (arkiv {result['bankHash'][:12]}…, {result.get('frames')} rutor)")

    def _cleanup(self, state: dict[str, Any]) -> None:
        """Bara mellanprefixen moving-bank-input/ och moving-bank-prep/ (tools/moving-bank-blob.mjs cleanup filtrerar);
        den slutliga runtime/moving-bank/ rörs aldrig."""
        try:
            self.blob.call("cleanup", {"dealerId": state["binding"]["dealerId"],
                                       "pathnames": list(state["staged"].values())})
        except Exception as exc:  # bästa försök; filerna ligger under egna mellanprefix
            self.log(f"Mellanfilerna i Blob kunde inte raderas: {exc}")


__all__ = ["BlobHelper", "PlanOnly", "RunPodBankPrep", "build_prep_job", "pack_pool", "verify_prep_result",
           "RECORD_NAME", "JOURNAL_NAME"]
