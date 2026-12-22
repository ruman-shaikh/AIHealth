from unittest import TestCase
from load import project


def entry(kind, key, **values):
    return {"fullUrl": "urn:uuid:" + key,
            "resource": dict(resourceType=kind, id=key, **values)}


class ProjectionTest(TestCase):
    def test_preserves_encounter_dependencies_and_resolves_drug(self):
        patient = entry("Patient", "p", identifier=[
            {"system": "https://github.com/synthetichealth/synthea", "value": "p"}])
        code = {"text": "Generated medication"}
        bundle = {"entry": [
            patient, entry("Encounter", "old"), entry("Encounter", "recent"),
            entry("Medication", "drug", code=code),
            entry("MedicationRequest", "order", medicationReference={"reference": "urn:uuid:drug"},
                  encounter={"reference": "urn:uuid:old"}),
            entry("Observation", "first"), entry("Observation", "last")]}
        selected = project(bundle, 1)
        self.assertEqual("transaction", selected["type"])
        resources = {e["fullUrl"]: e["resource"] for e in selected["entry"]}
        self.assertIn("urn:uuid:old", resources)
        self.assertIn("urn:uuid:recent", resources)
        self.assertNotIn("urn:uuid:first", resources)
        self.assertEqual(resources["urn:uuid:order"]["medicationCodeableConcept"], code)
        self.assertEqual(6, len(project(bundle, 0)["entry"]))

    def test_rejects_unmarked_patient(self):
        with self.assertRaises(ValueError):
            project({"entry": [entry("Patient", "unknown", identifier=[])]}, 1)
