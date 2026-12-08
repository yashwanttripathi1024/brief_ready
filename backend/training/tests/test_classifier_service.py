"""HTTP smoke tests for the classifier's safe missing-artifact behavior."""
import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from training.service.main import app


class ClassifierServiceTests(unittest.TestCase):
    def test_missing_artifacts_report_not_configured_and_abstain(self):
        with tempfile.TemporaryDirectory() as artifacts:
            with patch.dict(os.environ, {"ML_NLP_ARTIFACTS_DIR": artifacts}):
                with TestClient(app) as client:
                    health = client.get("/health")
                    self.assertEqual(health.status_code, 200)
                    self.assertEqual(health.json()["status"], "not_configured")

                    result = client.post("/classify", json={"text": "I need a secure login page."})
                    self.assertEqual(result.status_code, 200)
                    payload = result.json()
                    self.assertTrue(payload["abstained"])
                    self.assertEqual(payload["labels"], [])
                    self.assertIsNone(payload["model_version"])

    def test_rejects_empty_or_overlong_input(self):
        with tempfile.TemporaryDirectory() as artifacts:
            with patch.dict(os.environ, {"ML_NLP_ARTIFACTS_DIR": artifacts}):
                with TestClient(app) as client:
                    empty = client.post("/classify", json={"text": ""})
                    long = client.post("/classify", json={"text": "x" * 4001})
                    self.assertEqual(empty.status_code, 422)
                    self.assertEqual(long.status_code, 422)


if __name__ == "__main__":
    unittest.main()
