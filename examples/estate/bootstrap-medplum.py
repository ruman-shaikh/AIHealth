#!/usr/bin/env python3
"""Create a Medplum project and client credentials for the AIHealth adapter."""
import base64, hashlib, json, os, secrets, sys, urllib.error, urllib.parse, urllib.request

BASE = os.environ.get("MEDPLUM_URL", "http://127.0.0.1:8103")
OUT = os.environ.get("MEDPLUM_CREDENTIALS",
                     os.path.expanduser("~/estate/medplum-credentials.json"))


def call(path, body=None, token=None, form=False):
    data, headers = None, {}
    if body is not None:
        if form:
            data = urllib.parse.urlencode(body).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + path, data, headers)
    try:
        return json.load(urllib.request.urlopen(req, timeout=60))
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, path, e.read().decode()[:400], file=sys.stderr)
        raise


verifier = secrets.token_urlsafe(64)
challenge = base64.urlsafe_b64encode(
    hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")

email = f"estate+{secrets.token_hex(4)}@aihealth.local"
password = secrets.token_urlsafe(18)

login = call("/auth/newuser", {
    "firstName": "Estate", "lastName": "Admin", "email": email, "password": password,
    "recaptchaToken": "", "codeChallenge": challenge, "codeChallengeMethod": "S256",
})["login"]
code = call("/auth/newproject", {"login": login, "projectName": "AIHealth Hospital"})["code"]
access = call("/oauth2/token", {
    "grant_type": "authorization_code", "code": code, "code_verifier": verifier,
}, form=True)["access_token"]

proj = call("/auth/me", token=access).get("project", {})
project = proj.get("id") or proj.get("reference", "Project/unknown").split("/")[-1]

# The admin endpoint creates the ClientApplication *and* its ProjectMembership.
# A bare FHIR create makes the resource but no membership, and the
# client_credentials grant then fails with "Invalid client".
client = call("/admin/projects/" + project + "/client", {
    "name": "AIHealth runtime",
    "description": "Client credentials for the AIHealth Express adapter",
}, token=access)

creds = {
    "MEDPLUM_URL": BASE,
    "MEDPLUM_CLIENT_ID": client["id"],
    "MEDPLUM_CLIENT_SECRET": client["secret"],
    "project": project,
    "adminEmail": email,
    "adminPassword": password,
}

# Prove the grant the adapter actually uses works before writing anything down.
check = call("/oauth2/token", {
    "grant_type": "client_credentials",
    "client_id": creds["MEDPLUM_CLIENT_ID"],
    "client_secret": creds["MEDPLUM_CLIENT_SECRET"],
}, form=True)
assert check.get("access_token"), check

with open(OUT, "w") as f:
    json.dump(creds, f, indent=2)
os.chmod(OUT, 0o600)
print("project:", project)
print("client id:", creds["MEDPLUM_CLIENT_ID"])
print("client_credentials grant: verified")
