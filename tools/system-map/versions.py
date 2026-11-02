"""Source declarations and an optional minimized observation. No network or DB access."""
from datetime import datetime, timezone
import json
from pathlib import PurePosixPath
import re

IDENTITY = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}\Z")
HASH = re.compile(r"[a-f0-9]{64}\Z")
SHA = re.compile(r"[a-f0-9]{40}(?:[a-f0-9]{24})?\Z")
RELATIONS = {"frozen-package", "room-config", "draft-selection"}
BOUNDARIES = {
    "packages": "latest-and-room-bound", "rooms": "package-binding-head-and-persisted",
    "assets": "current-register-and-referenced-snapshots", "roomAssets": "material-media-and-lane-allowlists",
    "excluded": ["draft-selection", "unbound-history", "other-scopes", "runtime-playback", "blob-bytes"],
}


def read_observation(root, path, expected_environment=None):
    if path is None:
        return None
    path = root / path
    resolved = path.resolve()
    if (not resolved.is_relative_to(root / ".cache") or resolved != path.absolute()
            or resolved.suffix != ".json" or not resolved.is_file() or resolved.stat().st_size > 2_000_000):
        raise ValueError("Medieunderlag måste vara en olänkad JSON-fil under repots .cache, högst 2 MB.")

    def reject_duplicates(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Medieunderlaget har dubbla JSON-nycklar.")
            result[key] = value
        return result

    data = json.loads(resolved.read_text(encoding="utf-8-sig"), object_pairs_hook=reject_duplicates)
    validate_observation(data)
    if data["schemaVersion"] == 2 and expected_environment is None:
        raise ValueError("Exportformat 2 kräver explicit --environment preview eller production.")
    if expected_environment is not None and data["environment"] != expected_environment:
        raise ValueError("Medieunderlagets miljö motsvarar inte --environment.")
    return data


def validate_observation(data):
    def need(condition):
        if not condition:
            raise ValueError("Ogiltigt minimerat medieunderlag; se Atlas-guidens observationsformat.")

    def exact(item, keys):
        need(isinstance(item, dict) and set(item) == set(keys.split()))

    def identity(value):
        return isinstance(value, str) and bool(IDENTITY.fullmatch(value))

    def optional_identity(value):
        return value is None or identity(value)

    def array(value, limit):
        need(isinstance(value, list) and len(value) <= limit)

    need(isinstance(data, dict) and type(data.get("schemaVersion")) is int and data["schemaVersion"] in (1, 2))
    v2 = data["schemaVersion"] == 2
    exact(data, "schemaVersion observedAt environment source coverage assets consumers relations" + (" target evidence" if v2 else ""))
    need(data["environment"] in ("preview", "production", "fixture"))
    observed = data["observedAt"]
    need(isinstance(observed, str) and bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", observed)))
    try:
        instant = datetime.strptime(observed, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        need(instant <= datetime.now(timezone.utc))
    except ValueError:
        need(False)
    source = data["source"]
    exact(source, "kind readerPath readerRevision projectionSha256")
    need(source["kind"] == "neon-readonly-projection")
    if source["readerRevision"] is None:
        need(source["readerPath"] is None and isinstance(source["projectionSha256"], str)
             and bool(HASH.fullmatch(source["projectionSha256"])))
    else:
        need(isinstance(source["readerRevision"], str) and bool(SHA.fullmatch(source["readerRevision"]))
             and source["projectionSha256"] is None and isinstance(source["readerPath"], str)
             and bool(re.fullmatch(r"tools/system-map/[A-Za-z0-9_-]+\.(?:py|mjs)", source["readerPath"])))
    if v2:
        need(data["environment"] in ("preview", "production") and source["readerRevision"] is not None
             and source["readerPath"] == "tools/system-map/export-observation.mjs")
        target = data["target"]
        exact(target, "environmentId workspaceId database endpointSha256 verification")
        need(isinstance(target["environmentId"], str) and bool(re.fullmatch(r"[a-z][a-z0-9_-]{0,62}", target["environmentId"]))
             and identity(target["workspaceId"]) and identity(target["database"])
             and isinstance(target["endpointSha256"], str) and bool(HASH.fullmatch(target["endpointSha256"]))
             and target["verification"] == "caller-pinned-endpoint-and-scope")
        exact(data["evidence"], "kind transaction runtimeObserved")
        need(data["evidence"] == {"kind": "stored-reference", "transaction": "repeatable-read-read-only", "runtimeObserved": False}
             and data["evidence"]["runtimeObserved"] is False)
    coverage = data["coverage"]
    exact(coverage, "operatorIds roomIds assetIds checkedRelations completeness" + (" boundaries" if v2 else ""))
    if v2:
        need(coverage["boundaries"] == BOUNDARIES and coverage["completeness"] == "scoped"
             and coverage["checkedRelations"] == ["frozen-package", "room-config"])
    for field in ("operatorIds", "roomIds", "assetIds"):
        array(coverage[field], 5000)
        need(all(identity(value) for value in coverage[field]))
        need(len(coverage[field]) == len(set(coverage[field])))
    array(coverage["checkedRelations"], len(RELATIONS))
    need(all(isinstance(value, str) and value in RELATIONS for value in coverage["checkedRelations"]))
    need(len(coverage["checkedRelations"]) == len(set(coverage["checkedRelations"])))
    need(coverage["completeness"] in ("partial", "scoped"))
    array(data["assets"], 5000)
    asset_keys = set()
    for asset in data["assets"]:
        exact(asset, "key id kind recordRevision projectRevision sha256")
        need(identity(asset["key"]) and asset["key"] not in asset_keys)
        asset_keys.add(asset["key"])
        need(identity(asset["id"]) and asset["kind"] in ("video", "background", "table"))
        need(asset["id"] in coverage["assetIds"])
        need(optional_identity(asset["recordRevision"]) and optional_identity(asset["projectRevision"]))
        need(asset["sha256"] is None or isinstance(asset["sha256"], str) and bool(HASH.fullmatch(asset["sha256"])))
        if v2:
            need(asset["sha256"] is not None)
    array(data["consumers"], 5000)
    consumer_keys = set()
    kinds = {}
    for consumer in data["consumers"]:
        exact(consumer, "key kind id operatorId packageRevision configVersion" + (" selections" if v2 else ""))
        need(identity(consumer["key"]) and consumer["key"] not in consumer_keys)
        consumer_keys.add(consumer["key"])
        need(identity(consumer["id"]) and identity(consumer["operatorId"]))
        need(consumer["operatorId"] in coverage["operatorIds"])
        need(consumer["kind"] in ("published-package", "room-config", "draft"))
        if consumer["kind"] == "room-config":
            need(consumer["id"] in coverage["roomIds"])
        kinds[consumer["key"]] = consumer["kind"]
        revision = consumer["packageRevision"]
        need(revision is None or type(revision) is int and 1 <= revision <= 2**53 - 1)
        need(optional_identity(consumer["configVersion"]))
        if v2:
            options = {"published-package": {"latest-package", "room-bound-package"},
                       "room-config": {"package-binding", "config-head", "persisted-room"}}.get(consumer["kind"], set())
            array(consumer["selections"], len(options))
            need(consumer["selections"] and all(isinstance(value, str) and value in options for value in consumer["selections"]))
            need(len(set(consumer["selections"])) == len(consumer["selections"]) and revision is not None)
            if consumer["kind"] == "published-package":
                need(consumer["configVersion"] is None and consumer["id"] == consumer["operatorId"] and len(consumer["selections"]) == 1)
            else:
                need(consumer["configVersion"] is not None)
    if v2:
        need(set(coverage["assetIds"]) == {asset["id"] for asset in data["assets"]})
        need(set(coverage["roomIds"]) == {c["id"] for c in data["consumers"] if c["kind"] == "room-config"})
        latest = [c["operatorId"] for c in data["consumers"] if "latest-package" in c["selections"]]
        need(len(latest) == len(set(latest)) and set(latest) == set(coverage["operatorIds"]))
    array(data["relations"], 15000)
    seen = set()
    for relation in data["relations"]:
        exact(relation, "asset consumer kind")
        need(identity(relation["asset"]) and identity(relation["consumer"]) and isinstance(relation["kind"], str))
        need(relation["asset"] in asset_keys and relation["consumer"] in consumer_keys)
        need(relation["kind"] in coverage["checkedRelations"])
        need(kinds[relation["consumer"]] == {"frozen-package": "published-package", "room-config": "room-config", "draft-selection": "draft"}[relation["kind"]])
        key = (relation["asset"], relation["consumer"], relation["kind"])
        need(key not in seen)
        seen.add(key)


def source_versions(root, allowed, sources, bounded_text, proof, tokenize):
    items = []
    for path in sorted(allowed):
        if PurePosixPath(path).name != "package.json":
            continue
        text = bounded_text(root, path)
        if text is None:
            continue
        try:
            package = json.loads(text)
        except ValueError:
            continue
        version = package.get("version") if isinstance(package, dict) else None
        if not isinstance(version, str) or not re.fullmatch(r"\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?", version):
            continue
        lines = [number for number, line in enumerate(text.splitlines(), 1)
                 if re.search(r'"version"\s*:\s*' + re.escape(json.dumps(version)), line)]
        if len(lines) != 1:
            continue
        items.append({"kind": "package-manifest", "label": path, "value": version,
                      "meaning": "Deklarerad paketversion. Inte publicerad bolagspaketrevision eller installerad/live version.",
                      "proof": proof(path, lines[0])})
    for path, text in sources.items():
        # Only full numeric declarations; do not evaluate JS or infer a person's version.
        exports = {token[2] for token in tokenize(text) if token[:2] == ("word", "export")}
        for number, line in enumerate(text.splitlines(), 1):
            match = re.fullmatch(r"\s*export const ([A-Z][A-Z0-9_]*(?:SCHEMA_VERSION|CAPABILITY_DEFAULT_VERSION)) = (\d+);\s*", line)
            if match and number in exports:
                items.append({"kind": "capability-default" if "CAPABILITY" in match[1] else "contract-schema",
                              "label": match[1], "value": match[2],
                              "meaning": "Statisk konstantdeklaration. Konsumentens förhandling/val måste följas; inte faktisk medie- eller deployversion.",
                              "proof": proof(path, number)})
    return items
