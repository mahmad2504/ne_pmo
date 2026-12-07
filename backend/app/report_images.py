"""Store status-report images on disk, one folder per project."""

import os
import re
from pathlib import Path

from sqlalchemy import event

from app.errors import AppError
from app.models import ProjectStatusReportImage

MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_IMAGES_PER_REPORT = 8

_EXT = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
_KEY = re.compile(r"\A(\d+)/(\d+)\.(png|jpg|webp|gif)\Z")


def images_root() -> Path:
    raw = os.environ.get("REPORT_IMAGES_DIR", "./data/report-images")
    path = Path(raw).expanduser().resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def sniff_image(data: bytes) -> str:
    if len(data) > MAX_IMAGE_BYTES:
        raise AppError(422, "Image must be 4 MB or smaller")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    raise AppError(422, "Image must be a PNG, JPEG, WebP, or GIF")


def clean_filename(name: str | None) -> str:
    base = Path(name or "image").name
    cleaned = "".join(ch for ch in base if ch.isprintable() and ch not in '\\/:*?"<>|').strip().rstrip(".")
    if not cleaned or cleaned in {".", ".."}:
        cleaned = "image"
    return cleaned[:255]


def path_for_key(storage_key: str | None) -> Path | None:
    if not storage_key or _KEY.fullmatch(storage_key) is None:
        return None
    root = images_root()
    path = (root / storage_key).resolve()
    if not path.is_relative_to(root) or path.parent.parent != root:
        return None
    return path


def read_upload(upload) -> bytes:
    data = upload.file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise AppError(422, "Image must be 4 MB or smaller")
    return data


def store_image(project_id: int, image_id: int, content_type: str, data: bytes) -> str:
    ext = _EXT.get(content_type)
    if ext is None:
        raise AppError(422, "Image must be a PNG, JPEG, WebP, or GIF")
    key = f"{int(project_id)}/{int(image_id)}{ext}"
    path = path_for_key(key)
    if path is None:
        raise AppError(500, "Could not store the image")
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        path.write_bytes(data)
    except OSError as exc:
        path.unlink(missing_ok=True)
        raise AppError(500, "Could not store the image") from exc
    return key


def remove_stored_image(storage_key: str | None) -> None:
    path = path_for_key(storage_key)
    if path is None:
        return
    path.unlink(missing_ok=True)
    project_dir = path.parent
    try:
        project_dir.rmdir()
    except OSError:
        return


@event.listens_for(ProjectStatusReportImage, "before_delete")
def _unlink_report_image(_mapper, _connection, target) -> None:
    remove_stored_image(target.storage_key)
