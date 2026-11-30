import csv
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import config


class AccountSessionTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        data_dir = Path(self.temp_dir.name)
        self.paths = patch.multiple(
            config,
            DATA_DIR=data_dir,
            OPTIONS_CSV=data_dir / "question_options.csv",
            SUBMISSIONS_CSV=data_dir / "submissions.csv",
            ANSWERS_CSV=data_dir / "answers.csv",
            USERS_CSV=data_dir / "users.csv",
            AUTH_SESSIONS_CSV=data_dir / "auth_sessions.csv",
        )
        self.paths.start()
        config.init_db()

    def tearDown(self):
        self.paths.stop()
        self.temp_dir.cleanup()

    def test_password_authentication_and_session_revocation(self):
        created = config.register_user("emp-1", "person@example.com", "strong-pass-1")
        user = created["user"]
        stored_user = config._read_dicts(config.USERS_CSV)[0]

        self.assertNotEqual(stored_user["password_hash"], "strong-pass-1")
        self.assertEqual(config.get_user_for_token(created["access_token"]), user)
        self.assertEqual(
            config.login_user("emp-1", "PERSON@example.com", "strong-pass-1")["user"],
            user,
        )
        with self.assertRaises(config.InvalidCredentialsError):
            config.login_user("emp-1", "person@example.com", "wrong-pass-1")

        config.revoke_auth_session(created["access_token"])
        self.assertIsNone(config.get_user_for_token(created["access_token"]))

    def test_progress_resumes_for_owner_and_cannot_be_saved_by_another_user(self):
        first = config.register_user("emp-1", "first@example.com", "strong-pass-1")["user"]
        second = config.register_user("emp-2", "second@example.com", "strong-pass-2")["user"]

        session = config.start_or_resume_session(
            first["employee_id"], first["email"], first["user_id"]
        )
        config.save_progress(
            session["submission_id"],
            {"A01": "Choice A"},
            "A01",
            first["user_id"],
        )

        resumed = config.start_or_resume_session(
            first["employee_id"], first["email"], first["user_id"]
        )
        self.assertTrue(resumed["resumed"])
        self.assertEqual(resumed["answers"], {"A01": "Choice A"})

        with self.assertRaises(PermissionError):
            config.save_progress(
                session["submission_id"],
                {"A01": "Tampered"},
                "A01",
                second["user_id"],
            )

    def test_signup_claims_legacy_progress_for_same_identity(self):
        with open(config.SUBMISSIONS_CSV, "w", newline="", encoding="utf-8") as file:
            writer = csv.DictWriter(
                file,
                fieldnames=[
                    "submission_id",
                    "employee_id",
                    "email",
                    "status",
                    "started_at",
                    "submitted_at",
                    "last_question_id",
                ],
            )
            writer.writeheader()
            writer.writerow(
                {
                    "submission_id": "1",
                    "employee_id": "emp-1",
                    "email": "person@example.com",
                    "status": "in_progress",
                    "started_at": "2026-01-01 00:00:00",
                    "last_question_id": "A01",
                }
            )
        with open(config.ANSWERS_CSV, "w", newline="", encoding="utf-8") as file:
            writer = csv.DictWriter(file, fieldnames=config.ANSWER_HEADERS)
            writer.writeheader()
            writer.writerow(
                {
                    "submission_id": "1",
                    "question_id": "A01",
                    "answer": "Choice A",
                }
            )

        user = config.register_user(
            "emp-1", "person@example.com", "strong-pass-1"
        )["user"]
        resumed = config.start_or_resume_session(
            user["employee_id"], user["email"], user["user_id"]
        )

        self.assertEqual(resumed["submission_id"], "1")
        self.assertTrue(resumed["resumed"])
        self.assertEqual(resumed["answers"], {"A01": "Choice A"})


if __name__ == "__main__":
    unittest.main()
