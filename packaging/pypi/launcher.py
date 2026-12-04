"""Select the installed OmniStream executable."""
import os
import subprocess
import sys
from importlib.metadata import PackageNotFoundError, distribution
from pathlib import Path


BINARY_NAME = "omni-stream.exe" if os.name == "nt" else "omni-stream"


def executable():
    base = distribution("omni-stream")
    choices = []
    for variant in ("full", "duckdb", "lance"):
        try:
            package = distribution("omni-stream-" + variant)
        except PackageNotFoundError:
            continue
        if package.version == base.version:
            path = package.locate_file(f"omni_stream_{variant}/{BINARY_NAME}")
            if variant == "full":
                return path
            choices.append(path)
    if len(choices) > 1:
        sys.exit("DuckDB and Lance are both installed. Run pip install 'omni-stream[full]'.")
    return choices[0] if choices else Path(__file__).with_name(BINARY_NAME)


def main():
    path = str(executable())
    args = [path, *sys.argv[1:]]
    if os.name == "nt":
        return subprocess.run(args, check=False).returncode
    os.execv(path, args)
