"""Store status-report PDFs on disk, one folder per project."""

import os
import re
from pathlib import Path

from sqlalchemy import event

from app.errors import AppError
from app.models import ProjectStatusReportPdf

MAX_PDF_BYTES = 12 * 1024 * 1024
MAX_PDFS_PER_REPORT = 3

_KEY = re.compile(r"\A(\d+)/(\d+)\.pdf\Z")


def pdfs_root() -> Path:
    raw = os.environ.get("REPORT_PDFS_DIR", "./data/report-pdfs")
    path = Path(raw).expanduser().resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def sniff_pdf(data: bytes) -> str:
    if len(data) > MAX_PDF_BYTES:
        raise AppError(422, "PDF must be 12 MB or smaller")
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    raise AppError(422, "File must be a PDF")


def clean_filename(name: str | None) -> str:
    base = Path(name or "document.pdf").name
    cleaned = "".join(ch for ch in base if ch.isprintable() and ch not in '\\/:*?"<>|').strip().rstrip(".")
    if not cleaned or cleaned in {".", ".."}:
        cleaned = "document.pdf"
    return cleaned[:255]


def path_for_key(storage_key: str | None) -> Path | None:
    if not storage_key or _KEY.fullmatch(storage_key) is None:
        return None
    root = pdfs_root()
    path = (root / storage_key).resolve()
    if not path.is_relative_to(root) or path.parent.parent != root:
        return None
    return path


def read_upload(upload) -> bytes:
    data = upload.file.read(MAX_PDF_BYTES + 1)
    if len(data) > MAX_PDF_BYTES:
        raise AppError(422, "PDF must be 12 MB or smaller")
    return data


def store_pdf(project_id: int, pdf_id: int, data: bytes) -> str:
    key = f"{int(project_id)}/{int(pdf_id)}.pdf"
    path = path_for_key(key)
    if path is None:
        raise AppError(500, "Could not store the PDF")
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        path.write_bytes(data)
    except OSError as exc:
        path.unlink(missing_ok=True)
        raise AppError(500, "Could not store the PDF") from exc
    return key


def remove_stored_pdf(storage_key: str | None) -> None:
    path = path_for_key(storage_key)
    if path is None:
        return
    path.unlink(missing_ok=True)
    project_dir = path.parent
    try:
        project_dir.rmdir()
    except OSError:
        return


@event.listens_for(ProjectStatusReportPdf, "before_delete")
def _unlink_report_pdf(_mapper, _connection, target) -> None:
    remove_stored_pdf(target.storage_key)
