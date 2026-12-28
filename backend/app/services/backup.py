"""Export and import a restorable tar.gz of the workspace, images, and Keycloak."""

import base64
import http.client
import io
import json
import os
import re
import shutil
import socket
import stat
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.parse
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from sqlalchemy.engine.url import make_url

from app.database import database_url, dispose_engine, resume_connections, suspend_connections
from app.errors import AppError
from app.report_images import images_root
from app.report_pdfs import pdfs_root

FORMAT = "ne-pmo-backup"
VERSION = 1
_ROOT_FILES = {"manifest.json", "pm.dump", "keycloak.dump"}
_LOCK = threading.Lock()
_PROGRESS_LOCK = threading.Lock()
_PROGRESS = {"phase": "idle", "transferred": 0, "total": 0}
_DB_NAME = re.compile(r"\A[A-Za-z_][A-Za-z0-9_]*\Z")
_REMOTE_NAME = re.compile(r"\A[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.tar\.gz\Z", re.IGNORECASE)
_ARCHIVE_STAMP = re.compile(
    r"\Ane-pmo-data-(?:(?P<user>[A-Za-z0-9._-]{1,64})-)?(?P<stamp>\d{8}-\d{6})\.tar\.gz\Z",
    re.IGNORECASE,
)

SUCCESS = (
    "Backup imported. Restart Keycloak so the restored accounts take effect, "
    "then sign in again: docker compose restart keycloak"
)
COPY_SUCCESS = "Backup imported from the data folder. Sign in again."
KEYCLOAK_BUSY = (
    "The workspace was restored, but Keycloak was still connected. "
    "Run docker compose stop keycloak, import again, then docker compose start keycloak."
)


def postgres_settings() -> dict:
    url = database_url()
    if not url.startswith("postgresql"):
        raise AppError(400, "Backup needs Postgres.")
    parsed = make_url(url)
    app_db = parsed.database or ""
    keycloak_db = os.environ.get("POSTGRES_DB", "keycloak")
    for name in (app_db, keycloak_db):
        if _DB_NAME.fullmatch(name) is None:
            raise AppError(500, "Database name is not valid.")
    if app_db == keycloak_db:
        raise AppError(500, "The workspace and Keycloak must use different databases.")
    if not parsed.username:
        raise AppError(500, "Database login is missing.")
    return {
        "host": parsed.host or "localhost",
        "port": int(parsed.port or 5432),
        "user": parsed.username,
        "password": parsed.password or "",
        "app_db": app_db,
        "keycloak_db": keycloak_db,
    }


def archive_name(when: datetime | None = None, username: str = "") -> str:
    moment = when or datetime.now().astimezone()
    stamp = moment.strftime("%Y%m%d-%H%M%S")
    safe = _filename_username(username)
    if safe:
        return f"ne-pmo-data-{safe}-{stamp}.tar.gz"
    return f"ne-pmo-data-{stamp}.tar.gz"


def describe_backup(name: str) -> tuple[str | None, str | None]:
    """Read the creator and creation time stored in an export file name."""
    match = _ARCHIVE_STAMP.fullmatch(name)
    if match is None:
        return None, None
    user = match.group("user") or None
    try:
        moment = datetime.strptime(match.group("stamp"), "%Y%m%d-%H%M%S")
    except ValueError:
        return user, None
    return user, moment.isoformat(timespec="seconds")


ALREADY_IN_PLACE = "This backup is already in place."


def _import_marker() -> Path | None:
    host = os.environ.get("HOST_DATA_DIR", "").strip()
    if not host:
        return None
    return Path(host) / "last-import.json"


def _import_entry(name: str, imported_at: str) -> dict | None:
    if not isinstance(name, str) or not name.strip():
        return None
    if not isinstance(imported_at, str) or not imported_at.strip():
        return None
    created_by, created_at = describe_backup(name.strip())
    return {
        "name": name.strip(),
        "created_by": created_by,
        "created_at": created_at,
        "imported_at": imported_at.strip(),
    }


def _marker_entries(data: object) -> list[dict]:
    if not isinstance(data, dict):
        return []
    raw = data.get("files")
    if not isinstance(raw, list):
        raw = [data] if "name" in data else []
    entries = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        entry = _import_entry(item.get("name"), item.get("imported_at"))
        if entry is not None:
            entries.append(entry)
    return entries


def current_import() -> list[dict]:
    path = _import_marker()
    if path is None or not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        return []
    return _marker_entries(data)


def remember_import(name: str) -> dict:
    path = _import_marker()
    if path is None:
        raise AppError(500, "The data folder is not mounted.")
    imported_at = datetime.now().astimezone().isoformat(timespec="seconds")
    entry = _import_entry(name, imported_at)
    if entry is None:
        raise AppError(400, "Choose a .tar.gz backup.")
    existing = []
    if path.is_file():
        try:
            existing = _marker_entries(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, UnicodeError, json.JSONDecodeError):
            existing = []
    kept = [item for item in existing if item["created_by"] != entry["created_by"]]
    kept.append(entry)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps({"files": [{"name": item["name"], "imported_at": item["imported_at"]} for item in kept]}),
        encoding="utf-8",
    )
    return entry


def ensure_not_current(name: str) -> None:
    if any(item["name"] == name for item in current_import()):
        raise AppError(409, ALREADY_IN_PLACE)


def _filename_username(username: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", username.strip())
    cleaned = re.sub(r"-{2,}", "-", cleaned).strip(".-")
    return cleaned[:64]


def upload_status() -> dict:
    with _PROGRESS_LOCK:
        return dict(_PROGRESS)


def _set_progress(phase: str, transferred: int = 0, total: int = 0) -> None:
    with _PROGRESS_LOCK:
        _PROGRESS["phase"] = phase
        _PROGRESS["transferred"] = transferred
        _PROGRESS["total"] = total


def export_archive(username: str = "") -> tuple[Path, Callable[[], None], str | None, str | None]:
    settings = postgres_settings()
    if not _LOCK.acquire(blocking=False):
        raise AppError(409, "A backup is already running.")
    _set_progress("preparing")
    work = Path(tempfile.mkdtemp(prefix="ne-pmo-export-"))
    try:
        when = datetime.now().astimezone()
        _write_manifest(work / "manifest.json", when)
        _dump(settings, settings["app_db"], work / "pm.dump")
        _dump(settings, settings["keycloak_db"], work / "keycloak.dump")
        _copy_tree(images_root(), work / "report-images")
        _copy_tree(pdfs_root(), work / "report-pdfs")
        archive = work / archive_name(when, username)
        with tarfile.open(archive, "w:gz") as tar:
            for name in ("manifest.json", "pm.dump", "keycloak.dump", "report-images", "report-pdfs"):
                tar.add(work / name, arcname=name, recursive=True)
        try:
            remote, warning = publish_archive(archive)
        except AppError as exc:
            remote, warning = None, exc.detail
        if _import_marker() is not None:
            remember_import(archive.name)
    except Exception:
        _set_progress("idle")
        shutil.rmtree(work, ignore_errors=True)
        _LOCK.release()
        raise

    def finish() -> None:
        _set_progress("idle")
        shutil.rmtree(work, ignore_errors=True)
        _LOCK.release()

    return archive, finish, remote, warning


def publish_archive(archive: Path) -> tuple[str | None, str | None]:
    """Upload the archive over SFTP. Skip when BACKUP_SCP_HOST is unset.

    BACKUP_SCP_HOST may list more than one address, separated by commas.
    """
    hosts = _scp_hosts()
    if not hosts:
        return None, None
    user = os.environ.get("BACKUP_SCP_USER", "").strip()
    password = os.environ.get("BACKUP_SCP_PASSWORD", "")
    key = os.environ.get("BACKUP_SCP_KEY", "").strip()
    key_data = _scp_key_data()
    if not user or (password == "" and not key and not key_data):
        raise AppError(500, "Backup upload is missing a login.")
    if key and not key_data and not Path(key).is_file():
        raise AppError(500, "Backup upload key was not found.")
    port = _scp_port()
    remote_dir = _remote_directory()
    remote_path = str(PurePosixPath(remote_dir) / archive.name)
    uploaded: list[str] = []
    failures: list[str] = []
    for host in hosts:
        try:
            client = _sftp_session(
                {
                    "host": host,
                    "port": port,
                    "user": user,
                    "password": password,
                    "key": key,
                    "key_data": key_data,
                }
            )
            try:
                sftp = client.open_sftp()
                try:
                    _ensure_remote_dir(sftp, remote_dir)
                    size = archive.stat().st_size
                    _set_progress("uploading", 0, size)

                    def _on_transfer(transferred: int, total: int, _size: int = size) -> None:
                        _set_progress("uploading", transferred, total or _size)

                    sftp.put(str(archive), remote_path, callback=_on_transfer)
                    _set_progress("uploading", size, size)
                finally:
                    sftp.close()
            finally:
                client.close()
        except AppError:
            raise
        except Exception as exc:
            failures.append(_upload_failure(host, exc))
            continue
        uploaded.append(f"{host}:{remote_path}" if len(hosts) > 1 else remote_path)
    if not uploaded and failures:
        raise AppError(502, " ".join(failures))
    warning = " ".join(failures) if failures else None
    return (", ".join(uploaded) if uploaded else None), warning


def _upload_failure(host: str, exc: Exception) -> str:
    detail = f"Could not upload the backup to {host}."
    if type(exc).__name__ in {"AuthenticationException", "BadAuthenticationType"}:
        detail += " The login was rejected."
    return detail


def _host_failure(host: str, exc: Exception, verb: str) -> str:
    if verb == "list":
        detail = f"Could not list backups on {host}."
    elif verb == "download":
        detail = f"Could not download the backup from {host}."
    else:
        detail = _upload_failure(host, exc)
        return detail
    if type(exc).__name__ in {"AuthenticationException", "BadAuthenticationType"}:
        detail += " The login was rejected."
    return detail


def _scp_credentials() -> dict:
    hosts = _scp_hosts()
    if not hosts:
        raise AppError(500, "No backup server is configured.")
    user = os.environ.get("BACKUP_SCP_USER", "").strip()
    password = os.environ.get("BACKUP_SCP_PASSWORD", "")
    key = os.environ.get("BACKUP_SCP_KEY", "").strip()
    key_data = _scp_key_data()
    if not user or (password == "" and not key and not key_data):
        raise AppError(500, "Backup upload is missing a login.")
    if key and not key_data and not Path(key).is_file():
        raise AppError(500, "Backup upload key was not found.")
    return {
        "hosts": hosts,
        "port": _scp_port(),
        "user": user,
        "password": password,
        "key": key,
        "key_data": key_data,
    }


def _with_sftp(action: Callable, verb: str):
    """Run action(sftp) on the first backup host that accepts the login."""
    login = _scp_credentials()
    failures: list[str] = []
    for host in login["hosts"]:
        try:
            client = _sftp_session(
                {
                    "host": host,
                    "port": login["port"],
                    "user": login["user"],
                    "password": login["password"],
                    "key": login["key"],
                    "key_data": login["key_data"],
                }
            )
            try:
                sftp = client.open_sftp()
                try:
                    return action(sftp)
                finally:
                    sftp.close()
            finally:
                client.close()
        except AppError:
            raise
        except Exception as exc:
            failures.append(_host_failure(host, exc, verb))
            continue
    raise AppError(502, " ".join(failures))


def _remote_backup_name(name: str) -> str:
    cleaned = name.strip()
    if (
        not cleaned
        or "/" in cleaned
        or "\\" in cleaned
        or ".." in cleaned
        or _REMOTE_NAME.fullmatch(cleaned) is None
    ):
        raise AppError(400, "Choose a .tar.gz backup.")
    return cleaned


def _missing_remote(exc: OSError) -> bool:
    return isinstance(exc, FileNotFoundError) or getattr(exc, "errno", None) == 2


def list_remote_backups() -> list[dict]:
    return _with_sftp(_read_remote_backups, "list")


def _read_remote_backups(sftp) -> list[dict]:
    remote_dir = _remote_directory()
    try:
        entries = sftp.listdir_attr(remote_dir)
    except OSError as exc:
        if _missing_remote(exc):
            return []
        raise
    rows = []
    for entry in entries:
        name = str(getattr(entry, "filename", "") or "")
        mode = int(getattr(entry, "st_mode", 0) or 0)
        if not name or name in {".", ".."}:
            continue
        if mode and not stat.S_ISREG(mode):
            continue
        if _REMOTE_NAME.fullmatch(name) is None or ".." in name:
            continue
        mtime = int(getattr(entry, "st_mtime", 0) or 0)
        created_by, created_at = describe_backup(name)
        rows.append(
            {
                "name": name,
                "size": int(getattr(entry, "st_size", 0) or 0),
                "modified": datetime.fromtimestamp(mtime, timezone.utc).isoformat(timespec="seconds"),
                "created_by": created_by,
                "created_at": created_at,
                "_mtime": mtime,
            }
        )
    rows.sort(key=lambda row: (row["created_at"] or "", row["_mtime"], row["name"]), reverse=True)
    kept = _one_backup_per_person(rows)
    for row in kept:
        row.pop("_mtime", None)
    return kept


def _one_backup_per_person(rows: list[dict]) -> list[dict]:
    """One remote file per creator. An in-place remote file wins; others keep their newest."""
    current = current_import()
    remote_names = {row["name"] for row in rows}
    in_place_names = {item["name"] for item in current if item["name"] in remote_names}
    in_place_users = {item["created_by"] for item in current if item["name"] in remote_names}
    chosen: dict = {}
    in_place_rows: dict = {}
    for row in rows:
        if row["name"] in in_place_names:
            in_place_rows[row["created_by"]] = row
            continue
        if row["created_by"] in in_place_users:
            continue
        if row["created_by"] not in chosen:
            chosen[row["created_by"]] = row
    chosen.update(in_place_rows)
    kept = list(chosen.values())
    kept.sort(key=lambda row: (row["created_at"] or "", row["_mtime"], row["name"]), reverse=True)
    return kept


def import_remote(name: str) -> str:
    filename = _remote_backup_name(name)
    ensure_not_current(filename)
    if not _LOCK.acquire(blocking=False):
        raise AppError(409, "A backup is already running.")
    saved: Path | None = None
    try:
        saved = _download_remote(filename)
        _set_progress("importing")
        detail = _import_held(saved)
        remember_import(filename)
        return detail
    finally:
        if saved is not None:
            saved.unlink(missing_ok=True)
        _set_progress("idle")
        _LOCK.release()


def _download_remote(name: str) -> Path:
    remote_path = str(PurePosixPath(_remote_directory()) / name)
    handle = tempfile.NamedTemporaryFile(prefix="ne-pmo-remote-", suffix=".tar.gz", delete=False)
    path = Path(handle.name)
    handle.close()

    def fetch(sftp) -> None:
        try:
            info = sftp.stat(remote_path)
        except OSError as exc:
            if _missing_remote(exc):
                raise AppError(404, "That backup was not found.") from exc
            raise
        mode = int(getattr(info, "st_mode", 0) or 0)
        if mode and not stat.S_ISREG(mode):
            raise AppError(404, "That backup was not found.")
        size = int(getattr(info, "st_size", 0) or 0)
        _set_progress("downloading", 0, size)

        def _on_transfer(transferred: int, total: int, _size: int = size) -> None:
            _set_progress("downloading", transferred, total or _size)

        sftp.get(remote_path, str(path), callback=_on_transfer)
        _set_progress("downloading", size or path.stat().st_size, size or path.stat().st_size)

    try:
        _with_sftp(fetch, "download")
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return path


def _scp_hosts() -> list[str]:
    return [part.strip() for part in os.environ.get("BACKUP_SCP_HOST", "").split(",") if part.strip()]


def _scp_port() -> int:
    raw = os.environ.get("BACKUP_SCP_PORT", "22").strip() or "22"
    try:
        port = int(raw)
    except ValueError:
        raise AppError(500, "Backup upload port is not valid.") from None
    if port < 1 or port > 65535:
        raise AppError(500, "Backup upload port is not valid.")
    return port


def _remote_directory() -> str:
    raw = os.environ.get("BACKUP_SCP_DIR", "").strip() or "/home/mumtaz/backup"
    path = PurePosixPath(raw)
    if not path.is_absolute() or any(part == ".." for part in path.parts):
        raise AppError(500, "Backup upload folder is not valid.")
    text = path.as_posix()
    if text != "/":
        text = text.rstrip("/")
    return text


def _scp_key_data() -> str:
    """Return the private key from BACKUP_SCP_KEY_DATA, or an empty string."""
    raw = os.environ.get("BACKUP_SCP_KEY_DATA", "").strip().strip('"')
    if not raw:
        return ""
    if raw.startswith("-----BEGIN "):
        text = raw.replace("\\n", "\n")
    else:
        try:
            decoded = base64.b64decode(raw, validate=True)
            text = decoded.decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            raise AppError(500, "Backup upload key could not be read.") from None
    if "PRIVATE KEY" not in text:
        raise AppError(500, "Backup upload key could not be read.")
    return text


def _load_private_key(path: str, password: str):
    def load(loader, passphrase):
        return loader.from_private_key_file(path, password=passphrase)

    return _read_private_key(password, load)


def _load_private_key_text(text: str, password: str):
    return _read_private_key(
        password,
        lambda loader, passphrase: loader.from_private_key(io.StringIO(text), password=passphrase),
    )


def _read_private_key(password: str, load):
    import paramiko
    from paramiko.ssh_exception import PasswordRequiredException, SSHException

    for loader in (paramiko.Ed25519Key, paramiko.RSAKey, paramiko.ECDSAKey):
        try:
            return load(loader, None)
        except PasswordRequiredException:
            if password == "":
                raise AppError(500, "Backup upload key needs a passphrase.") from None
            try:
                return load(loader, password)
            except SSHException:
                raise AppError(500, "Backup upload key could not be read.") from None
        except SSHException:
            continue
    raise AppError(500, "Backup upload key could not be read.")


def _sftp_session(settings: dict):
    import paramiko
    from paramiko.ssh_exception import AuthenticationException, BadAuthenticationType, SSHException

    if settings.get("key_data"):
        key = _load_private_key_text(settings["key_data"], settings["password"])
    elif settings.get("key"):
        key = _load_private_key(settings["key"], settings["password"])
    else:
        key = None
    methods: list[str] = []
    if key is not None:
        methods.append("key")
    if settings["password"]:
        methods.extend(["password", "keyboard-interactive"])
    if not methods:
        raise AppError(500, "Backup upload is missing a login.")
    saved: Exception | None = None
    for method in methods:
        transport = paramiko.Transport((settings["host"], settings["port"]))
        try:
            transport.banner_timeout = 30
            transport.start_client(timeout=30)
            _authenticate(transport, settings["user"], settings["password"], key, method)
            if not transport.is_authenticated():
                raise AuthenticationException("authentication failed")
            client = paramiko.SSHClient()
            client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
            client._transport = transport
            return client
        except (AuthenticationException, BadAuthenticationType, SSHException) as exc:
            saved = exc
            transport.close()
    if saved is not None:
        raise saved
    raise AppError(500, "Backup upload is missing a login.")


def _authenticate(transport, user: str, password: str, key, method: str) -> None:
    if method == "key":
        transport.auth_publickey(user, key)
        return
    if method == "password":
        transport.auth_password(user, password)
        return

    def respond(_title, _instructions, prompts):
        return [password for _prompt in prompts]

    transport.auth_interactive(user, respond)


def _ensure_remote_dir(sftp, remote_dir: str) -> None:
    current = PurePosixPath("/")
    for part in PurePosixPath(remote_dir).parts:
        if part == "/":
            continue
        current = current / part
        location = current.as_posix()
        try:
            sftp.stat(location)
        except OSError:
            sftp.mkdir(location)


def spool_upload(source) -> Path:
    handle = tempfile.NamedTemporaryFile(prefix="ne-pmo-upload-", suffix=".tar.gz", delete=False)
    path = Path(handle.name)
    try:
        while True:
            chunk = source.read(1024 * 1024)
            if not chunk:
                break
            handle.write(chunk)
    except Exception:
        handle.close()
        path.unlink(missing_ok=True)
        raise
    handle.close()
    return path


def import_archive(upload: Path) -> str:
    if not _LOCK.acquire(blocking=False):
        raise AppError(409, "A backup is already running.")
    try:
        return _import_held(upload)
    finally:
        _LOCK.release()


def _import_held(upload: Path) -> str:
    settings = postgres_settings()
    kind = archive_kind(upload)
    extracted: Path | None = None
    try:
        if kind == "copy":
            return _import_data_copy(upload, settings)
        extracted = validate_archive(upload)
        suspend_connections()
        try:
            _restore_database(
                settings,
                settings["app_db"],
                extracted / "pm.dump",
                AppError(500, "Could not restore the workspace. Try the import again."),
            )
            replace_report_images(extracted)
            replace_report_pdfs(extracted)
            _restore_database(
                settings,
                settings["keycloak_db"],
                extracted / "keycloak.dump",
                AppError(409, KEYCLOAK_BUSY),
            )
        finally:
            resume_connections()
    finally:
        if extracted is not None:
            shutil.rmtree(extracted, ignore_errors=True)
    return SUCCESS


def archive_kind(archive: Path) -> str:
    try:
        with tarfile.open(archive, "r:gz") as tar:
            members = tar.getmembers()
    except tarfile.TarError as exc:
        raise AppError(400, "Backup archive is not valid.") from exc
    if not members:
        raise AppError(400, "Backup archive is not valid.")
    names = [member.name for member in members]
    if "manifest.json" in names and all(member_allowed(name) for name in names):
        return "dump"
    if _is_data_copy(members):
        return "copy"
    raise AppError(400, "Backup archive is not valid.")


def _is_data_copy(members: list[tarfile.TarInfo]) -> bool:
    saw_version = False
    saw_images = False
    for member in members:
        if member.issym() or member.islnk() or member.isdev() or member.isfifo():
            return False
        parts = _parts(member.name)
        if not parts or any(part == ".." for part in parts):
            return False
        if parts == ["data"]:
            if not member.isdir():
                return False
            continue
        if len(parts) < 2 or parts[0] != "data" or parts[1] not in {"postgres", "report-images", "report-pdfs"}:
            return False
        if parts == ["data", "postgres", "PG_VERSION"] and member.isfile():
            saw_version = True
        if parts[1] == "report-images":
            saw_images = True
    return saw_version and saw_images


def _import_data_copy(upload: Path, settings: dict) -> str:
    host = os.environ.get("HOST_DATA_DIR", "")
    if not host:
        raise AppError(
            400,
            "This file is a copy of the data folder. Mount that folder before importing it.",
        )
    live = Path(host) / "postgres"
    if not live.is_dir():
        raise AppError(500, "The data folder is not mounted.")
    if not Path(os.environ.get("DOCKER_SOCK", "/var/run/docker.sock")).exists():
        raise AppError(
            400,
            "This file is a copy of the data folder. The running database has to be stopped before it can be replaced.",
        )
    extracted = _extract_copy(upload)
    previous: Path | None = None
    try:
        staged = extracted / "data" / "postgres"
        images = extracted / "data" / "report-images"
        pdfs = extracted / "data" / "report-pdfs"
        if not (staged / "PG_VERSION").is_file() or not images.is_dir():
            raise AppError(400, "Backup archive is not valid.")
        if pdfs.exists() and not pdfs.is_dir():
            raise AppError(400, "Backup archive is not valid.")
        shim = extracted / "shim"
        shim.mkdir()
        shutil.move(images, shim / "report-images")
        if pdfs.is_dir():
            shutil.move(pdfs, shim / "report-pdfs")
        suspend_connections()
        try:
            _service("keycloak", "stop")
            _service("postgres", "stop")
            try:
                previous = _swap_postgres(staged, live)
                try:
                    _service("postgres", "start")
                    _wait_for_postgres(settings)
                except Exception:
                    _service_quiet("postgres", "stop")
                    if previous is not None:
                        _restore_postgres(previous, live)
                        shutil.rmtree(previous, ignore_errors=True)
                        previous = None
                    _service_quiet("postgres", "start")
                    raise
                replace_report_images(shim)
                replace_report_pdfs(shim)
                _service("keycloak", "start")
            except Exception:
                _service_quiet("postgres", "start")
                _service_quiet("keycloak", "start")
                raise
        finally:
            resume_connections()
    finally:
        if previous is not None:
            shutil.rmtree(previous, ignore_errors=True)
        shutil.rmtree(extracted, ignore_errors=True)
    return COPY_SUCCESS


def validate_archive(archive: Path) -> Path:
    dest = Path(tempfile.mkdtemp(prefix="ne-pmo-backup-"))
    try:
        _extract(archive, dest)
        _read_manifest(dest)
        return dest
    except Exception:
        shutil.rmtree(dest, ignore_errors=True)
        raise


def _parts(name: str) -> list[str]:
    raw = name.replace("\\", "/")
    return [part for part in PurePosixPath(raw).parts if part not in {"", "."}]


def member_allowed(name: str) -> bool:
    raw = name.replace("\\", "/")
    if not raw or raw.startswith("/"):
        return False
    parts = _parts(name)
    if not parts or any(part == ".." for part in parts):
        return False
    top = parts[0]
    if top in _ROOT_FILES:
        return len(parts) == 1
    return top in {"report-images", "report-pdfs"}


def destination_for(dest: Path, relative: Path) -> Path:
    if relative.is_absolute() or ".." in relative.parts:
        raise AppError(400, "Backup archive is not valid.")
    root = dest.resolve()
    target = (root / relative).resolve()
    if not target.is_relative_to(root):
        raise AppError(400, "Backup archive is not valid.")
    return target


def replace_report_images(extracted: Path) -> None:
    """Stage the archive images first. The live folder changes only after that copy works."""
    incoming = extracted / "report-images"
    if not incoming.is_dir():
        raise AppError(400, "Backup archive is not valid.")
    root = images_root()
    staged = Path(tempfile.mkdtemp(prefix="ne-pmo-images-"))
    try:
        _copy_tree(incoming, staged)
    except Exception:
        shutil.rmtree(staged, ignore_errors=True)
        raise
    previous = Path(tempfile.mkdtemp(prefix="ne-pmo-images-prev-"))
    try:
        if any(root.iterdir()):
            _copy_tree(root, previous)
        _clear_children(root)
        try:
            _copy_tree(staged, root)
        except Exception:
            _clear_children(root)
            if any(previous.iterdir()):
                _copy_tree(previous, root)
            raise
    finally:
        shutil.rmtree(staged, ignore_errors=True)
        shutil.rmtree(previous, ignore_errors=True)


def replace_report_pdfs(extracted: Path) -> None:
    """Replace live PDFs when the archive has them. An older archive clears them."""
    incoming = extracted / "report-pdfs"
    root = pdfs_root()
    if incoming.exists() and not incoming.is_dir():
        raise AppError(400, "Backup archive is not valid.")
    if not incoming.is_dir():
        _clear_children(root)
        return
    staged = Path(tempfile.mkdtemp(prefix="ne-pmo-pdfs-"))
    try:
        _copy_tree(incoming, staged)
    except Exception:
        shutil.rmtree(staged, ignore_errors=True)
        raise
    previous = Path(tempfile.mkdtemp(prefix="ne-pmo-pdfs-prev-"))
    try:
        if any(root.iterdir()):
            _copy_tree(root, previous)
        _clear_children(root)
        try:
            _copy_tree(staged, root)
        except Exception:
            _clear_children(root)
            if any(previous.iterdir()):
                _copy_tree(previous, root)
            raise
    finally:
        shutil.rmtree(staged, ignore_errors=True)
        shutil.rmtree(previous, ignore_errors=True)


def _write_manifest(path: Path, when: datetime) -> None:
    payload = {
        "format": FORMAT,
        "version": VERSION,
        "created_at": when.isoformat(timespec="seconds"),
    }
    path.write_text(json.dumps(payload), encoding="utf-8")


def _read_manifest(dest: Path) -> dict:
    path = dest / "manifest.json"
    if not path.is_file():
        raise AppError(400, "Backup archive is missing a manifest.")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise AppError(400, "Backup archive is missing a manifest.") from exc
    if not isinstance(data, dict) or data.get("format") != FORMAT or data.get("version") != VERSION:
        raise AppError(400, "This file is not an NE PM backup.")
    for name in ("pm.dump", "keycloak.dump"):
        if not (dest / name).is_file():
            raise AppError(400, "Backup archive is not valid.")
    if not (dest / "report-images").is_dir():
        raise AppError(400, "Backup archive is not valid.")
    root = dest.resolve()
    for item in dest.rglob("*"):
        if not item.resolve().is_relative_to(root):
            raise AppError(400, "Backup archive is not valid.")
    return data


def _copy_member_allowed(member: tarfile.TarInfo) -> bool:
    if member.issym() or member.islnk() or member.isdev() or member.isfifo():
        return False
    parts = _parts(member.name)
    if not parts or any(part == ".." for part in parts):
        return False
    if parts == ["data"]:
        return member.isdir()
    return len(parts) >= 2 and parts[0] == "data" and parts[1] in {"postgres", "report-images", "report-pdfs"}


def _extract_copy(archive: Path) -> Path:
    dest = Path(tempfile.mkdtemp(prefix="ne-pmo-copy-"))
    try:
        with tarfile.open(archive, "r:gz") as tar:
            members = tar.getmembers()
            if not _is_data_copy(members):
                raise AppError(400, "Backup archive is not valid.")
            chosen = [member for member in members if _copy_member_allowed(member)]
            if hasattr(tarfile, "data_filter"):
                tar.extractall(dest, members=chosen, filter="data")
            else:
                tar.extractall(dest, members=chosen)
        return dest
    except tarfile.TarError as exc:
        shutil.rmtree(dest, ignore_errors=True)
        raise AppError(400, "Backup archive is not valid.") from exc
    except Exception:
        shutil.rmtree(dest, ignore_errors=True)
        raise


def _swap_postgres(staged: Path, live: Path) -> Path:
    previous = Path(tempfile.mkdtemp(prefix="ne-pmo-pg-prev-"))
    try:
        if any(live.iterdir()):
            _copy_tree(live, previous)
        _clear_children(live)
        try:
            _copy_tree(staged, live)
        except Exception:
            _clear_children(live)
            if any(previous.iterdir()):
                _copy_tree(previous, live)
            raise
        pid = live / "postmaster.pid"
        if pid.is_file():
            pid.unlink()
        return previous
    except Exception:
        shutil.rmtree(previous, ignore_errors=True)
        raise


def _restore_postgres(previous: Path, live: Path) -> None:
    _clear_children(live)
    if any(previous.iterdir()):
        _copy_tree(previous, live)


def _wait_for_postgres(settings: dict) -> None:
    for _attempt in range(60):
        completed = subprocess.run(
            ["pg_isready", "-h", settings["host"], "-p", str(settings["port"])],
            check=False,
            capture_output=True,
        )
        if completed.returncode == 0:
            return
        time.sleep(1)
    raise AppError(500, "The database did not start after import. The previous data was put back.")


class _UnixConnection(http.client.HTTPConnection):
    def __init__(self, socket_path: str, timeout: float):
        super().__init__("localhost", timeout=timeout)
        self._socket_path = socket_path

    def connect(self) -> None:
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self._socket_path)


def _docker(method: str, path: str, timeout: float = 40) -> tuple[int, bytes]:
    sock_path = os.environ.get("DOCKER_SOCK", "/var/run/docker.sock")
    conn = _UnixConnection(sock_path, timeout)
    try:
        conn.request(method, path)
        response = conn.getresponse()
        return response.status, response.read()
    finally:
        conn.close()


def _container_id(service: str) -> str:
    project = os.environ.get("BACKUP_PROJECT", "ne_pmo")
    filters = json.dumps(
        {
            "label": [
                f"com.docker.compose.project={project}",
                f"com.docker.compose.service={service}",
            ]
        }
    )
    status, body = _docker("GET", "/v1.41/containers/json?all=1&filters=" + urllib.parse.quote(filters))
    if status != 200:
        raise AppError(500, f"Could not find the {service} service.")
    try:
        rows = json.loads(body)
    except json.JSONDecodeError as exc:
        raise AppError(500, f"Could not find the {service} service.") from exc
    if not rows or not rows[0].get("Id"):
        raise AppError(500, f"Could not find the {service} service.")
    return str(rows[0]["Id"])


def _service(service: str, action: str) -> None:
    cid = _container_id(service)
    if action == "stop":
        status, _body = _docker("POST", f"/v1.41/containers/{cid}/stop?t=25", timeout=45)
    else:
        status, _body = _docker("POST", f"/v1.41/containers/{cid}/start", timeout=30)
    if status not in {200, 204, 304}:
        raise AppError(500, f"Could not {action} {service}.")


def _service_quiet(service: str, action: str) -> None:
    try:
        _service(service, action)
    except Exception:
        return


def _extract(archive: Path, dest: Path) -> None:
    try:
        with tarfile.open(archive, "r:gz") as tar:
            members = _safe_members(tar)
            if hasattr(tarfile, "data_filter"):
                tar.extractall(dest, members=members, filter="data")
            else:
                tar.extractall(dest, members=members)
    except tarfile.TarError as exc:
        raise AppError(400, "Backup archive is not valid.") from exc


def _safe_members(tar: tarfile.TarFile) -> list[tarfile.TarInfo]:
    members: list[tarfile.TarInfo] = []
    for member in tar.getmembers():
        if not member_allowed(member.name):
            raise AppError(400, "Backup archive is not valid.")
        if member.issym() or member.islnk() or member.isdev() or member.isfifo():
            raise AppError(400, "Backup archive is not valid.")
        top = _parts(member.name)[0]
        if top in _ROOT_FILES and not member.isfile():
            raise AppError(400, "Backup archive is not valid.")
        if member.size < 0:
            raise AppError(400, "Backup archive is not valid.")
        members.append(member)
    return members


def _copy_tree(src: Path, dest: Path) -> None:
    if not src.is_dir():
        raise AppError(400, "Backup archive is not valid.")
    dest.mkdir(parents=True, exist_ok=True)
    for path in src.rglob("*"):
        if path.is_symlink():
            raise AppError(400, "Backup archive is not valid.")
        relative = path.relative_to(src)
        target = destination_for(dest, relative)
        if path.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        elif path.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
        else:
            raise AppError(400, "Backup archive is not valid.")


def _clear_children(root: Path) -> None:
    for child in list(root.iterdir()):
        if child.is_symlink() or not child.is_dir():
            child.unlink()
        else:
            shutil.rmtree(child)


def _pg_env(password: str) -> dict[str, str]:
    env = os.environ.copy()
    if password:
        env["PGPASSWORD"] = password
    return env


def _run(args: list[str], env: dict[str, str]) -> None:
    try:
        completed = subprocess.run(args, check=False, capture_output=True, env=env)
    except FileNotFoundError as exc:
        raise AppError(500, "Postgres client tools are not installed.") from exc
    if completed.returncode != 0:
        raise AppError(500, _tool_message(completed.stderr))


def _tool_message(stderr: bytes) -> str:
    text = stderr.decode("utf-8", errors="replace").strip()
    if not text:
        return "Could not copy the database."
    for line in text.splitlines():
        if "ERROR:" in line and "password" not in line.lower():
            return line.strip()[:300]
    line = text.splitlines()[-1]
    if "password" in line.lower():
        return "Could not copy the database."
    return line[:300]


def _dump(settings: dict, dbname: str, dest: Path) -> None:
    _run(
        [
            "pg_dump",
            "-h",
            settings["host"],
            "-p",
            str(settings["port"]),
            "-U",
            settings["user"],
            "-d",
            dbname,
            "-Fc",
            "--no-owner",
            "--no-acl",
            "-f",
            str(dest),
        ],
        _pg_env(settings["password"]),
    )


def _restore_database(settings: dict, dbname: str, dump: Path, failure: AppError) -> None:
    try:
        dispose_engine()
        _recreate(settings, dbname)
        _restore_dump(settings, dbname, dump)
    except Exception as exc:
        raise failure from exc


def _restore_dump(settings: dict, dbname: str, dump: Path) -> None:
    _run(
        [
            "pg_restore",
            "-h",
            settings["host"],
            "-p",
            str(settings["port"]),
            "-U",
            settings["user"],
            "-d",
            dbname,
            "--no-owner",
            "--no-acl",
            "--exit-on-error",
            str(dump),
        ],
        _pg_env(settings["password"]),
    )


def _connect(settings: dict, dbname: str):
    import psycopg

    return psycopg.connect(
        host=settings["host"],
        port=settings["port"],
        user=settings["user"],
        password=settings["password"],
        dbname=dbname,
        autocommit=True,
        connect_timeout=10,
    )


def _recreate(settings: dict, dbname: str) -> None:
    import psycopg
    from psycopg import sql

    last: Exception | None = None
    for _attempt in range(20):
        conn = _connect(settings, "postgres")
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = %s AND pid <> pg_backend_pid()",
                    (dbname,),
                )
                cur.execute(sql.SQL("DROP DATABASE IF EXISTS {}").format(sql.Identifier(dbname)))
                cur.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(dbname)))
            return
        except psycopg.errors.ObjectInUse as exc:
            last = exc
            time.sleep(0.25)
        finally:
            conn.close()
    raise RuntimeError(f"Could not recreate {dbname}") from last
