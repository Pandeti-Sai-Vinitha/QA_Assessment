"""
Normalized CSV storage for QE Assessment.

Files in Backend/data/:
  - question_options.csv  (master options from questions.csv)
  - submissions.csv       (one row per attempt)
  - answers.csv           (one row per selected/entered answer value)
  - users.csv             (account details with password hashes)
  - auth_sessions.csv     (hashed bearer tokens)
"""

from __future__ import annotations

import csv
import hashlib
import hmac
import os
import re
import secrets
import sys
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

DATA_DIR = Path(
    os.environ.get(
        "SURVEY_DATA_DIR", str(Path(__file__).resolve().parent / "data")
    )
).resolve()
QUESTIONS_CSV = Path(__file__).resolve().parent.parent / "Frontend" / "questions.csv"
OPTIONS_CSV = DATA_DIR / "question_options.csv"
SUBMISSIONS_CSV = DATA_DIR / "submissions.csv"
ANSWERS_CSV = DATA_DIR / "answers.csv"
USERS_CSV = DATA_DIR / "users.csv"
AUTH_SESSIONS_CSV = DATA_DIR / "auth_sessions.csv"
DATA_LOCK_FILE = DATA_DIR / ".csv.lock"

_MULTI_SEP = " | "
# In-process lock + OS file lock so concurrent users / workers don't corrupt CSVs
_lock = threading.RLock()
_os_lock_depth = 0
_os_lock_fh = None

SUBMISSION_HEADERS = [
    "submission_id",
    "user_id",
    "employee_id",
    "email",
    "status",
    "started_at",
    "submitted_at",
    "last_question_id",
    "updated_at",
]
# Denormalized employee_id/email on each answer row keeps multi-user rows readable
# and aligned even when browsing answers.csv alone.
ANSWER_HEADERS = [
    "submission_id",
    "employee_id",
    "email",
    "question_id",
    "answer",
]
OPTION_HEADERS = ["question_id", "option_id", "option_text"]
USER_HEADERS = ["user_id", "employee_id", "email", "password_hash", "role", "created_at"]
AUTH_SESSION_HEADERS = ["token_hash", "user_id", "expires_at", "created_at"]
AUTH_SESSION_SECONDS = 60 * 60 * 24 * 30
_PASSWORD_ITERATIONS = 310_000
ADMIN_EMPLOYEE_ID = "1"
ADMIN_EMAIL = "admin@hexaware.com"
ADMIN_PASSWORD = "admin@hexaware.com"


class AccountAlreadyExistsError(ValueError):
    pass


class InvalidCredentialsError(ValueError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


@contextmanager
def _data_lock() -> Iterator[None]:
    """
    Thread + process lock around all CSV read-modify-write operations.
    Re-entrant in the same thread (nested calls share one OS lock).
    """
    global _os_lock_depth, _os_lock_fh
    with _lock:
        if _os_lock_depth == 0:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            _os_lock_fh = open(DATA_LOCK_FILE, "a+", encoding="utf-8")
            if sys.platform == "win32":
                import msvcrt

                _os_lock_fh.seek(0)
                if _os_lock_fh.read(1) == "":
                    _os_lock_fh.write("0")
                    _os_lock_fh.flush()
                _os_lock_fh.seek(0)
                while True:
                    try:
                        msvcrt.locking(_os_lock_fh.fileno(), msvcrt.LK_NBLCK, 1)
                        break
                    except OSError:
                        time.sleep(0.05)
            else:
                import fcntl

                fcntl.flock(_os_lock_fh.fileno(), fcntl.LOCK_EX)
        _os_lock_depth += 1
        try:
            yield
        finally:
            _os_lock_depth -= 1
            if _os_lock_depth == 0 and _os_lock_fh is not None:
                try:
                    if sys.platform == "win32":
                        import msvcrt

                        _os_lock_fh.seek(0)
                        msvcrt.locking(_os_lock_fh.fileno(), msvcrt.LK_UNLCK, 1)
                    else:
                        import fcntl

                        fcntl.flock(_os_lock_fh.fileno(), fcntl.LOCK_UN)
                except OSError:
                    pass
                _os_lock_fh.close()
                _os_lock_fh = None


def _ensure_csv(path: Path, headers: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists() or not path.read_text(encoding="utf-8").strip():
        with open(path, "w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerow(headers)
        return

    with open(path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        existing_headers = reader.fieldnames or []
        rows = list(reader)
    if list(existing_headers) != headers:
        _write_dicts(path, headers, rows)


def _read_dicts(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _write_dicts(path: Path, headers: list[str], rows: list[dict[str, Any]]) -> None:
    """Atomic rewrite via temp file + os.replace (with Windows retry)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + f".{os.getpid()}.{threading.get_ident()}.tmp")
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=headers, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow({h: row.get(h, "") for h in headers})
        f.flush()
        os.fsync(f.fileno())

    last_err: Exception | None = None
    for attempt in range(8):
        try:
            os.replace(tmp, path)
            return
        except PermissionError as exc:
            last_err = exc
            time.sleep(0.05 * (attempt + 1))
        except OSError as exc:
            last_err = exc
            time.sleep(0.05 * (attempt + 1))
    if last_err:
        raise last_err


def _backfill_answer_identity(answer_rows: list[dict[str, str]]) -> list[dict[str, str]]:
    """Fill employee_id/email on older answer rows from submissions.csv."""
    if not answer_rows:
        return answer_rows
    if all(row.get("employee_id") and row.get("email") for row in answer_rows):
        return answer_rows
    by_sid = {
        s.get("submission_id"): s for s in _read_dicts(SUBMISSIONS_CSV) if s.get("submission_id")
    }
    for row in answer_rows:
        sub = by_sid.get(row.get("submission_id", ""), {})
        if not row.get("employee_id"):
            row["employee_id"] = sub.get("employee_id", "")
        if not row.get("email"):
            row["email"] = sub.get("email", "")
    return answer_rows


def _replace_submission_answers(
    submission_id: str,
    employee_id: str,
    email: str,
    answers: dict[str, str | list[str] | None],
) -> list[dict[str, str]]:
    """
    Keep every other user's answer rows intact.
    Replace ONLY this submission_id's rows with the latest normalized answers.
    """
    sid = str(submission_id)
    all_answers = _backfill_answer_identity(_read_dicts(ANSWERS_CSV))
    kept = [a for a in all_answers if a.get("submission_id") != sid]
    for qid, ans in _expand_answers(answers):
        kept.append(
            {
                "submission_id": sid,
                "employee_id": employee_id,
                "email": email,
                "question_id": qid,
                "answer": ans,
            }
        )
    # Stable order: by submission_id then question_id for readable CSVs
    kept.sort(
        key=lambda r: (
            int(r.get("submission_id") or 0) if str(r.get("submission_id", "")).isdigit() else 0,
            r.get("question_id", ""),
            r.get("answer", ""),
        )
    )
    _write_dicts(ANSWERS_CSV, ANSWER_HEADERS, kept)
    return kept


def _parse_options(options: str) -> list[str]:
    if not options or not options.strip():
        return []
    return [o.strip() for o in options.split("|") if o.strip()]


def rebuild_question_options() -> None:
    """Regenerate question_options.csv from Frontend/questions.csv."""
    if not QUESTIONS_CSV.exists():
        _ensure_csv(OPTIONS_CSV, OPTION_HEADERS)
        return
    rows: list[dict[str, Any]] = []
    with open(QUESTIONS_CSV, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            qid = row.get("id") or row.get("question_id")
            if not qid:
                continue
            for i, opt in enumerate(_parse_options(row.get("response_options", "")), start=1):
                rows.append(
                    {"question_id": qid, "option_id": str(i), "option_text": opt}
                )
    _write_dicts(OPTIONS_CSV, OPTION_HEADERS, rows)


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not OPTIONS_CSV.exists():
        rebuild_question_options()
    else:
        _ensure_csv(OPTIONS_CSV, OPTION_HEADERS)
    _ensure_csv(SUBMISSIONS_CSV, SUBMISSION_HEADERS)
    _ensure_csv(ANSWERS_CSV, ANSWER_HEADERS)
    answers = _read_dicts(ANSWERS_CSV)
    if answers and any(not a.get("employee_id") or not a.get("email") for a in answers):
        _write_dicts(
            ANSWERS_CSV, ANSWER_HEADERS, _backfill_answer_identity(answers)
        )
    _ensure_csv(USERS_CSV, USER_HEADERS)
    _ensure_csv(AUTH_SESSIONS_CSV, AUTH_SESSION_HEADERS)
    _ensure_admin_user()


def _next_user_id(users: list[dict[str, str]]) -> str:
    max_id = 0
    for user in users:
        try:
            max_id = max(max_id, int(user.get("user_id") or 0))
        except ValueError:
            continue
    return str(max_id + 1)


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, _PASSWORD_ITERATIONS
    )
    return f"pbkdf2_sha256${_PASSWORD_ITERATIONS}${salt.hex()}${digest.hex()}"


def _password_matches(password: str, stored_hash: str) -> bool:
    try:
        algorithm, iterations, salt_hex, digest_hex = stored_hash.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            bytes.fromhex(salt_hex),
            int(iterations),
        )
        return hmac.compare_digest(digest.hex(), digest_hex)
    except (TypeError, ValueError):
        return False


def _public_user(user: dict[str, str]) -> dict[str, str]:
    return {
        "user_id": user["user_id"],
        "employee_id": user["employee_id"],
        "email": user["email"],
        "role": (user.get("role") or "user").strip().lower() or "user",
    }


def _ensure_admin_user() -> None:
    """Seed / refresh fixed admin account (employee_id=1, admin@hexaware.com)."""
    users = _read_dicts(USERS_CSV)
    changed = False
    for user in users:
        if not user.get("role"):
            user["role"] = "user"
            changed = True

    admin = next(
        (
            u
            for u in users
            if u.get("employee_id", "").strip() == ADMIN_EMPLOYEE_ID
            or u.get("email", "").strip().lower() == ADMIN_EMAIL
        ),
        None,
    )
    if admin:
        needs_update = (
            admin.get("employee_id", "").strip() != ADMIN_EMPLOYEE_ID
            or admin.get("email", "").strip().lower() != ADMIN_EMAIL
            or (admin.get("role") or "").strip().lower() != "admin"
            or not _password_matches(ADMIN_PASSWORD, admin.get("password_hash", ""))
        )
        if needs_update:
            admin["employee_id"] = ADMIN_EMPLOYEE_ID
            admin["email"] = ADMIN_EMAIL
            admin["password_hash"] = _hash_password(ADMIN_PASSWORD)
            admin["role"] = "admin"
            changed = True
    else:
        users.append(
            {
                "user_id": _next_user_id(users),
                "employee_id": ADMIN_EMPLOYEE_ID,
                "email": ADMIN_EMAIL,
                "password_hash": _hash_password(ADMIN_PASSWORD),
                "role": "admin",
                "created_at": _now(),
            }
        )
        changed = True

    if changed:
        _write_dicts(USERS_CSV, USER_HEADERS, users)


def _create_auth_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    sessions = [
        row
        for row in _read_dicts(AUTH_SESSIONS_CSV)
        if int(row.get("expires_at") or 0) > now
    ]
    sessions.append(
        {
            "token_hash": hashlib.sha256(token.encode("utf-8")).hexdigest(),
            "user_id": user_id,
            "expires_at": str(now + AUTH_SESSION_SECONDS),
            "created_at": _now(),
        }
    )
    _write_dicts(AUTH_SESSIONS_CSV, AUTH_SESSION_HEADERS, sessions)
    return token


def register_user(employee_id: str, email: str, password: str) -> dict[str, Any]:
    emp = employee_id.strip()
    mail = email.strip().lower()
    if not emp or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", mail):
        raise ValueError("Enter a valid Employee ID and email")
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters")

    with _data_lock():
        init_db()
        users = _read_dicts(USERS_CSV)
        if any(
            user.get("employee_id", "").strip() == emp
            or user.get("email", "").strip().lower() == mail
            for user in users
        ):
            raise AccountAlreadyExistsError(
                "An account already exists for this Employee ID or email"
            )

        if emp == ADMIN_EMPLOYEE_ID or mail == ADMIN_EMAIL:
            raise AccountAlreadyExistsError(
                "This Employee ID / email is reserved for the admin account"
            )

        user = {
            "user_id": _next_user_id(users),
            "employee_id": emp,
            "email": mail,
            "password_hash": _hash_password(password),
            "role": "user",
            "created_at": _now(),
        }
        users.append(user)
        _write_dicts(USERS_CSV, USER_HEADERS, users)

        submissions = _read_dicts(SUBMISSIONS_CSV)
        changed = False
        for submission in submissions:
            if (
                submission.get("employee_id", "").strip() == emp
                and submission.get("email", "").strip().lower() == mail
                and not submission.get("user_id")
            ):
                submission["user_id"] = user["user_id"]
                changed = True
        if changed:
            _write_dicts(SUBMISSIONS_CSV, SUBMISSION_HEADERS, submissions)

        return {
            "user": _public_user(user),
            "access_token": _create_auth_session(user["user_id"]),
        }


def login_user(employee_id: str, email: str, password: str) -> dict[str, Any]:
    emp = employee_id.strip()
    mail = email.strip().lower()
    with _data_lock():
        init_db()
        user = next(
            (
                row
                for row in _read_dicts(USERS_CSV)
                if row.get("employee_id", "").strip() == emp
                and row.get("email", "").strip().lower() == mail
            ),
            None,
        )
        if not user or not _password_matches(
            password, user.get("password_hash", "")
        ):
            raise InvalidCredentialsError("Invalid Employee ID, email, or password")
        return {
            "user": _public_user(user),
            "access_token": _create_auth_session(user["user_id"]),
        }


def get_user_for_token(token: str) -> dict[str, str] | None:
    if not token:
        return None
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    with _data_lock():
        init_db()
        sessions = _read_dicts(AUTH_SESSIONS_CSV)
        now = int(time.time())
        session = next(
            (
                row
                for row in sessions
                if hmac.compare_digest(row.get("token_hash", ""), token_hash)
                and int(row.get("expires_at") or 0) > now
            ),
            None,
        )
        remaining_sessions = [
            row for row in sessions if int(row.get("expires_at") or 0) > now
        ]
        if len(remaining_sessions) != len(sessions):
            _write_dicts(AUTH_SESSIONS_CSV, AUTH_SESSION_HEADERS, remaining_sessions)
        if not session:
            return None
        user = next(
            (
                row
                for row in _read_dicts(USERS_CSV)
                if row.get("user_id") == session.get("user_id")
            ),
            None,
        )
        return _public_user(user) if user else None


def revoke_auth_session(token: str) -> None:
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    with _data_lock():
        init_db()
        sessions = [
            row
            for row in _read_dicts(AUTH_SESSIONS_CSV)
            if not hmac.compare_digest(row.get("token_hash", ""), token_hash)
        ]
        _write_dicts(AUTH_SESSIONS_CSV, AUTH_SESSION_HEADERS, sessions)


def _next_submission_id(subs: list[dict[str, str]]) -> str:
    max_id = 0
    for s in subs:
        try:
            max_id = max(max_id, int(s.get("submission_id") or 0))
        except ValueError:
            continue
    return str(max_id + 1)


def _answers_to_map(answer_rows: list[dict[str, str]], submission_id: str) -> dict[str, str]:
    """Collapse normalized answer rows into UI map: multi-choice joined with ' | '."""
    buckets: dict[str, list[str]] = {}
    for row in answer_rows:
        if row.get("submission_id") != str(submission_id):
            continue
        qid = row.get("question_id", "")
        ans = (row.get("answer") or "").strip()
        if not qid or not ans:
            continue
        buckets.setdefault(qid, []).append(ans)
    return {qid: _MULTI_SEP.join(vals) for qid, vals in buckets.items()}


def _expand_answers(answers: dict[str, str | list[str] | None]) -> list[tuple[str, str]]:
    """Expand UI answer map into (question_id, answer_value) pairs."""
    out: list[tuple[str, str]] = []
    for qid, raw in answers.items():
        if raw is None:
            continue
        if isinstance(raw, list):
            values = [str(v).strip() for v in raw if str(v).strip()]
        else:
            text = str(raw).strip()
            if not text:
                continue
            # Multi-choice values are joined with " | " in the UI
            if _MULTI_SEP in text:
                values = [v.strip() for v in text.split(_MULTI_SEP) if v.strip()]
            else:
                values = [text]
        for v in values:
            out.append((qid, v))
    return out


def start_or_resume_session(
    employee_id: str, email: str, user_id: str
) -> dict[str, Any]:
    """
    Return an in-progress session for this employee+email, or create a new one.
    If a completed submission already exists, return status=completed (no new session).
    """
    with _data_lock():
        init_db()
        emp = employee_id.strip()
        mail = email.strip().lower()
        if emp == ADMIN_EMPLOYEE_ID or mail == ADMIN_EMAIL:
            raise PermissionError("Admin accounts cannot take the assessment")

        subs = _read_dicts(SUBMISSIONS_CSV)
        answers = _read_dicts(ANSWERS_CSV)

        # Prefer latest matching submission
        matches = [
            s
            for s in subs
            if s.get("employee_id", "").strip() == emp
            and s.get("email", "").strip().lower() == mail
        ]
        for submission in matches:
            owner_id = submission.get("user_id", "")
            if owner_id and owner_id != user_id:
                raise PermissionError("This submission belongs to another account")
            if not owner_id:
                submission["user_id"] = user_id
        if matches and any(sub.get("user_id") == user_id for sub in matches):
            _write_dicts(SUBMISSIONS_CSV, SUBMISSION_HEADERS, subs)

        matches.sort(key=lambda s: int(s.get("submission_id") or 0), reverse=True)

        for s in matches:
            if s.get("status") == "in_progress":
                sid = s["submission_id"]
                return {
                    "submission_id": sid,
                    "employee_id": emp,
                    "email": email.strip(),
                    "status": "in_progress",
                    "resumed": True,
                    "last_question_id": s.get("last_question_id") or "",
                    "answers": _answers_to_map(answers, sid),
                    "started_at": s.get("started_at", ""),
                }

        for s in matches:
            if s.get("status") == "completed":
                sid = s["submission_id"]
                return {
                    "submission_id": sid,
                    "employee_id": emp,
                    "email": email.strip(),
                    "status": "completed",
                    "resumed": False,
                    "last_question_id": s.get("last_question_id") or "",
                    "answers": _answers_to_map(answers, sid),
                    "submitted_at": s.get("submitted_at", ""),
                }

        sid = _next_submission_id(subs)
        now = _now()
        new_sub = {
            "submission_id": sid,
            "user_id": user_id,
            "employee_id": emp,
            "email": email.strip(),
            "status": "in_progress",
            "started_at": now,
            "submitted_at": "",
            "last_question_id": "",
            "updated_at": now,
        }
        subs.append(new_sub)
        _write_dicts(SUBMISSIONS_CSV, SUBMISSION_HEADERS, subs)
        return {
            "submission_id": sid,
            "employee_id": emp,
            "email": email.strip(),
            "status": "in_progress",
            "resumed": False,
            "last_question_id": "",
            "answers": {},
            "started_at": now,
        }


def save_progress(
    submission_id: str,
    answers: dict[str, str | list[str] | None],
    last_question_id: str | None = None,
    user_id: str | None = None,
) -> dict[str, Any]:
    """
    Persist mid-survey answers for ONE submission only.

    Other users' rows in answers.csv are left untouched. Multi-choice values
    are stored as separate rows under the same submission_id.
    """
    with _data_lock():
        init_db()
        subs = _read_dicts(SUBMISSIONS_CSV)
        sid = str(submission_id)
        sub = next((s for s in subs if s.get("submission_id") == sid), None)
        if not sub:
            raise ValueError(f"Unknown submission_id: {sid}")
        if user_id is not None and sub.get("user_id") != user_id:
            raise PermissionError("This submission belongs to another account")
        if sub.get("status") == "completed":
            raise ValueError("Submission already completed")

        now = _now()
        if last_question_id is not None:
            sub["last_question_id"] = last_question_id
        sub["updated_at"] = now
        _write_dicts(SUBMISSIONS_CSV, SUBMISSION_HEADERS, subs)

        all_answers = _replace_submission_answers(
            sid,
            sub.get("employee_id", ""),
            sub.get("email", ""),
            answers,
        )
        return {
            "submission_id": sid,
            "status": "in_progress",
            "last_question_id": sub.get("last_question_id", ""),
            "answer_rows": len([a for a in all_answers if a.get("submission_id") == sid]),
        }


def complete_submission(
    submission_id: str,
    answers: dict[str, str | list[str] | None],
    last_question_id: str | None = None,
    user_id: str | None = None,
) -> dict[str, Any]:
    with _data_lock():
        init_db()
        subs = _read_dicts(SUBMISSIONS_CSV)
        sid = str(submission_id)
        sub = next((s for s in subs if s.get("submission_id") == sid), None)
        if not sub:
            raise ValueError(f"Unknown submission_id: {sid}")
        if user_id is not None and sub.get("user_id") != user_id:
            raise PermissionError("This submission belongs to another account")
        if sub.get("status") == "completed":
            return {
                "submission_id": sid,
                "status": "completed",
                "message": "Already completed",
            }

        now = _now()
        if last_question_id is not None:
            sub["last_question_id"] = last_question_id
        sub["status"] = "completed"
        sub["submitted_at"] = now
        sub["updated_at"] = now

        all_answers = _replace_submission_answers(
            sid,
            sub.get("employee_id", ""),
            sub.get("email", ""),
            answers,
        )
        _write_dicts(SUBMISSIONS_CSV, SUBMISSION_HEADERS, subs)

        return {
            "submission_id": sid,
            "status": "completed",
            "submitted_at": now,
            "answer_rows": len([a for a in all_answers if a.get("submission_id") == sid]),
        }


def get_answer_counts(
    status: str = "all", user_id: str | None = None
) -> list[dict[str, Any]]:
    """
    Reporting helper: question_id, answer, response_count.

    status:
      - "completed"   → only finished submissions (final reports)
      - "in_progress" → only mid-survey saves
      - "all"         → both (useful while testing / dashboards)
    """
    with _data_lock():
        init_db()
        status = (status or "all").strip().lower()
        allowed = {"completed", "in_progress", "all"}
        if status not in allowed:
            raise ValueError(f"status must be one of {sorted(allowed)}")

        subs = _read_dicts(SUBMISSIONS_CSV)
        if status == "all":
            include_ids = {
                s["submission_id"]
                for s in subs
                if s.get("submission_id")
                and (user_id is None or s.get("user_id") == user_id)
            }
        else:
            include_ids = {
                s["submission_id"]
                for s in subs
                if s.get("status") == status
                and s.get("submission_id")
                and (user_id is None or s.get("user_id") == user_id)
            }

        counts: dict[tuple[str, str], int] = {}
        for row in _read_dicts(ANSWERS_CSV):
            if row.get("submission_id") not in include_ids:
                continue
            key = (row.get("question_id", ""), row.get("answer", ""))
            if not key[0] or not key[1]:
                continue
            counts[key] = counts.get(key, 0) + 1
        return [
            {"question_id": q, "answer": a, "response_count": c}
            for (q, a), c in sorted(counts.items())
        ]


def get_all_submissions(user_id: str | None = None) -> list[dict[str, str]]:
    with _data_lock():
        init_db()
        submissions = _read_dicts(SUBMISSIONS_CSV)
        if user_id is None:
            return submissions
        return [s for s in submissions if s.get("user_id") == user_id]


def get_all_answers(user_id: str | None = None) -> list[dict[str, str]]:
    with _data_lock():
        init_db()
        answers = _read_dicts(ANSWERS_CSV)
        if user_id is None:
            return answers
        submission_ids = {
            s.get("submission_id")
            for s in _read_dicts(SUBMISSIONS_CSV)
            if s.get("user_id") == user_id
        }
        return [a for a in answers if a.get("submission_id") in submission_ids]


def is_admin_user(user: dict[str, str] | None) -> bool:
    if not user:
        return False
    return (user.get("role") or "").strip().lower() == "admin"


def _total_question_count() -> int:
    if not QUESTIONS_CSV.exists():
        return 0
    with open(QUESTIONS_CSV, newline="", encoding="utf-8") as f:
        return sum(1 for row in csv.DictReader(f) if row.get("id") or row.get("question_id"))


def get_admin_overview() -> dict[str, Any]:
    """Respondent list with answered/total counts for the admin dashboard."""
    with _data_lock():
        init_db()
        total_questions = _total_question_count()
        answers = _read_dicts(ANSWERS_CSV)
        answered_by_sid: dict[str, set[str]] = {}
        for row in answers:
            sid = row.get("submission_id", "")
            qid = row.get("question_id", "")
            if sid and qid:
                answered_by_sid.setdefault(sid, set()).add(qid)

        respondents = []
        for sub in _read_dicts(SUBMISSIONS_CSV):
            # Skip admin-owned rows if any
            if (
                sub.get("employee_id", "").strip() == ADMIN_EMPLOYEE_ID
                or sub.get("email", "").strip().lower() == ADMIN_EMAIL
            ):
                continue
            sid = sub.get("submission_id", "")
            answered = len(answered_by_sid.get(sid, set()))
            respondents.append(
                {
                    "submission_id": sid,
                    "employee_id": sub.get("employee_id", ""),
                    "email": sub.get("email", ""),
                    "status": sub.get("status", ""),
                    "answered_count": answered,
                    "total_questions": total_questions,
                    "last_question_id": sub.get("last_question_id", ""),
                    "started_at": sub.get("started_at", ""),
                    "submitted_at": sub.get("submitted_at", ""),
                    "updated_at": sub.get("updated_at", ""),
                }
            )

        respondents.sort(
            key=lambda r: int(r["submission_id"]) if str(r["submission_id"]).isdigit() else 0,
            reverse=True,
        )
        completed = sum(1 for r in respondents if r["status"] == "completed")
        in_progress = sum(1 for r in respondents if r["status"] == "in_progress")
        return {
            "total_respondents": len(respondents),
            "completed_count": completed,
            "in_progress_count": in_progress,
            "total_questions": total_questions,
            "respondents": respondents,
        }


def build_data_folder_zip() -> bytes:
    """Zip all .csv files from Backend/data for admin download."""
    import io
    import zipfile

    with _data_lock():
        init_db()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for path in sorted(DATA_DIR.glob("*.csv")):
                # Do not ship password hashes
                if path.name == USERS_CSV.name:
                    users = [
                        {
                            "user_id": u.get("user_id", ""),
                            "employee_id": u.get("employee_id", ""),
                            "email": u.get("email", ""),
                            "role": u.get("role", "user"),
                            "created_at": u.get("created_at", ""),
                        }
                        for u in _read_dicts(USERS_CSV)
                    ]
                    text_buf = io.StringIO()
                    writer = csv.DictWriter(
                        text_buf,
                        fieldnames=[
                            "user_id",
                            "employee_id",
                            "email",
                            "role",
                            "created_at",
                        ],
                    )
                    writer.writeheader()
                    writer.writerows(users)
                    zf.writestr("users.csv", text_buf.getvalue())
                    continue
                if path.name == AUTH_SESSIONS_CSV.name:
                    continue
                zf.write(path, arcname=path.name)
        return buf.getvalue()
