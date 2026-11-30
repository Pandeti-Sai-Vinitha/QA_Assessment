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
    CatalogError,
    CatalogNotFoundError,
    get_question_catalog,
    get_admin_catalog,
    create_section,
    rename_section,
    delete_section,
    create_dimension,
    rename_dimension,
    delete_dimension,
    create_question,
    update_question,
    delete_question,
    move_question,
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


class SectionBody(BaseModel):
    name: str = Field(..., max_length=200)


class SectionRenameBody(BaseModel):
    name: str = Field(..., max_length=200)
    new_name: str = Field(..., max_length=200)


class DimensionBody(BaseModel):
    section: str = Field(..., max_length=200)
    name: str = Field(..., max_length=200)


class DimensionRenameBody(DimensionBody):
    new_name: str = Field(..., max_length=200)


class QuestionBody(BaseModel):
    section: str = Field(..., max_length=200)
    dimension: str = Field(..., max_length=200)
    question: str = Field(..., max_length=1000)
    response_type: str
    options: List[str] = Field(default_factory=list, max_length=50)
    evidence: str = Field(default="", max_length=500)
    mandatory: bool = True


class MoveBody(BaseModel):
    direction: str


def _catalog_call(fn, *args):
    try:
        return fn(*args)
    except CatalogNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except CatalogError as e:
        raise HTTPException(status_code=422, detail=str(e))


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


@app.get("/catalog/questions")
def catalog_questions():
    """Current question bank (ordered) for the respondent app."""
    return get_question_catalog()


@app.get("/admin/catalog", dependencies=[Depends(require_admin)])
def admin_catalog():
    return get_admin_catalog()


@app.post("/admin/sections", dependencies=[Depends(require_admin)], status_code=201)
def admin_create_section(body: SectionBody):
    return _catalog_call(create_section, body.name)


@app.post("/admin/sections/rename", dependencies=[Depends(require_admin)])
def admin_rename_section(body: SectionRenameBody):
    return _catalog_call(rename_section, body.name, body.new_name)


@app.post("/admin/sections/delete", dependencies=[Depends(require_admin)])
def admin_delete_section(body: SectionBody):
    return _catalog_call(delete_section, body.name)


@app.post("/admin/dimensions", dependencies=[Depends(require_admin)], status_code=201)
def admin_create_dimension(body: DimensionBody):
    return _catalog_call(create_dimension, body.section, body.name)


@app.post("/admin/dimensions/rename", dependencies=[Depends(require_admin)])
def admin_rename_dimension(body: DimensionRenameBody):
    return _catalog_call(rename_dimension, body.section, body.name, body.new_name)


@app.post("/admin/dimensions/delete", dependencies=[Depends(require_admin)])
def admin_delete_dimension(body: DimensionBody):
    return _catalog_call(delete_dimension, body.section, body.name)


@app.post("/admin/questions", dependencies=[Depends(require_admin)], status_code=201)
def admin_create_question(body: QuestionBody):
    return _catalog_call(create_question, body.model_dump())


@app.put("/admin/questions/{question_id}", dependencies=[Depends(require_admin)])
def admin_update_question(question_id: str, body: QuestionBody):
    return _catalog_call(update_question, question_id, body.model_dump())


@app.delete("/admin/questions/{question_id}", dependencies=[Depends(require_admin)])
def admin_delete_question(question_id: str):
    return _catalog_call(delete_question, question_id)


@app.post("/admin/questions/{question_id}/move", dependencies=[Depends(require_admin)])
def admin_move_question(question_id: str, body: MoveBody):
    return _catalog_call(move_question, question_id, body.direction)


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
