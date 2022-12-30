import unittest
from app import create_app
from MLServer import datasets, train


class TestModels(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = create_app(train()).test_client()

    def test_labels(self):
        self.assertEqual({k: int(d.target.sum()) for k, d in datasets()},
                         dict(ckd=250, heart=139, liver=416, diabetes=320))

    def test_catalog_and_predictions(self):
        catalog = self.client.get("/models").json
        for task, disease in datasets():
            for matrix in catalog[task]["confusion_matrices"].values():
                self.assertEqual(sum(map(sum, matrix)), catalog[task]["held_out"])
            url = "/predict/" + task
            sample = disease.frame.dropna().iloc[0].to_dict()
            result = self.client.post(url, json=sample).json
            self.assertEqual(len(result["predictions"]), 2)
            self.assertEqual(result["missing_or_invalid"], [])
            sample["age"] = None
            incomplete = self.client.post(url, json=sample).json
            self.assertEqual(incomplete["missing_or_invalid"], ["age"])
            self.assertFalse(incomplete["predictions"])

    def test_validation(self):
        self.assertEqual(self.client.post("/predict/invalid", json={}).status_code, 404)
        self.assertEqual(self.client.post("/predict/heart", json=[]).status_code, 400)
