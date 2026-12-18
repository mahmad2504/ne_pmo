from pathlib import Path

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from app.auth import require_admin
from app.errors import AppError
from app.services import backup as service

router = APIRouter(prefix="/api/backup", tags=["backup"])


class RemoteBackupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)


@router.get("/progress", dependencies=[Depends(require_admin)])
def backup_progress():
    return service.upload_status()


@router.get("/remote", dependencies=[Depends(require_admin)])
def list_remote_backups():
    return {"backups": service.list_remote_backups(), "current": service.current_import()}


@router.post("/remote", dependencies=[Depends(require_admin)])
def import_remote_backup(body: RemoteBackupRequest):
    detail = service.import_remote(body.name)
    return {"detail": detail, "current": service.current_import()}


@router.get("")
def export_backup(user: dict = Depends(require_admin)):
    username = str(user.get("preferred_username") or "")
    archive, finish, remote, warning = service.export_archive(username)
    headers = {}
    if remote:
        headers["X-Backup-Path"] = remote
    if warning:
        headers["X-Backup-Error"] = warning
    headers = headers or None
    return FileResponse(
        archive,
        media_type="application/gzip",
        filename=archive.name,
        headers=headers,
        background=BackgroundTask(finish),
    )


@router.post("", dependencies=[Depends(require_admin)])
def import_backup(file: UploadFile = File(...)):
    filename = Path((file.filename or "").replace("\\", "/")).name
    if not filename.lower().endswith(".tar.gz"):
        raise AppError(400, "Choose a .tar.gz backup.")
    service.ensure_not_current(filename)
    saved = service.spool_upload(file.file)
    try:
        detail = service.import_archive(saved)
        service.remember_import(filename)
        return {"detail": detail, "current": service.current_import()}
    finally:
        saved.unlink(missing_ok=True)
