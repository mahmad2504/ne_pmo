import io
import json
import shutil
import tarfile
from pathlib import Path

import pytest

from app.errors import AppError
from app.services.backup import (
    archive_kind,
    destination_for,
    import_archive,
    replace_report_images,
    replace_report_pdfs,
    spool_upload,
    validate_archive,
)


def _add_bytes(tar: tarfile.TarFile, name: str, data: bytes) -> None:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    tar.addfile(info, io.BytesIO(data))


def _add_dir(tar: tarfile.TarFile, name: str) -> None:
    info = tarfile.TarInfo(name.rstrip("/") + "/")
    info.type = tarfile.DIRTYPE
    tar.addfile(info)


def write_backup(path: Path, manifest: dict | None, *, traversal: str | None = None, pdfs: bool = False) -> None:
    with tarfile.open(path, "w:gz") as tar:
        if manifest is not None:
            _add_bytes(tar, "manifest.json", json.dumps(manifest).encode())
        _add_bytes(tar, "pm.dump", b"pm")
        _add_bytes(tar, "keycloak.dump", b"keycloak")
        _add_dir(tar, "report-images")
        _add_bytes(tar, "report-images/shot.png", b"png")
        if pdfs:
            _add_dir(tar, "report-pdfs")
            _add_dir(tar, "report-pdfs/1")
            _add_bytes(tar, "report-pdfs/1/2.pdf", b"%PDF-")
        if traversal:
            _add_bytes(tar, traversal, b"nope")


def write_data_copy(path: Path, *, extra: str | None = None, pdfs: bool = False) -> None:
    with tarfile.open(path, "w:gz") as tar:
        _add_dir(tar, "data")
        _add_dir(tar, "data/postgres")
        _add_bytes(tar, "data/postgres/PG_VERSION", b"17\n")
        _add_dir(tar, "data/report-images")
        _add_bytes(tar, "data/report-images/86/1.png", b"png")
        if pdfs:
            _add_dir(tar, "data/report-pdfs")
            _add_bytes(tar, "data/report-pdfs/86/1.pdf", b"%PDF-")
        if extra:
            _add_bytes(tar, extra, b"nope")


def test_archive_kind_recognizes_data_folder_copy(tmp_path):
    archive = tmp_path / "copy.tar.gz"
    write_data_copy(archive)
    assert archive_kind(archive) == "copy"


def test_archive_kind_recognizes_dump(tmp_path):
    archive = tmp_path / "dump.tar.gz"
    write_backup(archive, {"format": "ne-pmo-backup", "version": 1})
    assert archive_kind(archive) == "dump"


def test_data_copy_rejects_escape(tmp_path):
    archive = tmp_path / "copy.tar.gz"
    write_data_copy(archive, extra="data/postgres/../../secret")
    with pytest.raises(AppError) as caught:
        archive_kind(archive)
    assert caught.value.detail == "Backup archive is not valid."


def test_data_copy_needs_mounted_folder(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:secret@localhost:5432/pm")
    monkeypatch.setenv("POSTGRES_DB", "keycloak")
    monkeypatch.delenv("HOST_DATA_DIR", raising=False)
    archive = tmp_path / "copy.tar.gz"
    write_data_copy(archive)
    with pytest.raises(AppError) as caught:
        import_archive(archive)
    assert "data folder" in caught.value.detail


def test_spool_upload_copies_the_whole_stream():
    payload = b"a" * (1024 * 1024 + 32)
    saved = spool_upload(io.BytesIO(payload))
    try:
        assert saved.read_bytes() == payload
    finally:
        saved.unlink(missing_ok=True)


def test_reader_cannot_export_or_import(client):
    client.set_roles(["user"])
    assert client.get("/api/backup").status_code == 403
    response = client.post(
        "/api/backup",
        files={"file": ("ne-pmo-data.tar.gz", b"nope", "application/gzip")},
    )
    assert response.status_code == 403


def test_export_needs_postgres(client, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite://")
    response = client.get("/api/backup")
    assert response.status_code == 400
    assert response.json()["detail"] == "Backup needs Postgres."


def test_import_needs_postgres(client, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite://")
    response = client.post(
        "/api/backup",
        files={"file": ("ne-pmo-data.tar.gz", b"not-a-tar", "application/gzip")},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Backup needs Postgres."


def test_import_rejects_other_names(client):
    response = client.post(
        "/api/backup",
        files={"file": ("notes.txt", b"x", "text/plain")},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Choose a .tar.gz backup."


def test_archive_missing_manifest(tmp_path):
    archive = tmp_path / "backup.tar.gz"
    write_backup(archive, None)
    with pytest.raises(AppError) as caught:
        validate_archive(archive)
    assert caught.value.status_code == 400
    assert "manifest" in caught.value.detail


def test_archive_wrong_format(tmp_path):
    archive = tmp_path / "backup.tar.gz"
    write_backup(archive, {"format": "folder-copy", "version": 1})
    with pytest.raises(AppError) as caught:
        validate_archive(archive)
    assert caught.value.status_code == 400
    assert caught.value.detail == "This file is not an NE PM backup."


def test_archive_rejects_path_traversal(tmp_path):
    archive = tmp_path / "backup.tar.gz"
    write_backup(
        archive,
        {"format": "ne-pmo-backup", "version": 1},
        traversal="../secret",
    )
    with pytest.raises(AppError) as caught:
        validate_archive(archive)
    assert caught.value.status_code == 400
    assert caught.value.detail == "Backup archive is not valid."


def test_destination_rejects_escape(tmp_path):
    with pytest.raises(AppError) as caught:
        destination_for(tmp_path, Path("..") / "outside.txt")
    assert caught.value.status_code == 400


def test_replace_images_keeps_files_when_prepare_fails(tmp_path, monkeypatch):
    root = tmp_path / "images"
    root.mkdir()
    (root / "old.txt").write_text("old", encoding="utf-8")
    monkeypatch.setenv("REPORT_IMAGES_DIR", str(root))
    extracted = tmp_path / "extracted"
    extracted.mkdir()
    with pytest.raises(AppError):
        replace_report_images(extracted)
    assert (root / "old.txt").read_text(encoding="utf-8") == "old"


def test_archive_without_pdfs_still_valid(tmp_path):
    archive = tmp_path / "backup.tar.gz"
    write_backup(archive, {"format": "ne-pmo-backup", "version": 1})
    extracted = validate_archive(archive)
    try:
        assert (extracted / "report-images").is_dir()
        assert not (extracted / "report-pdfs").exists()
    finally:
        shutil.rmtree(extracted, ignore_errors=True)


def test_archive_with_pdfs_is_valid(tmp_path):
    archive = tmp_path / "backup.tar.gz"
    write_backup(archive, {"format": "ne-pmo-backup", "version": 1}, pdfs=True)
    assert archive_kind(archive) == "dump"
    extracted = validate_archive(archive)
    try:
        assert (extracted / "report-pdfs" / "1" / "2.pdf").read_bytes() == b"%PDF-"
    finally:
        shutil.rmtree(extracted, ignore_errors=True)


def test_data_copy_allows_report_pdfs(tmp_path):
    archive = tmp_path / "copy.tar.gz"
    write_data_copy(archive, pdfs=True)
    assert archive_kind(archive) == "copy"


def test_replace_pdfs_clears_when_backup_has_none(tmp_path, monkeypatch):
    root = tmp_path / "pdfs"
    root.mkdir()
    (root / "old.pdf").write_bytes(b"%PDF-old")
    monkeypatch.setenv("REPORT_PDFS_DIR", str(root))
    extracted = tmp_path / "extracted"
    extracted.mkdir()
    replace_report_pdfs(extracted)
    assert root.is_dir()
    assert list(root.iterdir()) == []


def test_replace_pdfs_keeps_files_when_prepare_fails(tmp_path, monkeypatch):
    root = tmp_path / "pdfs"
    root.mkdir()
    (root / "old.pdf").write_bytes(b"old")
    monkeypatch.setenv("REPORT_PDFS_DIR", str(root))
    extracted = tmp_path / "extracted"
    extracted.mkdir()
    (extracted / "report-pdfs").write_text("nope", encoding="utf-8")
    with pytest.raises(AppError):
        replace_report_pdfs(extracted)
    assert (root / "old.pdf").read_bytes() == b"old"


def test_replace_pdfs_swaps_after_prepare(tmp_path, monkeypatch):
    root = tmp_path / "pdfs"
    root.mkdir()
    (root / "old.pdf").write_bytes(b"old")
    monkeypatch.setenv("REPORT_PDFS_DIR", str(root))
    extracted = tmp_path / "extracted"
    incoming = extracted / "report-pdfs" / "4"
    incoming.mkdir(parents=True)
    (incoming / "9.pdf").write_bytes(b"%PDF-")
    replace_report_pdfs(extracted)
    assert (root / "4" / "9.pdf").read_bytes() == b"%PDF-"
    assert not (root / "old.pdf").exists()


def test_replace_images_swaps_after_prepare(tmp_path, monkeypatch):
    root = tmp_path / "images"
    root.mkdir()
    (root / "old.txt").write_text("old", encoding="utf-8")
    monkeypatch.setenv("REPORT_IMAGES_DIR", str(root))
    extracted = tmp_path / "extracted"
    incoming = extracted / "report-images"
    nested = incoming / "4"
    nested.mkdir(parents=True)
    (nested / "9.png").write_bytes(b"png")
    replace_report_images(extracted)
    assert (root / "4" / "9.png").read_bytes() == b"png"
    assert not (root / "old.txt").exists()
    assert not (tmp_path / "9.png").exists()
