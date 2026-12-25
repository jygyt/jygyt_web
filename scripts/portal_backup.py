"""Offline application backups for this repository's Docker Compose deployment."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
UPLOADS = DATA / "uploads"
BACKUPS = ROOT / "backups"
DUMP = "postgres.dump"


def compose(*args, **kwargs):
    return subprocess.run(["docker", "compose", *args], cwd=ROOT, check=True, **kwargs)


def database(command, **kwargs):
    compose("exec", "-T", "db", "sh", "-ec",
            'exec ' + command + ' -U "$POSTGRES_USER" -d "$POSTGRES_DB"', **kwargs)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def pack(path, dump, uploads):
    files = {DUMP: dump}
    for item in uploads.rglob("*"):
        if item.is_symlink() or not item.resolve().is_relative_to(uploads.resolve()):
            raise ValueError(f"Unsupported link: {item}")
        if item.is_file():
            files["uploads/" + item.relative_to(uploads).as_posix()] = item
    manifest = {"version": 1, "files": {}}
    with zipfile.ZipFile(path, "x", allowZip64=True) as archive:
        for name, source in files.items():
            archive.write(source, name)
            manifest["files"][name] = digest(source)
        archive.writestr("manifest.json", json.dumps(manifest))


def unpack(path, stage):
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        files = manifest["files"]
        names = archive.namelist()
        if (manifest["version"] != 1 or DUMP not in files or len(names) != len(files) + 1
                or set(names) != set(files) | {"manifest.json"}):
            raise ValueError("Invalid backup manifest")
        (stage / "uploads").mkdir()
        os.chmod(stage / "uploads", 0o755)
        for name, expected in files.items():
            parts = name.split("/")
            if name != DUMP and (parts[0] != "uploads" or len(parts) < 2
                    or any(p in ("", ".", "..") or "\\" in p or ":" in p for p in parts)):
                raise ValueError(f"Invalid upload path: {name}")
            target = stage.joinpath(*parts)
            if not target.resolve().is_relative_to(stage.resolve()):
                raise ValueError("Invalid archive path")
            target.parent.mkdir(parents=True, exist_ok=True)
            if name != DUMP:
                cur = target.parent
                while cur != stage and cur.is_relative_to(stage):
                    os.chmod(cur, 0o755)
                    cur = cur.parent
            with archive.open(name) as src, target.open("xb") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
            os.chmod(target, 0o600 if name == DUMP else 0o644)
            if digest(target) != expected:
                raise ValueError(f"Checksum mismatch: {name}")
        with (stage / DUMP).open("rb") as src:
            if src.read(5) != b"PGDMP":
                raise ValueError("Invalid PostgreSQL dump")


def backup(stage):
    dump = stage / "current.dump"
    with dump.open("xb") as stream:
        database("pg_dump -Fc --no-owner --no-privileges", stdout=stream)
    BACKUPS.mkdir(exist_ok=True, mode=0o700)
    os.chmod(BACKUPS, 0o700)
    target = BACKUPS / datetime.now(timezone.utc).strftime("portal-%Y%m%dT%H%M%S%fZ.zip")
    partial = target.with_suffix(".partial")
    try:
        pack(partial, dump, UPLOADS)
        os.chmod(partial, 0o600)
        partial.rename(target)
    finally:
        partial.unlink(missing_ok=True)
    print(f"Backup: {target}", flush=True)


def restore(stage):
    # Keep the original files until PostgreSQL has committed the whole restore.
    previous = DATA / ("previous-" + stage.name)
    UPLOADS.rename(previous)
    try:
        (stage / "uploads").rename(UPLOADS)
        with (stage / DUMP).open("rb") as stream:
            database("pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction",
                     stdin=stream)
    except BaseException:
        if UPLOADS.exists():
            UPLOADS.rename(stage / "uploads")
        previous.rename(UPLOADS)
        raise
    print(f"Previous uploads retained at {previous}")


@contextmanager
def maintenance():
    lock = DATA / ".backup-lock"
    try:
        lock.mkdir()
    except FileExistsError as exc:
        raise RuntimeError(
            f"Backup lock already exists at {lock}. "
            "Wait for the active backup/restore to finish, or remove this directory manually if an earlier run crashed."
        ) from exc
    try:
        running = compose("ps", "--services", "--status", "running",
                          capture_output=True, text=True).stdout.splitlines()
        if not {"web", "api", "db"}.issubset(running):
            raise RuntimeError("Start the Compose deployment first")
        try:
            compose("stop", "web", "api")
            yield
        finally:
            compose("up", "-d", "--no-deps", "--wait", "api", "web")
    finally:
        lock.rmdir()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["backup", "verify", "restore"])
    parser.add_argument("archive", type=Path, nargs="?")
    parser.add_argument("--confirm", action="store_true", help="Replace database and uploads")
    args = parser.parse_args()
    if bool(args.archive) != (args.action != "backup"):
        parser.error("verify and restore require a ZIP path, backup takes no path")
    if args.action == "restore" and not args.confirm:
        parser.error("Restore replaces application data. Use --confirm with a trusted backup.")
    DATA.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=DATA, prefix="portal-") as temp:
        stage = Path(temp)
        if args.archive:
            unpack(args.archive, stage)
            print("Archive checksums verified")
        if args.action == "verify":
            return
        if not UPLOADS.is_dir() or UPLOADS.is_symlink():
            raise RuntimeError("Expected local data/uploads directory")
        with maintenance():
            backup(stage)
            if args.action == "restore":
                restore(stage)



if __name__ == "__main__":
    main()
