import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from zipfile import ZipFile

from wheel.cli.pack import pack

import backend


class BackendTest(unittest.TestCase):
    def test_dynamic_requirements(self):
        maturin = Mock()
        settings = {"build-args": "--locked"}
        with patch.dict("sys.modules", maturin=maturin):
            for kind in ("wheel", "editable", "sdist"):
                hook = "get_requires_for_build_" + kind
                requirements = getattr(maturin, hook)
                requirements.return_value = ["puccinialin"]
                self.assertEqual(getattr(backend, hook)(settings), ["puccinialin"])
                requirements.assert_called_once_with(settings)

    def test_prepare_base_metadata_without_building(self):
        settings = {"build-args": "--locked"}
        for kind in ("wheel", "editable"):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as temporary:
                info = Path(temporary) / "omni_stream-1.dist-info"
                info.mkdir()
                metadata = info / "METADATA"
                metadata.write_text("Name: omni-stream\nVersion: 1\n\ndescription\n")
                maturin = Mock(spec=["prepare_metadata_for_build_wheel"])
                maturin.prepare_metadata_for_build_wheel.return_value = info.name
                with patch.dict("sys.modules", maturin=maturin):
                    hook = getattr(backend, "prepare_metadata_for_build_" + kind)
                    self.assertEqual(hook(temporary, settings), info.name)
                maturin.prepare_metadata_for_build_wheel.assert_called_once_with(temporary, settings)
                prepared = metadata.read_bytes()
                backend._write_base_metadata(info)
                self.assertEqual(metadata.read_bytes(), prepared)
                for extra in backend.VARIANTS:
                    self.assertEqual(metadata.read_text().count(f"Provides-Extra: {extra}\n"), 1)
                    self.assertIn(f'omni-stream-{extra}==1; extra == "{extra}"', metadata.read_text())
                self.assertIn("omni-stream = omni_stream:main", (info / "entry_points.txt").read_text())

    def test_windows_wheel_preserves_executable_name(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "source"
            scripts = source / "omni_stream-1.data" / "scripts"
            scripts.mkdir(parents=True)
            (scripts / "omni-stream.exe").write_bytes(b"test executable")
            info = source / "omni_stream-1.dist-info"
            info.mkdir()
            (info / "METADATA").write_text("Metadata-Version: 2.1\nName: omni-stream\nVersion: 1\n\n")
            (info / "WHEEL").write_text("Wheel-Version: 1.0\nTag: py3-none-win_amd64\n")
            pack(str(source), str(root), None)
            raw, = root.glob("*.whl")
            for variant, module in (("base", "omni_stream"), ("full", "omni_stream_full")):
                with self.subTest(variant=variant):
                    name = backend.package(raw, root / "out", variant)
                    with ZipFile(root / "out" / name) as result:
                        self.assertEqual(result.read(module + "/omni-stream.exe"), b"test executable")
