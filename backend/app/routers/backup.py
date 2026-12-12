from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from app.auth import require_admin
from app.errors import AppError
from app.services import backup as service

router = APIRouter(prefix="/api/backup", tags=["backup"])


@router.get("", dependencies=[Depends(require_admin)])
def export_backup():
    archive, finish = service.export_archive()
    return FileResponse(
        archive,
        media_type="application/gzip",
        filename=archive.name,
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
