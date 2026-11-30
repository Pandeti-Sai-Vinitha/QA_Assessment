import hmac
import os

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field
from typing import Dict, List, Any, Optional, Union

from config import (
    AccountAlreadyExistsError,
    InvalidCredentialsError,
    get_user_for_token,
    init_db,
    login_user,
    register_user,
    revoke_auth_session,
    start_or_resume_session,
    save_progress,
    complete_submission,
    get_answer_counts,
    get_all_submissions,
    get_all_answers,
    is_admin_user,
    get_admin_overview,
    build_data_folder_zip,
)

app = FastAPI(title="QE Assessment API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

init_db()


class AccountRequest(BaseModel):
    employee_id: str = Field(..., min_length=1, max_length=64)
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=8, max_length=128)


class SessionSave(BaseModel):
    submission_id: str
    answers: Dict[str, Union[str, List[str]]] = Field(default_factory=dict)
    last_question_id: Optional[str] = None


def require_user(authorization: Optional[str] = Header(default=None)) -> dict[str, str]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Sign in required")
    user = get_user_for_token(authorization[7:].strip())
    if not user:
        raise HTTPException(status_code=401, detail="Session expired or invalid")
    return user


def require_admin(user: dict[str, str] = Depends(require_user)) -> dict[str, str]:
    if not is_admin_user(user):
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


def require_reporting_key(x_reporting_key: Optional[str] = Header(default=None)) -> None:
    expected = os.getenv("REPORTING_API_KEY")
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="Reporting is disabled until REPORTING_API_KEY is configured",
        )
    if not x_reporting_key or not hmac.compare_digest(x_reporting_key, expected):
        raise HTTPException(status_code=401, detail="Invalid reporting key")


@app.post("/auth/signup", status_code=201)
def auth_signup(body: AccountRequest):
    try:
        return register_user(body.employee_id, body.email, body.password)
    except AccountAlreadyExistsError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


@app.post("/auth/login")
def auth_login(body: AccountRequest):
    try:
        return login_user(body.employee_id, body.email, body.password)
    except InvalidCredentialsError:
        raise HTTPException(
            status_code=401, detail="Invalid Employee ID, email, or password"
        )


@app.post("/auth/logout", dependencies=[Depends(require_user)])
def auth_logout(authorization: str = Header(...)):
    revoke_auth_session(authorization[7:].strip())
    return {"status": "signed_out"}


@app.post("/session/start")
def session_start(user: dict[str, str] = Depends(require_user)):
    """Create a new in-progress submission or resume an existing one."""
    if is_admin_user(user):
        raise HTTPException(status_code=403, detail="Admin accounts use the admin dashboard")
    try:
        return start_or_resume_session(
            user["employee_id"], user["email"], user["user_id"]
        )
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))


@app.post("/session/save")
def session_save(body: SessionSave, user: dict[str, str] = Depends(require_user)):
    """Autosave / mid-survey progress into normalized answers.csv."""
    try:
        return save_progress(
            body.submission_id,
            body.answers,
            body.last_question_id,
            user["user_id"],
        )
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/session/complete")
def session_complete(body: SessionSave, user: dict[str, str] = Depends(require_user)):
    """Mark submission completed and persist final normalized answers."""
    try:
        return complete_submission(
            body.submission_id,
            body.answers,
            body.last_question_id,
            user["user_id"],
        )
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/admin/overview")
def admin_overview(admin: dict[str, str] = Depends(require_admin)):
    try:
        return get_admin_overview()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/admin/download-data")
def admin_download_data(admin: dict[str, str] = Depends(require_admin)):
    try:
        payload = build_data_folder_zip()
        return Response(
            content=payload,
            media_type="application/zip",
            headers={
                "Content-Disposition": 'attachment; filename="qe_assessment_data.zip"'
            },
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get(
    "/analytics/counts",
    response_model=List[Dict[str, Any]],
    dependencies=[Depends(require_reporting_key)],
)
def analytics_counts(
    status: str = "all",
):
    """
    Aggregated counts: question_id, answer, response_count.

    Query: ?status=all|completed|in_progress
    Default is all (includes in-progress saves). Use completed for final reports.
    """
    try:
        return get_answer_counts(status=status)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get(
    "/submissions",
    response_model=List[Dict[str, Any]],
    dependencies=[Depends(require_reporting_key)],
)
def list_submissions():
    try:
        return get_all_submissions()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get(
    "/answers",
    response_model=List[Dict[str, Any]],
    dependencies=[Depends(require_reporting_key)],
)
def list_answers():
    try:
        return get_all_answers()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/health")
def health():
    return {"status": "ok"}
