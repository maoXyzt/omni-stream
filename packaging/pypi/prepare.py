"""Select a native CLI and PyPI name in a disposable CI checkout before maturin runs."""
import argparse
from pathlib import Path


def prepare(variant):
    if variant == "lite":
        return

    name = f"omni-stream-{variant}"
    project = Path("pyproject.toml")
    cargo = Path("Cargo.toml")
    metadata = project.read_text(encoding="utf-8")
    manifest = cargo.read_text(encoding="utf-8")
    original = '[project]\nname = "omni-stream"'
    if original not in metadata or "[[bin]]" in manifest:
        raise ValueError("Expected the original OmniStream manifests")

    # Keep the Cargo package name (and lockfile) unchanged. Only the installed
    # command and Python distribution differ, so all three can coexist.
    project.write_text(metadata.replace(original, f'[project]\nname = "{name}"'), encoding="utf-8")
    manifest = manifest.replace("[package]\n", "[package]\nautobins = false\n", 1)
    cargo.write_text(manifest + f'\n[[bin]]\nname = "{name}"\npath = "src/main.rs"\n', encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("variant", choices=("lite", "duckdb", "full"))
    prepare(parser.parse_args().variant)
