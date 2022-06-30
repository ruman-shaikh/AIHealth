"""Run with python DBServer/hello_name.py after initializing the demo."""
import argparse
import json
import secrets
import time
from functools import wraps
from getpass import getpass
from pathlib import Path

from flask import Flask, abort, g, jsonify, request
from werkzeug.security import check_password_hash

from DBConnection import connect, initialize
from MLServer import train

PROFILE = "username, role, fname, lname, age, ph_no, address, specialization, institute_name"
DATABASE = Path(__file__).with_name("demo.sqlite3")


def create_app(path, models):
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 16384
    sessions = {}

    def db():
        if "db" not in g:
            g.db = connect(path)
        return g.db

    @app.teardown_appcontext
    def close_db(error):
        if "db" in g:
            g.db.close()

    @app.after_request
    def no_cache(response):
        response.headers["Cache-Control"] = "no-store"
        return response

    def field(name):
        data = request.get_json(silent=True)
        value = data.get(name) if isinstance(data, dict) else None
        if not isinstance(value, str) or not value:
            abort(400)
        return value

    def authenticated(handler):
        @wraps(handler)
        def wrapped(**params):
            scheme, _, token = request.headers.get("Authorization", "").partition(" ")
            session = sessions.get(token)
            if scheme != "Bearer" or not session or session[2] <= time.monotonic():
                abort(401)
            g.username, g.role, _ = session
            g.token = token
            return handler(**params)
        return wrapped

    @app.post("/api/login")
    def login():
        username, role, password = field("username"), field("role"), field("password")
        profile = db().execute(f"SELECT {PROFILE}, password_hash FROM profiles "
                               "WHERE username=? AND role=?", (username, role)).fetchone()
        if not profile or not check_password_hash(profile["password_hash"], password):
            abort(401)
        now = time.monotonic()
        for key, session in list(sessions.items()):
            if session[2] <= now:
                sessions.pop(key, None)
        token = secrets.token_urlsafe(32)
        sessions[token] = (username, role, now + 1800)
        public = dict(profile)
        del public["password_hash"]
        return jsonify(token=token, profile=public)

    @app.post("/api/logout")
    @authenticated
    def logout():
        sessions.pop(g.token, None)
        return jsonify(ok=True)

    @app.get("/api/patients")
    @authenticated
    def patients():
        if g.role != "doctor":
            abort(403)
        rows = db().execute(f"SELECT {PROFILE} FROM profiles JOIN assignments "
                            "ON patient=username WHERE doctor=? AND role='patient' "
                            "ORDER BY lname, fname, username", (g.username,))
        return jsonify(patients=[dict(row) for row in rows])

    def measurements():
        patient = field("username")
        if g.role == "doctor":
            allowed = db().execute("SELECT 1 FROM assignments WHERE doctor=? AND patient=?",
                                   (g.username, patient)).fetchone()
        else:
            allowed = g.role == "patient" and g.username == patient
        if not allowed:
            abort(403)
        row = db().execute("SELECT measurements FROM profiles WHERE username=? AND role='patient'",
                           (patient,)).fetchone()
        if not row or not row[0]:
            abort(404)
        return json.loads(row[0])

    @app.post("/api/measurements")
    @authenticated
    def medical_data():
        return jsonify(values=measurements())

    @app.post("/api/predictions/<task>")
    @authenticated
    def predict(task):
        if task not in models:
            abort(404)
        return jsonify(models[task].predict(measurements()))

    @app.get("/api/models")
    @authenticated
    def model_catalog():
        return jsonify(tasks={name: model.info for name, model in models.items()})

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--init", action="store_true", help="Create synthetic accounts once")
    args = parser.parse_args()
    if args.init:
        if DATABASE.exists():
            parser.error("Database already exists")
        initialize(DATABASE, getpass("Demo password for synthetic accounts: "))
    elif not DATABASE.is_file():
        parser.error("Initialize with --init first")
    else:
        create_app(DATABASE, train()).run(host="127.0.0.1", port=5000)
