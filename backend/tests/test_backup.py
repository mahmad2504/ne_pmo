import base64
import io
import json
import shutil
import tarfile
from datetime import datetime, timezone
from pathlib import Path

import pytest

from app.errors import AppError
from app.services.backup import (
    archive_kind,
    archive_name,
    destination_for,
    export_archive,
    import_archive,
    publish_archive,
    replace_report_images,
    upload_status,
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


def test_archive_name_includes_the_signed_in_username():
    when = datetime(2026, 12, 17, 10, 44, tzinfo=timezone.utc)
    assert archive_name(when, "bob") == "ne-pmo-data-bob-20261217-104400.tar.gz"
    assert archive_name(when, "Bob Admin") == "ne-pmo-data-Bob-Admin-20261217-104400.tar.gz"
    assert archive_name(when, "../bob") == "ne-pmo-data-bob-20261217-104400.tar.gz"
    assert archive_name(when, "") == "ne-pmo-data-20261217-104400.tar.gz"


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
    assert client.get("/api/backup/progress").status_code == 403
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


class _FakeSftp:
    def __init__(self):
        self.created: list[str] = []
        self.puts: list[str] = []
        self.existing: set[str] = set()

    def stat(self, path):
        if path not in self.existing:
            raise FileNotFoundError(path)

    def mkdir(self, path):
        self.created.append(path)
        self.existing.add(path)

    def put(self, local, remote, callback=None):
        self.puts.append(remote)
        if callback is not None:
            size = Path(local).stat().st_size
            callback(size // 2, size)
            callback(size, size)

    def close(self):
        pass


class _FakeClient:
    def __init__(self, sftp):
        self.sftp = sftp
        self.closed = False

    def open_sftp(self):
        return self.sftp

    def close(self):
        self.closed = True


def _scp_env(monkeypatch, *, host="10.182.0.10", password="q&secret#pass"):
    monkeypatch.setenv("BACKUP_SCP_HOST", host)
    monkeypatch.setenv("BACKUP_SCP_PORT", "22")
    monkeypatch.setenv("BACKUP_SCP_USER", "mumtaz")
    monkeypatch.setenv("BACKUP_SCP_PASSWORD", password)
    monkeypatch.delenv("BACKUP_SCP_KEY", raising=False)
    monkeypatch.delenv("BACKUP_SCP_KEY_DATA", raising=False)
    monkeypatch.setenv("BACKUP_SCP_DIR", "/home/mumtaz/backup")


def test_publish_skips_when_host_is_unset(tmp_path, monkeypatch):
    monkeypatch.delenv("BACKUP_SCP_HOST", raising=False)
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    called = []
    monkeypatch.setattr("app.services.backup._sftp_session", lambda settings: called.append(settings))
    assert publish_archive(archive) == (None, None)
    assert called == []


def test_publish_reports_upload_progress(tmp_path, monkeypatch):
    _scp_env(monkeypatch)
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    monkeypatch.setattr("app.services.backup._sftp_session", lambda _settings: _FakeClient(_FakeSftp()))
    publish_archive(archive)
    assert upload_status() == {"phase": "uploading", "transferred": 6, "total": 6}


def test_upload_progress_starts_idle(client):
    from app.services.backup import _set_progress

    _set_progress("idle")
    response = client.get("/api/backup/progress")
    assert response.status_code == 200
    assert response.json() == {"phase": "idle", "transferred": 0, "total": 0}


def test_publish_puts_archive_and_creates_missing_directory(tmp_path, monkeypatch):
    _scp_env(monkeypatch)
    archive = tmp_path / "ne-pmo-data-20261217-145300.tar.gz"
    archive.write_bytes(b"backup")
    sftp = _FakeSftp()
    client = _FakeClient(sftp)
    monkeypatch.setattr("app.services.backup._sftp_session", lambda settings: client)
    remote, warning = publish_archive(archive)
    assert warning is None
    assert remote == "/home/mumtaz/backup/ne-pmo-data-20261217-145300.tar.gz"
    assert sftp.puts == [remote]
    assert "/home/mumtaz/backup" in sftp.created
    assert client.closed


def test_publish_puts_archive_on_every_host(tmp_path, monkeypatch):
    _scp_env(monkeypatch, host="10.182.0.10, 10.182.0.5")
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    hosts = []

    def capture(settings):
        hosts.append(settings["host"])
        return _FakeClient(_FakeSftp())

    monkeypatch.setattr("app.services.backup._sftp_session", capture)
    remote, warning = publish_archive(archive)
    assert warning is None
    assert hosts == ["10.182.0.10", "10.182.0.5"]
    assert remote == (
        "10.182.0.10:/home/mumtaz/backup/ne-pmo-data.tar.gz, "
        "10.182.0.5:/home/mumtaz/backup/ne-pmo-data.tar.gz"
    )


def test_publish_keeps_the_hosts_that_accepted_the_file(tmp_path, monkeypatch):
    _scp_env(monkeypatch, host="10.182.0.10,10.182.0.5")
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")

    class AuthenticationException(Exception):
        pass

    def capture(settings):
        if settings["host"] == "10.182.0.5":
            raise AuthenticationException(settings["password"])
        return _FakeClient(_FakeSftp())

    monkeypatch.setattr("app.services.backup._sftp_session", capture)
    remote, warning = publish_archive(archive)
    assert remote == "10.182.0.10:/home/mumtaz/backup/ne-pmo-data.tar.gz"
    assert warning == "Could not upload the backup to 10.182.0.5. The login was rejected."
    assert "q&secret#pass" not in warning


def test_publish_sends_the_private_key_path(tmp_path, monkeypatch):
    _scp_env(monkeypatch)
    key = tmp_path / "id_ed25519"
    key.write_text("key", encoding="utf-8")
    monkeypatch.setenv("BACKUP_SCP_KEY", str(key))
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    seen = {}

    def capture(settings):
        seen.update(settings)
        return _FakeClient(_FakeSftp())

    monkeypatch.setattr("app.services.backup._sftp_session", capture)
    publish_archive(archive)
    assert seen["key"] == str(key)
    assert seen["password"] == "q&secret#pass"


def test_inline_key_and_key_file_load_without_a_passphrase(tmp_path):
    paramiko = pytest.importorskip("paramiko")

    from app.services.backup import _load_private_key, _load_private_key_text

    generated = paramiko.Ed25519Key.generate()
    buf = io.StringIO()
    generated.write_private_key(buf)
    text = buf.getvalue()
    path = tmp_path / "id_ed25519"
    path.write_text(text, encoding="utf-8")
    from_text = _load_private_key_text(text, "")
    from_file = _load_private_key(str(path), "")
    assert from_text.get_base64() == generated.get_base64()
    assert from_file.get_base64() == generated.get_base64()


def test_publish_uses_inline_key_without_a_file(tmp_path, monkeypatch):
    _scp_env(monkeypatch)
    monkeypatch.setenv("BACKUP_SCP_KEY", str(tmp_path / "missing-key"))
    material = "-----BEGIN OPENSSH PRIVATE KEY-----\ninline-key\n-----END OPENSSH PRIVATE KEY-----\n"
    monkeypatch.setenv("BACKUP_SCP_KEY_DATA", base64.b64encode(material.encode()).decode())
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    seen = {}

    def capture(settings):
        seen.update(settings)
        return _FakeClient(_FakeSftp())

    monkeypatch.setattr("app.services.backup._sftp_session", capture)
    publish_archive(archive)
    assert seen["key_data"] == material


def test_publish_rejects_inline_key_that_is_not_a_key(tmp_path, monkeypatch):
    _scp_env(monkeypatch)
    monkeypatch.delenv("BACKUP_SCP_KEY", raising=False)
    monkeypatch.setenv("BACKUP_SCP_KEY_DATA", base64.b64encode(b"not-a-key").decode())
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    with pytest.raises(AppError) as caught:
        publish_archive(archive)
    assert caught.value.detail == "Backup upload key could not be read."


def test_publish_reports_a_missing_key(tmp_path, monkeypatch):
    _scp_env(monkeypatch)
    monkeypatch.setenv("BACKUP_SCP_KEY", str(tmp_path / "missing-key"))
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    with pytest.raises(AppError) as caught:
        publish_archive(archive)
    assert caught.value.status_code == 500
    assert caught.value.detail == "Backup upload key was not found."


def test_publish_failure_hides_the_password(tmp_path, monkeypatch):
    password = "q&secret#pass"
    _scp_env(monkeypatch, password=password)

    def fail(settings):
        raise RuntimeError(f"login rejected for {settings['password']}")

    monkeypatch.setattr("app.services.backup._sftp_session", fail)
    archive = tmp_path / "ne-pmo-data.tar.gz"
    archive.write_bytes(b"backup")
    with pytest.raises(AppError) as caught:
        publish_archive(archive)
    assert caught.value.status_code == 502
    assert caught.value.detail == "Could not upload the backup to 10.182.0.10."
    assert password not in caught.value.detail
    assert caught.value.__cause__ is None


def test_export_releases_lock_when_upload_fails(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:secret@localhost:5432/pm")
    monkeypatch.setenv("POSTGRES_DB", "keycloak")
    monkeypatch.setattr("app.services.backup.images_root", lambda: tmp_path / "images")
    monkeypatch.setattr("app.services.backup.pdfs_root", lambda: tmp_path / "pdfs")

    def dump(_settings, _dbname, dest):
        dest.write_bytes(b"dump")

    def copy_tree(_src, dest):
        dest.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr("app.services.backup._dump", dump)
    monkeypatch.setattr("app.services.backup._copy_tree", copy_tree)
    _scp_env(monkeypatch)

    def fail(_settings):
        raise RuntimeError("connection refused")

    monkeypatch.setattr("app.services.backup._sftp_session", fail)
    with pytest.raises(AppError) as caught:
        export_archive()
    assert caught.value.status_code == 502
    with pytest.raises(AppError) as again:
        export_archive()
    assert again.value.status_code == 502
    assert upload_status() == {"phase": "idle", "transferred": 0, "total": 0}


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
