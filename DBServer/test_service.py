import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from DBConnection import initialize
from hello_name import create_app
from MLServer import datasets, train


class TestService(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        path = Path(folder.name) / "test.db"
        initialize(path, "demo-only")
        cls.models = train()
        cls.client = create_app(path, cls.models).test_client()

    def login(self, username):
        role = "doctor" if username == "doctor" else "patient"
        result = self.client.post("/api/login", json=dict(
            username=username, role=role, password="demo-only"))
        self.assertEqual(result.status_code, 200)
        self.assertNotIn("password_hash", result.json["profile"])
        return {"Authorization": "Bearer " + result.json["token"]}

    def test_roles_and_assignments(self):
        doctor = self.login("doctor")
        patients = self.client.get("/api/patients", headers=doctor).json["patients"]
        self.assertEqual([p["username"] for p in patients], ["patient"])
        patient = self.login("patient")
        self.assertEqual(self.client.get("/api/patients", headers=patient).status_code, 403)
        for headers in (doctor, patient):
            for url in ("/api/measurements", "/api/predictions/ckd"):
                response = self.client.post(url, headers=headers, json={"username": "other"})
                self.assertEqual(response.status_code, 403)

    def test_session(self):
        self.assertEqual(self.client.get("/api/models").status_code, 401)
        headers = self.login("doctor")
        self.client.post("/api/logout", headers=headers)
        self.assertEqual(self.client.get("/api/models", headers=headers).status_code, 401)
        headers = self.login("patient")
        with patch("hello_name.time.monotonic", return_value=1e15):
            self.assertEqual(self.client.get("/api/models", headers=headers).status_code, 401)

    def test_labels(self):
        tasks = dict(datasets())
        self.assertEqual(tasks["ckd"].target.sum(), 250)
        self.assertEqual(tasks["liver"].target.sum(), 416)
        self.assertEqual(tasks["diabetes"].target.sum(), 320)
        self.assertEqual(tasks["heart"].target.sum(), 139)

    def test_catalog_and_predictions(self):
        headers = self.login("doctor")
        tasks = self.client.get("/api/models", headers=headers).json["tasks"]
        self.assertEqual(set(tasks), {"heart", "liver", "ckd", "diabetes"})
        for task, spec in tasks.items():
            self.assertEqual(len(spec["scores"]), 2)
            for matrix in spec["confusion_matrices"].values():
                self.assertEqual(sum(map(sum, matrix)), spec["held_out"])
            result = self.client.post("/api/predictions/" + task, headers=headers,
                                      json={"username": "patient"})
            self.assertEqual(result.headers["Cache-Control"], "no-store")
            self.assertFalse(result.json["missing_or_invalid"])
            self.assertEqual(set(result.json["predictions"]), set(spec["scores"]))

    def test_missing_data(self):
        headers = self.login("other")
        for task in self.models:
            reply = self.client.post("/api/predictions/" + task, headers=headers,
                                     json={"username": "other"})
            self.assertTrue(reply.json["missing_or_invalid"])
            self.assertFalse(reply.json["predictions"])

    def test_bad_requests(self):
        self.assertEqual(self.client.post("/api/login", json=[]).status_code, 400)
        result = self.client.post("/api/login", json=dict(
            role="doctor", username="patient", password="demo-only"))
        self.assertEqual(result.status_code, 401)
        headers = self.login("patient")
        self.assertEqual(self.client.post("/api/predictions/unknown", headers=headers,
                                          json={"username": "patient"}).status_code, 404)
