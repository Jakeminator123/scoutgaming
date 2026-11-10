"""Kommandorad för Dealer Factory.

  python cli.py check
  python cli.py estimate [--blocks block_02 block_03]
  python cli.py keyframe  --description "..." --name yellow-black-guy
  python cli.py generate  --name yellow-black-guy [--blocks block_02] [--regenerate]
  python cli.py split     --name yellow-black-guy [--force-split]
  python cli.py all       --description "..." --name yellow-black-guy --yes
  python cli.py speech    --name palma-man [--lines goodluck win] [--all-lines] [--voice-id ID] [--regenerate] --yes
  python cli.py speech-runpod --name vera --line placebets --admin-id vera-v1 --bank-dir <förberedd bank> \
                          --voice-id ID [--endpoint ID | --job-out job.json] [--talbas pingpong|vila] --yes
  python cli.py speech-bank   --name vera --admin-id vera-v1 --idle vila.mp4 --idle-video-id <uuid> [--rest-frame 0] \n                          [--talkropp talkropp.mp4 --talkropp-video-id <uuid>] \
                          [--endpoint ID --pay-runpod [--blob-env-file .env.local]]   (RunPod i stället för lokal GPU)
  python cli.py speech-series --name vera --admin-id vera-v1 --language sv [--voice-id ID | --voice-profile JSON] \
                          [--talbas pingpong|vila|talkropp] [--endpoint ID] [--pay-elevenlabs] [--pay-runpod] \n                          [--clear-uncertain LINE ...]

Rösten i speech, speech-runpod och speech-series (dealer_factory/voice.py): --voice-id vinner, annars dealerns sparade
talprofil (--voice-profile, Admins dealers[].speechProfile.voice; tal-jobbet ger den), annars ELEVENLABS_VOICE_ID.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from dealer_factory.bank import load_bank
from dealer_factory.pipeline import DealerJob, estimate_credits
from dealer_factory.utils import load_env_files, mask_key, project_root, resolve_api_key


def _common(p: argparse.ArgumentParser) -> None:
    p.add_argument("--bank", default=None, help="Bankmapp (standard: miljöns DEALER_FACTORY_BANK, annars bank/paow-v1)")
    p.add_argument("--out", default=str(project_root() / "dealer_outputs"), help="Utdatarot")
    p.add_argument("--api-key", default=None, help="Runway Dev API-nyckel (annars .env)")
    p.add_argument("--no-sha", action="store_true", help="Hoppa över SHA-kontroll av banken")


def _job_args(p: argparse.ArgumentParser, need_description: bool) -> None:
    p.add_argument("--description", required=need_description, default="", help="Dealerbeskrivning (engelska rekommenderas)")
    p.add_argument("--name", default="", help="Dealernamn (mappnamn); annars härleds det ur beskrivningen")
    p.add_argument("--keyframe", default=None, help="Använd en färdig referensbild (redan i Paow-posen) i stället för att generera")
    p.add_argument("--identity", default=None, help="Foto/porträtt på personen: bilden genereras i Paow-posen med den identiteten")
    p.add_argument("--blocks", nargs="*", default=None, help="Bara dessa block, t.ex. block_02 block_03")
    p.add_argument("--regenerate", action="store_true", help="Kör om valda block även om de är klara")
    p.add_argument("--seed", type=int, default=None, help="Seed för videojobben (aleph2)")
    p.add_argument("--keyframes", default=None, help="Nyckelbilderna i par per block (JSON, snabblagets nyckelbilder.mjs); annars bara referensbilden vid 0 s")
    p.add_argument("--parallel", type=int, default=3)
    p.add_argument("--force-split", action="store_true", help="Klipp även om ruteantalet avviker")
    p.add_argument("--yes", action="store_true", help="Fråga inte innan krediter dras")


def _ask(question: str) -> bool:
    return input(question + " [j/N] ").strip().lower() in ("j", "y", "ja", "yes")


def _voice_args(p: argparse.ArgumentParser, model: bool = True) -> None:
    """Rösten (dealer_factory/voice.py): --voice-id vinner, sedan dealerns talprofil, sist ELEVENLABS_VOICE_ID."""
    p.add_argument("--voice-id", default=None, help="Uttryckligt ElevenLabs röst-id; vinner över talprofilen och förvalet")
    p.add_argument("--voice-profile", default=None,
                   help="Dealerns sparade talprofil (Admin, dealers[].speechProfile.voice) som JSON eller JSON-fil; "
                        "används när --voice-id saknas. Utan båda: fabrikens förval ELEVENLABS_VOICE_ID i .env")
    if model:
        p.add_argument("--model-id", default=None, help="ElevenLabs-modell (standard: profilens, annars eleven_multilingual_v2)")
        p.add_argument("--voice-settings", default=None,
                       help="Röstinställningar som JSON (standard: profilens, annars talprovets 0.6/0.8/0/boost)")


def _resolve_voice(args: argparse.Namespace, default_voice_id: str):
    """(röst, källa) enligt voice.resolve_voice; skriver raden om vilken röst som används och varifrån."""
    import json
    from dealer_factory.voice import describe, read_profile, resolve_voice
    settings = json.loads(args.voice_settings) if getattr(args, "voice_settings", None) else None
    voice, source = resolve_voice(voice_id=args.voice_id, model_id=getattr(args, "model_id", None), settings=settings,
                                  profile=read_profile(args.voice_profile), default_voice_id=default_voice_id)
    if voice:
        print(describe(voice, source))
    return voice, source


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Dealer Factory – textbeskrivning till dealerklippbank")
    sub = parser.add_subparsers(dest="cmd", required=True)
    for name, need_desc in (("check", False), ("estimate", False), ("keyframe", True), ("generate", False), ("split", False), ("all", True)):
        sp = sub.add_parser(name)
        _common(sp)
        if name not in ("check", "estimate"):
            _job_args(sp, need_desc)
        else:
            sp.add_argument("--blocks", nargs="*", default=None)
    sp = sub.add_parser("speech", help="Talklipp: dealerns repliker med läppsynk (kräver att split/QA är gjord)")
    _common(sp)
    sp.add_argument("--name", required=True, help="Befintlig dealer (mappnamn)")
    sp.add_argument("--lines", nargs="*", default=None, help="Bara dessa repliker (standard: de 10 som krävs för delat bord)")
    sp.add_argument("--all-lines", action="store_true", help="Alla 17 repliker i stället för de 10 som krävs")
    _voice_args(sp, model=False)
    sp.add_argument("--runway-voice", default=None, help="Runway-röst om ElevenLabs saknas (t.ex. Vincent)")
    sp.add_argument("--admin-id", default=None, help="Dealerns id i Admin (t.ex. jakob-2) – skrivs i speech_declarations.json")
    sp.add_argument("--regenerate", action="store_true", help="Gör om valda repliker även om de är klara")
    sp.add_argument("--parallel", type=int, default=3)
    sp.add_argument("--yes", action="store_true", help="Fråga inte innan krediter dras")
    sp = sub.add_parser("speech-runpod", help="Ett bakat talklipp via RunPod (MuseTalk i moving-gpu-worker): en replik, en dealer")
    sp.add_argument("--out", default=str(project_root() / "dealer_outputs"), help="Utdatarot")
    sp.add_argument("--name", required=True, help="Befintlig dealer (mappnamn)")
    sp.add_argument("--line", required=True, help="Replik, t.ex. placebets")
    sp.add_argument("--admin-id", required=True, help="Dealerns id i Admin (t.ex. vera-v1) – skrivs i deklarationen")
    sp.add_argument("--bank-dir", default=None, help="Den GPU-förberedda bankens mapp (bank-receipt.json + <avatar>.tar)")
    sp.add_argument("--endpoint", default=None, help="RunPod Serverless-endpoint med workerns image (RUNPOD_API_KEY i .env)")
    sp.add_argument("--release-sha256", default=None, help="Workerimagens releaseSha256 (standard: repots release.json)")
    _voice_args(sp)
    sp.add_argument("--talbas", choices=("pingpong", "vila"), default="pingpong", help="Talbas ur viloklippet (pingpong) eller stilla VILA-ruta")
    sp.add_argument("--job-out", default=None, help="Skriv jobbet hit i stället för att anropa RunPod (körs i workerns image)")
    sp.add_argument("--result-in", default=None, help="Slutför med ett sparat svar (efter --job-out)")
    sp.add_argument("--yes", action="store_true", help="Fråga inte innan betalda anrop")
    sp = sub.add_parser("speech-series", help="Alla repliker i talfacken för en dealer och ett språk: ljud, bakning, MP4 + deklaration")
    sp.add_argument("--out", default=str(project_root() / "dealer_outputs"), help="Utdatarot")
    sp.add_argument("--name", required=True, help="Dealerns mappnamn")
    sp.add_argument("--admin-id", required=True, help="Dealerns id i Admin (t.ex. vera-v1)")
    sp.add_argument("--language", default="sv", choices=("sv", "en"))
    sp.add_argument("--lines", nargs="*", default=None, help="Bara dessa repliker (standard: de 10 i talfacken)")
    sp.add_argument("--bank-dir", default=None, help="GPU-förberedd bank (standard: <dealer>/generated/speech-bank/<admin-id>)")
    _voice_args(sp)
    sp.add_argument("--talbas", choices=("pingpong", "vila", "talkropp"), default="pingpong",
                    help="pingpong över viloklippet, stilla VILA-ruta, eller tal-kroppen (banken från speech-bank --talkropp)")
    sp.add_argument("--endpoint", default=None, help="RunPod-endpoint (annars lokal Docker-GPU)")
    sp.add_argument("--worker-image", default=None, help="Worker-imagen för lokal Docker (standard: produktionens digest; dess release ska vara --release-sha256)")
    sp.add_argument("--wsl-distro", default="Ubuntu", help="WSL-distribution på Windows")
    sp.add_argument("--release-sha256", default=None, help="Workerns releaseSha256 (standard: repots release.json)")
    sp.add_argument("--pay-elevenlabs", action="store_true", help="Tillåt ElevenLabs-anrop (betalt, tecken)")
    sp.add_argument("--pay-runpod", action="store_true", help="Tillåt RunPod-jobb (betalt, GPU-sekunder)")
    sp.add_argument("--clear-uncertain", nargs="*", default=[], help="Repliker vars osäkra anrop är kontrollerade för hand")
    sp = sub.add_parser("speech-bank", help="Förbered dealerns bank för talbakning en gång (lokal Docker-GPU, gratis, "
                                            "eller --endpoint: RunPod, betalt, banken direkt till privat Blob)")
    sp.add_argument("--out", default=str(project_root() / "dealer_outputs"), help="Utdatarot")
    sp.add_argument("--name", required=True, help="Dealerns mappnamn")
    sp.add_argument("--admin-id", required=True, help="Dealerns id i Admin (blir bankens dealerId och workerAvatar)")
    src = sp.add_mutually_exclusive_group(required=True)
    src.add_argument("--pool-dir", default=None, help="Färdig CPU-pool (bank-receipt.json med status pool-only)")
    src.add_argument("--sources-dir", default=None, help="Källset (sources.json + sources/<videoId>.mp4)")
    src.add_argument("--idle", default=None, help="Dealerns viloklipp (MP4, samma bytes som i Admin)")
    sp.add_argument("--idle-video-id", default=None, help="Viloklippets UUID i Admin (med --idle)")
    sp.add_argument("--rest-frame", type=int, default=0, help="VILA-rutan i viloklippet (med --idle)")
    sp.add_argument("--talkropp", default=None, help="Dealerns tal-kropp (MP4, samma bytes som i Admin; med --idle)")
    sp.add_argument("--talkropp-video-id", default=None, help="Tal-kroppens UUID i Admin (med --talkropp)")
    sp.add_argument("--prep-image", default=None, help="Prep-imagen (standard: 6 novembers digest)")
    sp.add_argument("--wsl-distro", default="Ubuntu")
    sp.add_argument("--endpoint", default=None, help="RunPod-endpoint med worker-imagen (op prep) i stället för lokal Docker")
    sp.add_argument("--pay-runpod", action="store_true", help="Tillåt RunPod-jobbet (betalt) och Blob-skrivningarna")
    sp.add_argument("--release-sha256", default=None, help="Workerns releaseSha256 (standard: repots release.json)")
    sp.add_argument("--ttl-seconds", type=int, default=900, help="Bankjobbets längsta körtid (60–1800 s)")
    sp.add_argument("--blob-env-file", default=None, help="Env-fil med Blob-nyckeln (standard: repots .env.local)")
    sp.add_argument("--blob-token-env", default="BLOB_READ_WRITE_TOKEN", help="Nyckelns namn i env-filen")
    sp.add_argument("--expect-store", default=None, help="Stoppa om nyckeln gäller ett annat Blob-lager (t.ex. store_…)")
    sp.add_argument("--clear-uncertain", action="store_true", help="Ett tidigare bankjobb med okänt utfall är kontrollerat för hand")
    args = parser.parse_args(argv)

    if args.cmd == "speech-runpod":
        load_env_files()
        return _speech_runpod(args)
    if args.cmd == "speech-series":
        load_env_files()
        return _speech_series(args)
    if args.cmd == "speech-bank":
        return _speech_bank(args)

    env_files = load_env_files()
    key, key_source = resolve_api_key(args.api_key)
    bank = load_bank(args.bank, verify_sha=not args.no_sha)

    if args.cmd == "check":
        from dealer_factory.media import ffmpeg_exe
        print(f"Bank:        {bank.root} ({bank.plan.get('bankId')}, {len(bank.blocks)} block, {bank.total_seconds():.3f} s) – SHA ok")
        print(f"ffmpeg:      {ffmpeg_exe()}")
        print(f".env lästa:  {', '.join(str(p) for p in env_files) or 'inga'}")
        print(f"API-nyckel:  {mask_key(key)} från {key_source or '—'}")
        if key and not key.startswith("key_"):
            print("  OBS: Runway Dev-nycklar börjar normalt med 'key_'. Kontrollera att det är en Dev API-nyckel, inte webbappens.")
        return 0

    if args.cmd == "estimate":
        est = estimate_credits(bank, args.blocks)
        for b, v in est["blocks"].items():
            print(f"  {b}: {v['seconds']:.3f} s ≈ {v['credits']} krediter")
        print(f"Video: {est['videoCredits']} + bild ≈ {est['imageCreditsEstimate']} = ~{est['totalCredits']} krediter (~{est['usd']} USD)")
        print(est["note"])
        return 0

    if args.cmd == "speech":
        return _speech(args, key)

    needs_key = args.cmd in ("keyframe", "generate", "all")
    if needs_key and not key:
        print("Ingen API-nyckel. Lägg RUNWAY_API_KEY_DESKTOP=key_… i .env (projektmappen eller mappen ovanför) eller ge --api-key.", file=sys.stderr)
        return 2

    if not args.description and not args.name and not args.identity:
        print("Ange --description och/eller --identity (ny dealer), eller --name (befintlig dealer med state.json).", file=sys.stderr)
        return 2
    if not args.description and not args.name and args.identity:
        args.name = Path(args.identity).stem
    if args.name and not args.description and not (Path(args.out) / args.name / "state.json").is_file():
        print(f"Dealern {args.name} finns inte i {args.out}. Ange --description för att skapa den.", file=sys.stderr)
        return 2

    job = DealerJob(bank, args.out, args.description, args.name or None, api_key=key or "", parallel=args.parallel)
    print(f"Dealer: {job.name}  →  {job.out_dir}")

    if args.keyframe:
        job.use_keyframe(args.keyframe)

    if args.cmd == "keyframe" or (args.cmd == "all" and not job.has_keyframe()):
        if job.has_keyframe():
            print(f"En referensbild finns redan: {job.keyframe_path}")
        if not args.yes and not _ask("Beställa " + ("ny " if job.has_keyframe() else "") + "referensbild (några krediter)?"):
            return 1
        job.step_keyframe(args.description or None, identity_image=args.identity)
        if args.cmd == "keyframe":
            print("Granska bilden. Kör sedan: python cli.py generate --name", job.name)
            return 0

    if args.cmd in ("generate", "all"):
        to_run = job.blocks_to_run(args.blocks, regenerate=args.regenerate)
        if not to_run:
            print("Alla valda block är redan klara. Använd --regenerate för att köra om.")
        else:
            est = estimate_credits(bank, to_run, include_image=False)
            print(f"Block som körs: {', '.join(to_run)} ≈ {est['videoCredits']} krediter (~{est['videoCredits'] / 100:.2f} USD)")
            if not args.yes and not _ask("Fortsätt och dra krediter?"):
                return 1
            if getattr(args, "keyframes", None):
                job.use_keyframe_plan(args.keyframes)
            job.step_blocks(args.blocks, regenerate=args.regenerate, seed=args.seed)

    if args.cmd in ("split", "all", "generate"):
        produced = job.step_split(args.blocks, force=args.force_split)
        for n, a in produced.items():
            print(f"  {n}: {a['frames']} rutor  {Path(a['file']).name}")
    return 0


def _speech(args: argparse.Namespace, key: str) -> int:
    from dealer_factory.runway_dev import RunwayDevClient
    from dealer_factory.speech import (REQUIRED_SPEECH_LINES, RUNWAY_TTS_VOICE, SWEDISH_LINES, SpeechJob,
                                       elevenlabs_settings_from_env, estimate_speech_credits)
    if not key:
        print("Ingen Runway-nyckel (RUNWAY_API_KEY_DESKTOP i .env).", file=sys.stderr)
        return 2
    dealer_dir = Path(args.out) / args.name
    if not dealer_dir.is_dir():
        print(f"Dealern {args.name} finns inte i {args.out}.", file=sys.stderr)
        return 2
    lines = list(dict.fromkeys(list(SWEDISH_LINES) if args.all_lines else (args.lines or REQUIRED_SPEECH_LINES)))
    unknown = [line for line in lines if line not in SWEDISH_LINES]
    if unknown:
        print(f"Okända repliker: {', '.join(unknown)}. Välj bland: {', '.join(SWEDISH_LINES)}", file=sys.stderr)
        return 2
    from dealer_factory.voice import VoiceError
    el_key, el_voice = elevenlabs_settings_from_env()
    try:
        el, _ = _resolve_voice(args, el_voice)  # Runway-vägen har sin egen modell (speech.py); bara röst-id:t härifrån
    except VoiceError as exc:
        print(f"STOPP: {exc}", file=sys.stderr)
        return 2
    job = SpeechJob(dealer_dir, args.name, RunwayDevClient(key), elevenlabs_key=el_key, voice_id=el["voiceId"] if el else "",
                    runway_voice=args.runway_voice or RUNWAY_TTS_VOICE, openai_key=os.environ.get("OPENAI_API_KEY", ""))
    job.check_inputs()
    todo = job.lines_todo(lines, args.regenerate)
    voice = job.voice
    print(f"Dealer: {args.name}  röst: {voice['provider']} {voice['voiceId']}  repliker: {len(todo)} av {len(lines)} att göra")
    if not todo:
        job.write_manifest(args.admin_id)
        return 0
    est = estimate_speech_credits(todo, need_avatar=not (job.state.get("avatar") or {}).get("id"))
    print(f"Uppskattat ≈ {est} krediter (~{est / 100:.2f} USD) för {', '.join(todo)}")
    if not args.yes and not _ask("Fortsätt och dra krediter?"):
        return 1
    manifest = job.run(lines, regenerate=args.regenerate, parallel=args.parallel, admin_dealer_id=args.admin_id)
    return 0 if not [c for c in todo if c not in {x["lineId"] for x in manifest["clips"]}] else 1


def _speech_runpod(args: argparse.Namespace) -> int:
    import json
    from dealer_factory.runpod_bake import bake_line, default_release_sha256, runpod_submit
    from dealer_factory.speech import SWEDISH_LINES, elevenlabs_settings_from_env
    from dealer_factory.voice import VoiceError
    dealer_dir = Path(args.out) / args.name
    if not dealer_dir.is_dir():
        print(f"Dealern {args.name} finns inte i {args.out}.", file=sys.stderr)
        return 2
    if args.line not in SWEDISH_LINES:
        print(f"Okänd replik {args.line}. Välj bland: {', '.join(SWEDISH_LINES)}", file=sys.stderr)
        return 2
    release = args.release_sha256 or default_release_sha256()
    el_key, el_voice = elevenlabs_settings_from_env()
    try:
        voice, _ = _resolve_voice(args, el_voice)
    except VoiceError as exc:
        print(f"STOPP: {exc}", file=sys.stderr)
        return 2
    voice_id, model_id, settings = (voice["voiceId"], voice["modelId"], voice["settings"]) if voice else ("", "", {})
    submit = None
    if not args.result_in:
        if not args.bank_dir or not release:
            print("Ange --bank-dir och, utan repots release.json, --release-sha256.", file=sys.stderr)
            return 2
        if not el_key or not voice_id:
            print("ELEVENLABS_API_KEY i .env och en röst (--voice-id, --voice-profile eller ELEVENLABS_VOICE_ID) krävs.", file=sys.stderr)
            return 2
        if args.endpoint and not args.job_out:
            runpod_key = os.environ.get("RUNPOD_API_KEY", "").strip()
            if not runpod_key:
                print("RUNPOD_API_KEY saknas i .env (eller använd --job-out).", file=sys.stderr)
                return 2
            submit = runpod_submit(args.endpoint, runpod_key)
        text = SWEDISH_LINES[args.line]
        print(f"Dealer: {args.name} ({args.admin_id})  replik: {args.line} \"{text}\"  röst: {voice_id} {model_id} {settings}")
        print(f"Betalt: ElevenLabs {len(text)} tecken" + (f", RunPod-jobb på {args.endpoint} (uppskattat 1–3 GPU-minuter med kallstart)" if submit else ""))
        if not args.yes and not _ask("Fortsätt?"):
            return 1
    result = bake_line(dealer_dir=dealer_dir, name=args.name, line=args.line,
                       bank_dir=Path(args.bank_dir) if args.bank_dir else None, release_sha256=release or "",
                       admin_id=args.admin_id, elevenlabs_key=el_key, voice_id=voice_id, model_id=model_id,
                       voice_settings=settings, openai_key=os.environ.get("OPENAI_API_KEY", ""), talbas=args.talbas,
                       submit=submit, job_out=Path(args.job_out) if args.job_out else None,
                       result_in=Path(args.result_in) if args.result_in else None)
    print(json.dumps({key: value for key, value in result.items() if key != "declaration"}, ensure_ascii=False))
    return 0


def _speech_series(args: argparse.Namespace) -> int:
    import json
    from dealer_factory import speech_series as ss
    from dealer_factory.runpod_bake import OUTPUT_DIR, default_release_sha256
    from dealer_factory.speech import REQUIRED_SPEECH_LINES, elevenlabs_settings_from_env
    from dealer_factory.voice import VoiceError
    el_key, el_voice = elevenlabs_settings_from_env()
    try:
        voice, voice_source = _resolve_voice(args, el_voice)
    except VoiceError as exc:
        print(f"STOPP: {exc}", file=sys.stderr)
        return 2
    if not voice:
        print("Ingen röst: dealern saknar sparad talprofil (--voice-profile), och varken --voice-id eller "
              "ELEVENLABS_VOICE_ID i .env är angiven.", file=sys.stderr)
        return 2
    dealer_dir = Path(args.out) / args.name
    dealer_dir.mkdir(parents=True, exist_ok=True)
    release = args.release_sha256 or default_release_sha256()
    if not release:
        print("Workerns release saknas: ange --release-sha256.", file=sys.stderr)
        return 2
    bank_dir = Path(args.bank_dir) if args.bank_dir else ss.bank_dir_for(dealer_dir, args.admin_id, args.talbas == "talkropp")
    if not (bank_dir / "bank-receipt.json").is_file():
        print(f"Ingen förberedd bank i {bank_dir}. Kör först: python cli.py speech-bank --name {args.name} "
              f"--admin-id {args.admin_id} --idle <viloklipp.mp4> --idle-video-id <uuid i Admin>"
              + (" --talkropp <tal-kropp.mp4> --talkropp-video-id <uuid i Admin>" if args.talbas == "talkropp" else ""), file=sys.stderr)
        return 2
    journal = ss.Journal(dealer_dir / OUTPUT_DIR / ss.JOURNAL_NAME)
    if args.endpoint:
        baker = ss.RunPodEndpoint(args.endpoint, os.environ.get("RUNPOD_API_KEY", "").strip(), journal)
    else:
        baker = ss.LocalDocker(dealer_dir / OUTPUT_DIR / "_work", image=args.worker_image or ss.DEFAULT_WORKER_IMAGE,
                               distro=args.wsl_distro)
    lines = list(dict.fromkeys(args.lines or REQUIRED_SPEECH_LINES))
    print(f"Talserie: {args.name} ({args.admin_id}) · {args.language} · röst {voice['voiceId']} {voice['modelId']} · bank {bank_dir}")
    if voice.get("language") and voice["language"] != args.language:
        print(f"OBS: talprofilens språk är {voice['language']}; serien läser {args.language} med samma röst.")
    try:
        result = ss.run_series(dealer_dir=dealer_dir, name=args.name, admin_id=args.admin_id, language=args.language,
                               lines=lines, bank_dir=bank_dir, release_sha256=release, voice=voice, elevenlabs_key=el_key,
                               baker=baker, pay_elevenlabs=args.pay_elevenlabs, pay_runpod=args.pay_runpod,
                               talbas=args.talbas, clear_uncertain=args.clear_uncertain)
    except ss.NoGpu as exc:
        print(f"STOPP: ingen GPU att baka på. {exc} Ange --endpoint <RunPod-endpoint> eller kör på en maskin med "
              f"NVIDIA-GPU och Docker. Inget betalt anrop är gjort.", file=sys.stderr)
        return 3
    except ss.WorkerImageError as exc:  # imagen saknas eller har en annan release (LocalDocker.check)
        print(f"STOPP: {exc}", file=sys.stderr)
        return 4
    # Rösten och dess källa i resultatraden: tal-jobbet (tal-jobb.mjs) kontrollerar den före det betalda svepet.
    result = {**result, "voice": voice, "voiceSource": voice_source}
    print(json.dumps(result, ensure_ascii=False))
    if result["status"] == "plan":
        print(f"Bara plan: {result['reason']}.")
    return 0 if result["status"] in ("klar", "plan") else 1


def _speech_bank(args: argparse.Namespace) -> int:
    from dealer_factory import speech_series as ss
    from dealer_factory.bank_runpod import PlanOnly
    from dealer_factory.runpod_bake import OUTPUT_DIR
    dealer_dir = Path(args.out) / args.name
    dealer_dir.mkdir(parents=True, exist_ok=True)
    if args.endpoint:
        docker = _runpod_bank_prep(args, dealer_dir)
        if docker is None:
            return 2
    else:
        docker = ss.LocalDocker(dealer_dir / OUTPUT_DIR / "_work", distro=args.wsl_distro)
    sources = Path(args.sources_dir) if args.sources_dir else None
    if args.idle:
        if not args.idle_video_id:
            print("--idle kräver --idle-video-id (klippets UUID i Admin).", file=sys.stderr)
            return 2
        talkropp = Path(args.talkropp) if args.talkropp else None
        target = ss.bank_dir_for(dealer_dir, args.admin_id, talkropp is not None)
        sources = ss.make_sources(Path(args.idle), args.idle_video_id, args.admin_id, args.rest_frame,
                                  target.with_name(target.name + "-sources"),
                                  talkropp_mp4=talkropp, talkropp_video_id=args.talkropp_video_id)
    elif args.talkropp:
        print("--talkropp kräver --idle (VILA-rutan ligger i viloklippet).", file=sys.stderr)
        return 2
    try:
        ss.prepare_bank(dealer_dir=dealer_dir, admin_id=args.admin_id, docker=docker,
                        pool_dir=Path(args.pool_dir) if args.pool_dir else None, sources_dir=sources,
                        prep_image=args.prep_image or ss.DEFAULT_PREP_IMAGE, talkropp=bool(args.talkropp))
    except ss.NoGpu as exc:
        print(f"STOPP: ingen GPU för bankförberedelsen. {exc}", file=sys.stderr)
        return 3
    except ss.WorkerImageError as exc:
        print(f"STOPP: {exc}", file=sys.stderr)
        return 4
    except PlanOnly as exc:
        print(f"Bara plan: {exc}. CPU-poolen är byggd; inget betalt anrop och ingen Blob-skrivning är gjord.")
        return 0
    except ss.UncertainCall as exc:
        print(f"STOPP: {exc}", file=sys.stderr)
        return 1
    if args.endpoint:
        from dealer_factory.bank_runpod import RECORD_NAME
        target = ss.bank_dir_for(dealer_dir, args.admin_id, bool(args.talkropp))
        if (target / RECORD_NAME).is_file():
            print(f"Bankposten för CROUPIER_MOVING_SPEECH_BANK_RECORDS: {target / RECORD_NAME}")
        else:
            # En bank som redan fanns lokalt (t.ex. förberedd på den lokala GPU:n) har ingen post ur Blob.
            print(f"Ingen bankpost i {target}: banken är inte förberedd med --endpoint och ligger inte i Blob härifrån.")
            return 1
    return 0


def _runpod_bank_prep(args: argparse.Namespace, dealer_dir: Path):
    """Bankförberedelsen på RunPod (op prep i moving-gpu-worker); se dealer_factory/bank_runpod.py."""
    from dealer_factory import speech_series as ss
    from dealer_factory.bank_runpod import JOURNAL_NAME, BlobHelper, RunPodBankPrep
    from dealer_factory.runpod_bake import default_release_sha256
    load_env_files()
    release = args.release_sha256 or default_release_sha256()
    if not release:
        print("Workerns release saknas: ange --release-sha256.", file=sys.stderr)
        return None
    if not 60 <= args.ttl_seconds <= 1800:
        print("--ttl-seconds ska vara 60–1800.", file=sys.stderr)
        return None
    env_file = Path(args.blob_env_file) if args.blob_env_file else project_root().parents[2] / ".env.local"
    target = ss.bank_dir_for(dealer_dir, args.admin_id, bool(args.talkropp))
    journal = ss.Journal(dealer_dir / ss.BANK_DIR / JOURNAL_NAME)
    if args.clear_uncertain and ss.unresolved(journal.last(ss.PREP_STEP, args.admin_id, "-")):
        journal.write(step=ss.PREP_STEP, line=args.admin_id, language="-", status="cleared",
                      note="kontrollerat för hand; ett nytt bankjobb får skickas")
    endpoint = ss.RunPodEndpoint(args.endpoint, os.environ.get("RUNPOD_API_KEY", "").strip(), journal)
    blob = BlobHelper(env_file, args.blob_token_env, args.expect_store)
    return RunPodBankPrep(endpoint=endpoint, blob=blob, journal=journal, release_sha256=release,
                          admin_id=args.admin_id, work=target.with_name(target.name + "-runpod"),
                          pay_runpod=args.pay_runpod, ttl_seconds=args.ttl_seconds)


if __name__ == "__main__":
    sys.exit(main())
