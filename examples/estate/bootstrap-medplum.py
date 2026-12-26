"""Create a Medplum project and client. Usage: bootstrap-medplum.py URL OUTPUT_FILE"""
import base64
import hashlib
import json
import os
import secrets
import sys
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE, OUT = sys.argv[1:]


def call(path, body=None, token=None, form=False):
    headers = {"Content-Type": "application/x-www-form-urlencoded" if form else "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = None if body is None else (urlencode(body) if form else json.dumps(body)).encode()
    return json.load(urlopen(Request(BASE + path, data, headers), timeout=60))


# Medplum only exchanges the sign-up code when it was requested with PKCE.
verifier = secrets.token_urlsafe(64)
challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
email = f"estate+{secrets.token_hex(4)}@aihealth.local"
password = secrets.token_urlsafe(18)
login = call("/auth/newuser", {
    "firstName": "Estate", "lastName": "Admin", "email": email, "password": password,
    "recaptchaToken": "", "codeChallenge": challenge, "codeChallengeMethod": "S256"})["login"]
code = call("/auth/newproject", {"login": login, "projectName": "AIHealth Hospital"})["code"]
admin = call("/oauth2/token", {
    "grant_type": "authorization_code", "code": code, "code_verifier": verifier}, form=True)["access_token"]
project = call("/auth/me", token=admin)["project"]["id"]

# This endpoint also creates the ProjectMembership. A ClientApplication without one cannot sign in.
client = call(f"/admin/projects/{project}/client", {"name": "AIHealth"}, token=admin)
call("/oauth2/token", {"grant_type": "client_credentials", "client_id": client["id"],
                       "client_secret": client["secret"]}, form=True)

with os.fdopen(os.open(OUT, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as file:
    json.dump({"MEDPLUM_URL": BASE, "MEDPLUM_CLIENT_ID": client["id"],
               "MEDPLUM_CLIENT_SECRET": client["secret"],
               "adminEmail": email, "adminPassword": password}, file, indent=2)
