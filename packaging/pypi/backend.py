"""Build native wheels with maturin, preserving its audited platform tags."""
import argparse
from pathlib import Path
import shutil
import tempfile

VARIANTS = ("duckdb", "lance", "full")


def _write_base_metadata(info):
    metadata = info / "METADATA"
    headers, body = metadata.read_text(encoding="utf-8").split("\n\n", 1)
    lines = headers.splitlines()
    version = next(line[9:] for line in lines if line.startswith("Version: "))
    for extra in VARIANTS:
        for line in (
            f"Provides-Extra: {extra}",
            f'Requires-Dist: omni-stream-{extra}=={version}; extra == "{extra}"',
        ):
            if line not in lines:
                lines.append(line)
    metadata.write_text("\n".join(lines) + "\n\n" + body, encoding="utf-8")
    (info / "entry_points.txt").write_text("[console_scripts]\nomni-stream = omni_stream:main\n", encoding="utf-8")


def package(raw, destination, variant):
    from wheel.cli.pack import pack
    from wheel.cli.unpack import unpack

    with tempfile.TemporaryDirectory() as temporary:
        unpack(str(raw), temporary)
        root, = Path(temporary).iterdir()
        info, = root.glob("*.dist-info")
        data, = root.glob("*.data")
        suffix = "" if variant == "base" else "_" + variant
        module = "omni_stream" + suffix
        payload = root / module
        payload.mkdir()
        scripts = data / "scripts"
        binary, = (p for p in scripts.iterdir() if p.name in ("omni-stream", "omni-stream.exe"))
        binary.rename(payload / binary.name).chmod(0o755)
        scripts.rmdir()
        data.rmdir()
        info = info.rename(root / info.name.replace("omni_stream-", module + "-", 1))
        if variant == "base":
            shutil.copyfile(Path(__file__).with_name("launcher.py"), payload / "__init__.py")
            _write_base_metadata(info)
        else:
            metadata = info / "METADATA"
            headers, body = metadata.read_text(encoding="utf-8").split("\n\n", 1)
            headers = headers.replace("Name: omni-stream\n", f"Name: omni-stream-{variant}\n", 1)
            metadata.write_text(headers + "\n\n" + body, encoding="utf-8")
        destination.mkdir(parents=True, exist_ok=True)
        packed = Path(temporary) / "packed"
        packed.mkdir()
        pack(str(root), str(packed), None)
        wheel, = packed.glob("*.whl")
        shutil.move(str(wheel), destination / wheel.name)
        return wheel.name


def prepare_metadata_for_build_wheel(metadata_directory, config_settings=None):
    import maturin
    name = maturin.prepare_metadata_for_build_wheel(metadata_directory, config_settings)
    _write_base_metadata(Path(metadata_directory) / name)
    return name


# Both install modes expose the same base distribution and CLI.
prepare_metadata_for_build_editable = prepare_metadata_for_build_wheel


def _build_base(build, wheel_directory, config_settings, metadata_directory):
    with tempfile.TemporaryDirectory() as temporary:
        raw = build(temporary, config_settings, metadata_directory)
        return package(Path(temporary) / raw, Path(wheel_directory), "base")


def build_wheel(wheel_directory, config_settings=None, metadata_directory=None):
    import maturin
    return _build_base(maturin.build_wheel, wheel_directory, config_settings, metadata_directory)


def build_editable(wheel_directory, config_settings=None, metadata_directory=None):
    import maturin
    return _build_base(maturin.build_editable, wheel_directory, config_settings, metadata_directory)


def get_requires_for_build_wheel(config_settings=None):
    import maturin
    return maturin.get_requires_for_build_wheel(config_settings)


def get_requires_for_build_editable(config_settings=None):
    import maturin
    return maturin.get_requires_for_build_editable(config_settings)


def get_requires_for_build_sdist(config_settings=None):
    import maturin
    return maturin.get_requires_for_build_sdist(config_settings)


def build_sdist(sdist_directory, config_settings=None):
    import maturin
    return maturin.build_sdist(sdist_directory, config_settings)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("variant", choices=("base", *VARIANTS))
    parser.add_argument("wheel", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    package(args.wheel, args.output, args.variant)
