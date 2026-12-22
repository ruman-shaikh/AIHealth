"""Import Synthea R4 transactions into an isolated local Medplum project."""
import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError

SYSTEM = "https://aihealth.example/simulation"
# Only project fields whose dependencies are available within a patient transaction.
FIELDS = {
    "Patient": "name gender birthDate deceasedDateTime telecom",
    "Encounter": "status class type period subject",
    "Condition": "clinicalStatus verificationStatus category code subject encounter onsetDateTime recordedDate abatementDateTime",
    "Observation": "status category code subject encounter effectiveDateTime valueQuantity valueCodeableConcept valueString component interpretation",
    "MedicationRequest": "status intent medicationCodeableConcept subject encounter authoredOn dosageInstruction",
    "Procedure": "status code subject encounter performedPeriod performedDateTime",
    "Immunization": "status vaccineCode patient encounter occurrenceDateTime",
    "Claim": "status type use patient billablePeriod created priority insurance total",
}


def project(bundle, limit):
    groups = defaultdict(list)
    meds = {e["fullUrl"]: e["resource"]["code"] for e in bundle["entry"]
            if e["resource"]["resourceType"] == "Medication"}
    for entry in bundle["entry"]:
        resource = entry["resource"]
        kind = resource["resourceType"]
        if kind in FIELDS:
            groups[kind].append(resource)
    patient, = groups["Patient"]
    if not any(i["system"] == "https://github.com/synthetichealth/synthea"
               for i in patient["identifier"]):
        raise ValueError("Expected Synthea export")
    selected = []
    encounters = set()
    for kind, rows in groups.items():
        if kind in ("Patient", "Encounter"):
            continue
        for row in rows[-limit:]:
            selected.append(row)
            if "encounter" in row:
                encounters.add(row["encounter"]["reference"])
    encounters.update("urn:uuid:" + r["id"] for r in groups["Encounter"][-limit:])
    visits = [r for r in groups["Encounter"] if "urn:uuid:" + r["id"] in encounters]
    entries = []
    for row in [patient, *visits, *selected]:
        kind = row["resourceType"]
        resource = {k: row[k] for k in FIELDS[kind].split() if k in row}
        resource.update(resourceType=kind, meta={"tag": [{"system": SYSTEM, "code": "hospital"}]},
                        identifier=[{"system": SYSTEM, "value": row["id"]}])
        if kind == "MedicationRequest" and "medicationReference" in row:
            resource["medicationCodeableConcept"] = meds[row["medicationReference"]["reference"]]
        if kind == "Claim":
            resource["provider"] = {"display": row["provider"].get("display", "Synthetic hospital")}
        entries.append({"fullUrl": "urn:uuid:" + row["id"], "resource": resource,
                        "request": {"method": "POST", "url": kind}})
    return {"resourceType": "Bundle", "type": "transaction", "entry": entries}


def load(directory, limit, count):
    url = os.environ["MEDPLUM_URL"].rstrip("/")
    if urlsplit(url).scheme not in ("http", "https") or urlsplit(url).hostname not in ("localhost", "127.0.0.1", "::1"):
        raise ValueError("Use a local, isolated Medplum instance")
    form = urlencode(dict(grant_type="client_credentials", client_id=os.environ["MEDPLUM_CLIENT_ID"],
                          client_secret=os.environ["MEDPLUM_CLIENT_SECRET"])).encode()
    token = json.load(urlopen(url + "/oauth2/token", form, timeout=15))["access_token"]
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/fhir+json"}
    base = url + "/fhir/R4"

    def request(path, body=None):
        req = Request(base + path, json.dumps(body).encode() if body else None, headers)
        return json.load(urlopen(req, timeout=120))

    totals = Counter()
    skipped = 0
    for file in sorted(directory.glob("*.json")):
        data = json.loads(file.read_text())
        if data["entry"][0]["resource"]["resourceType"] != "Patient":
            continue
        bundle = project(data, limit)
        key = bundle["entry"][0]["resource"]["identifier"][0]["value"]
        if request("/Patient?" + urlencode({"identifier": SYSTEM + "|" + key})).get("entry"):
            skipped += 1
            continue
        response = request("", bundle)
        if response.get("type") != "transaction-response" or len(response["entry"]) != len(bundle["entry"]):
            raise RuntimeError("Unexpected response to FHIR transaction")
        for entry in response["entry"]:
            if not entry["response"]["status"].startswith("2"):
                raise RuntimeError("Failed to create a resource")
        totals.update(e["resource"]["resourceType"] for e in bundle["entry"])
        if count and totals["Patient"] >= count:
            break
    print("Imported", dict(totals), "already present", skipped)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("directory", type=Path)
    cli.add_argument("--limit", type=int, default=32, help="Last exported records per type, 0 for all")
    cli.add_argument("--count", type=int, default=0, help="Stop after this many new patients")
    args = cli.parse_args()
    if min(args.count, args.limit) < 0 or not list(args.directory.glob("*.json")):
        cli.error("Provide an export directory and nonnegative limits")
    try:
        load(args.directory, args.limit, args.count)
    except HTTPError as err:
        raise SystemExit(f"Medplum request failed (HTTP {err.code})") from None
