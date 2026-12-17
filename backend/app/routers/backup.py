from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from app.auth import require_admin
from app.errors import AppError
from app.services import backup as service

router = APIRouter(prefix="/api/backup", tags=["backup"])


@router.get("/progress", dependencies=[Depends(require_admin)])
def backup_progress():
    return service.upload_status()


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
    filename = file.filename or ""
    if not filename.lower().endswith(".tar.gz"):
        raise AppError(400, "Choose a .tar.gz backup.")
    saved = service.spool_upload(file.file)
    try:
        return {"detail": service.import_archive(saved)}
    finally:
        saved.unlink(missing_ok=True)
