"""Single-process demo data. The original MySQL databases are never opened."""
import json
import sqlite3
from contextlib import closing

from werkzeug.security import generate_password_hash


def connect(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize(path, password):
    if not password:
        raise ValueError("Choose a demo password")
    measurements = dict(age=42, bp=75, sg=1.02, al=0, su=0, bgr=105, bu=24, sc=0.9,
                        sod=140, pot=4.1, hemo=14.0, pcv=44, wc=7200, rc=5.1,
                        rbc="normal", pc="normal", pcc="notpresent", ba="notpresent",
                        htn="no", dm="no", cad="no", appet="good", pe="no", ane="no")
    measurements.update(
        sex="Female", chest_pain=2, resting_bp=122, cholesterol=195,
        fasting_sugar_gt_120=0, resting_ecg=0, bilirubin_total=0.9, bilirubin_direct=0.3,
        alk_phos=180, alt=24, ast=25, protein=7.1, albumin=4.0, ag_ratio=1.3,
        polyuria="No", polydipsia="No", weight_loss="No", weakness="Yes",
        polyphagia="No", genital_thrush="No", blurred_vision="No", itching="No",
        irritability="No", delayed_healing="No", paresis="No", stiffness="No",
        alopecia="No", obesity="No")
    with closing(connect(path)) as db, db:
        db.execute("""CREATE TABLE profiles (
            username TEXT PRIMARY KEY, role TEXT NOT NULL, password_hash TEXT NOT NULL,
            fname TEXT, lname TEXT, age INTEGER, ph_no TEXT, address TEXT,
            specialization TEXT, institute_name TEXT, measurements TEXT)""")
        db.execute("""CREATE TABLE assignments (
            doctor TEXT REFERENCES profiles(username), patient TEXT REFERENCES profiles(username),
            PRIMARY KEY(doctor, patient))""")
        for username, role, first, age in [
                ("doctor", "doctor", "Sam", 37), ("patient", "patient", "Alex", 42),
                ("other", "patient", "Robin", 50)]:
            values = json.dumps(dict(measurements, age=age)) if role == "patient" else None
            if username == "other":
                values = json.dumps({"age": age, "sex": "Male"})
            db.execute("INSERT INTO profiles VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                       (username, role, generate_password_hash(password, method="pbkdf2:sha256:600000"),
                        first, "Demo", age, "555-0100", "Example City",
                        "Primary care" if role == "doctor" else "", "Demo Clinic", values))
        db.execute("INSERT INTO assignments VALUES (?,?)", ("doctor", "patient"))
