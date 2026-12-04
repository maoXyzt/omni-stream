import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from launcher import BINARY_NAME, PackageNotFoundError, executable, main


class Package:
    def __init__(self, version):
        self.version = version

    def locate_file(self, path):
        return Path(path)


class LauncherTest(unittest.TestCase):
    def select(self, **variants):
        packages = {"omni-stream": Package("1")}
        for name, version in variants.items():
            packages["omni-stream-" + name] = Package(version)

        def lookup(name):
            if name not in packages:
                raise PackageNotFoundError(name)
            return packages[name]

        with patch("launcher.distribution", side_effect=lookup):
            return executable()

    def test_windows_launcher_waits_and_returns_child_status(self):
        with tempfile.TemporaryDirectory() as temporary:
            marker = Path(temporary) / "child finished"
            code = ("import pathlib, sys, time; time.sleep(0.05); "
                    "pathlib.Path(sys.argv[1]).touch(); sys.exit(7)")
            with patch("launcher.os") as launcher_os, patch("launcher.executable", return_value=sys.executable), \
                    patch.object(sys, "argv", ["omni-stream", "-c", code, str(marker)]):
                launcher_os.name = "nt"
                self.assertEqual(main(), 7)
                self.assertTrue(marker.exists())

    def test_base_and_stale_optional(self):
        self.assertEqual(self.select(), Path(__file__).with_name(BINARY_NAME).resolve())
        self.assertEqual(self.select(full="0"), self.select())

    def test_single_variants(self):
        for name in ("duckdb", "lance", "full"):
            self.assertEqual(self.select(**{name: "1"}), Path("omni_stream_" + name, BINARY_NAME))

    def test_two_singles_require_full(self):
        with self.assertRaisesRegex(SystemExit, r"omni-stream\[full\]"):
            self.select(duckdb="1", lance="1")
        self.assertEqual(self.select(duckdb="1", lance="1", full="1"), self.select(full="1"))
