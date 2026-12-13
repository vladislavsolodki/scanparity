"""Only local archives and temporary paths. Real wheel integration runs separately."""
import hashlib
import io
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import semgrep


VERSION = "1.189.0"
PREFIX = "semgrep-" + VERSION + ".data/purelib/semgrep/bin/"


def archive(extra=None, link=False):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as out:
        for i in range(26):
            member = zipfile.ZipInfo(PREFIX + "libs/lib" + str(i))
            member.external_attr = (stat.S_IFREG | 0o500) << 16
            out.writestr(member, b"dummy")
        if extra is not None:
            out.writestr(PREFIX + extra, b"dummy")
        core = zipfile.ZipInfo(PREFIX + "semgrep-core")
        core.external_attr = (stat.S_IFLNK if link else stat.S_IFREG) << 16
        out.writestr(core, b"dummy")
    return data.getvalue()


class Provisioning(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.directory = self.root / "engine"

    def test_explicit_opt_in(self):
        with patch.object(semgrep, "download") as fetch, patch("sys.stderr", io.StringIO()):
            for args in [[], ["--extract", "engine"], ["--version", "latest", "--extract-approved-wheel", "engine"]]:
                with patch("sys.argv", ["semgrep.py", *args]), self.assertRaises(SystemExit):
                    semgrep.main()
            fetch.assert_not_called()

    def test_existing_or_indirect_directory(self):
        self.directory.mkdir()
        (self.directory / "keep").touch()
        indirect = self.root / "alias"
        indirect.symlink_to(self.directory)
        with patch.object(semgrep, "download") as fetch:
            for path in [self.directory, indirect, indirect / "child", self.root / "path:entry"]:
                with self.assertRaises((FileExistsError, ValueError)):
                    semgrep.provision(path, VERSION)
            fetch.assert_not_called()
        self.assertTrue((self.directory / "keep").exists())

    def test_failed_or_corrupt_download_is_cleaned(self):
        with patch.object(semgrep, "download", side_effect=[OSError("interrupted"), b"bad"]):
            for error in [OSError, ValueError]:
                with self.assertRaises(error):
                    semgrep.provision(self.directory, VERSION)
                self.assertFalse(self.directory.exists())

    def test_independent_inventory_and_cleanup(self):
        for data, error in [(archive(extra="../../outside"), "path"),
                            (archive(extra="/outside"), "path"),
                            (archive(link=True), "member"), (archive(), "manifest")]:
            url, _, expected = semgrep.WHEELS[VERSION]
            pin = (url, hashlib.sha256(data).hexdigest(), expected)
            with patch.dict(semgrep.WHEELS, {VERSION: pin}), patch.object(semgrep, "download", return_value=data):
                with self.assertRaisesRegex(ValueError, error):
                    semgrep.provision(self.directory, VERSION)
            self.assertEqual(list(self.root.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
