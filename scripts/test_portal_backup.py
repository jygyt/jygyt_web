import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import portal_backup as tool


class BackupTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.stage = self.root / "stage"
        self.stage.mkdir()
        self.uploads = self.root / "uploads"
        self.file = self.uploads / "releases" / "安装包.zip"
        self.file.parent.mkdir(parents=True)
        self.file.write_bytes(b"new")
        self.dump = self.root / "dump"
        self.dump.write_bytes(b"PGDMP-test")
        self.archive = self.root / "backup.zip"
        tool.pack(self.archive, self.dump, self.uploads)
        self.start_patch = patch.multiple(tool, DATA=self.root, UPLOADS=self.uploads)
        self.start_patch.start()
        self.addCleanup(self.start_patch.stop)

    def test_restore(self):
        tool.unpack(self.archive, self.stage)
        self.file.write_bytes(b"old")
        with patch.object(tool, "database") as db:
            tool.restore(self.stage)
            db.assert_called_once()
        self.assertEqual(self.file.read_bytes(), b"new")
        self.assertEqual((self.root / "previous-stage/releases/安装包.zip").read_bytes(), b"old")

    def test_database_failure_reverts_files(self):
        tool.unpack(self.archive, self.stage)
        self.file.write_bytes(b"old")
        with patch.object(tool, "database", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            tool.restore(self.stage)
        self.assertEqual(self.file.read_bytes(), b"old")

    def test_invalid_checksum(self):
        with zipfile.ZipFile(self.archive, "w") as archive:
            archive.writestr("manifest.json", json.dumps({"version": 1, "files": {tool.DUMP: "invalid"}}))
            archive.writestr(tool.DUMP, b"PGDMP")
        with self.assertRaisesRegex(ValueError, "Checksum"):
            tool.unpack(self.archive, self.stage)

    def test_rejects_parent_path(self):
        name = "uploads/../../outside"
        with zipfile.ZipFile(self.archive, "w") as archive:
            archive.writestr("manifest.json", json.dumps({"version": 1, "files": {name: "", tool.DUMP: ""}}))
            archive.writestr(name, b"test")
            archive.writestr(tool.DUMP, b"PGDMP")
        with self.assertRaisesRegex(ValueError, "path"):
            tool.unpack(self.archive, self.stage)
        self.assertFalse((self.root / "outside").exists())

    def test_backup_sets_restrictive_permissions_on_archive_and_dir(self):
        backups_dir = self.root / "backups"
        stage = self.root / "backup_stage"
        stage.mkdir()

        def fake_db(cmd, stdout=None, **_kwargs):
            if stdout is not None:
                stdout.write(b"PGDMP-live")

        chmod_calls = []
        orig_chmod = os.chmod

        def spy_chmod(path, mode):
            chmod_calls.append((Path(path), mode))
            orig_chmod(path, mode)

        with (
            patch.object(tool, "BACKUPS", backups_dir),
            patch.object(tool, "database", side_effect=fake_db),
            patch("os.chmod", side_effect=spy_chmod),
        ):
            tool.backup(stage)

        archives = list(backups_dir.glob("portal-*.zip"))
        self.assertEqual(len(archives), 1)
        modes_by_name = {p.name: mode for p, mode in chmod_calls}
        self.assertEqual(modes_by_name.get("backups"), 0o700)
        self.assertTrue(
            any(mode == 0o600 and p.suffix in (".partial", ".zip") for p, mode in chmod_calls),
            f"Expected 0o600 chmod on backup archive, got {chmod_calls}",
        )

    def test_unpack_normalizes_upload_permissions_for_non_root_containers(self):
        chmod_calls = []
        orig_chmod = os.chmod

        def spy_chmod(path, mode):
            chmod_calls.append((Path(path), mode))
            orig_chmod(path, mode)

        with patch("os.chmod", side_effect=spy_chmod):
            tool.unpack(self.archive, self.stage)

        modes = {p.relative_to(self.stage).as_posix(): mode for p, mode in chmod_calls if p.is_relative_to(self.stage)}
        self.assertEqual(modes.get("uploads"), 0o755)
        self.assertEqual(modes.get("uploads/releases"), 0o755)
        self.assertEqual(modes.get("uploads/releases/安装包.zip"), 0o644)

