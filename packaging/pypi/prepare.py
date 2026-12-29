"""Select exactly one binary in a disposable CI checkout before running maturin."""
import argparse
import tomllib
from pathlib import Path


def prepare(project: str, kind: str, version: str) -> str:
    header, body = project.split("[project.optional-dependencies]")
    extras, build = body.split("[tool.maturin]")
    name = "omni-stream" if kind == "core" else f"omni-stream-plugin-{kind}"
    if kind == "core":
        for plugin in ("duckdb", "lance"):
            package = f"omni-stream-plugin-{plugin}"
            extras = extras.replace(f'"{package}"', f'"{package}=={version}"')
        header += "[project.optional-dependencies]" + extras
    else:
        header = header.replace('name = "omni-stream"', f'name = "{name}"')
        build = build.replace('name = "omni-stream"', f'name = "{name}"')
        build = f'\nfeatures = ["{kind}"]' + build
    result = header + "[tool.maturin]" + build
    config = tomllib.loads(result)
    target, = config["tool"]["maturin"]["targets"]
    if target["name"] != name or config["project"]["name"] != name:
        raise ValueError("wheel and binary names must match")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=["core", "duckdb", "lance"])
    args = parser.parse_args()
    path = Path("pyproject.toml")
    version = tomllib.loads(Path("Cargo.toml").read_text())["package"]["version"]
    path.write_text(prepare(path.read_text(), args.kind, version))
