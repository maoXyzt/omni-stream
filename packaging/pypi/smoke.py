"""Exercise the installed entry points using only locally built wheels."""
import email
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import venv
import zipfile
from pathlib import Path


def check_server(binary, root, sql, lance, *, capabilities_only=False):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    config = root / "config.toml"
    config.write_text(f"""
[server]
host = "127.0.0.1"
port = {port}
[auth]
enabled = true
token = "test-wheel-token"
[[storages]]
name = "local"
type = "local"
active = true
[storages.local]
root_path = "{root}"
follow_symlinks = true
""")

    def request(path, body=None):
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/{path}",
            data=json.dumps(body).encode() if body else None,
            headers={"Authorization": "Bearer test-wheel-token", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=35) as response:
            return json.load(response)

    with subprocess.Popen([binary], env=dict(os.environ, OMNI_CONFIG=str(config))) as server:
        try:
            for _ in range(150):
                if server.poll() is not None:
                    raise RuntimeError("startup failed")
                try:
                    info = request("server")
                    break
                except urllib.error.HTTPError:
                    raise
                except urllib.error.URLError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("startup timed out")
            assert info["sql_enabled"] is sql and info["lance_enabled"] is lance, info
            assert info["httpfs_ready"] is None
            if capabilities_only:
                return
            if sql:
                assert request("query", {"sql": "SELECT 42", "storage": "local"})["rows"] == [[42]]
            if lance:
                try:
                    request("lance/missing.lance?storage=local&schema_only=true")
                except urllib.error.HTTPError as exc:
                    assert exc.code == 404 and exc.headers.get_content_type() == "application/json", exc
                else:
                    raise AssertionError("missing dataset unexpectedly succeeded")
        finally:
            server.kill()


def check_wheels(wheels, core_only):
    expected = {"omni-stream"}
    if not core_only:
        expected.update({"omni-stream-plugin-duckdb", "omni-stream-plugin-lance"})
    for wheel in wheels.glob("*.whl"):
        with zipfile.ZipFile(wheel) as archive:
            files = archive.namelist()
            metadata, = [f for f in files if f.endswith(".dist-info/METADATA")]
            name = email.message_from_bytes(archive.read(metadata))["Name"]
            expected.remove(name)
            scripts = [Path(f).name for f in files if ".data/scripts/" in f]
            assert scripts == [name], (name, scripts)
            assert not any(f.endswith(".dist-info/entry_points.txt") for f in files)
    assert not expected, expected


def check_managed_plugins(binary, root, wheels):
    # The first installer and the uninstaller may use different Python minors.
    env = dict(os.environ, UV_OFFLINE="1", UV_NO_INDEX="1", UV_FIND_LINKS=str(wheels),
               UV_CACHE_DIR=str(root / "uv-cache"), UV_PYTHON=sys.executable)
    alternate = os.environ.get("OMNI_TEST_ALT_PYTHON", sys.executable)

    def manage(*args):
        return subprocess.check_output([binary, "plugin", *args], env=env, text=True)

    manage("install", "duckdb")
    assert "omni-stream-plugin-duckdb" in manage("list")
    check_server(binary, root, True, False)
    env["UV_PYTHON"] = alternate
    manage("uninstall", "duckdb")
    assert "omni-stream-plugin-duckdb" not in manage("list")
    check_server(binary, root, False, False)
    manage("install", "lance")
    manage("update", "lance")
    check_server(binary, root, False, True)
    manage("uninstall", "lance")
    check_server(binary, root, False, False)


def smoke(root, wheels, core_only):
    check_wheels(wheels, core_only)
    venv.create(root / "env", with_pip=True, symlinks=True)
    bin_dir = root / "env/bin"
    os.environ.update(HOME=str(root), XDG_DATA_HOME=str(root / "data"))
    os.environ.pop("OMNI_PLUGIN_DIR", None)
    pip = [bin_dir / "python", "-m", "pip"]
    install = [*pip, "install", "--no-index", "--find-links", wheels]
    binary = bin_dir / "omni-stream"
    subprocess.run([*install, "omni-stream"], check=True)
    check_server(binary, root, False, False)
    # Executable discovery and capability polling must never run the engines.
    marker = root / "started"
    fixtures = root / "plugins"
    fixtures.mkdir()
    for kind in ("duckdb", "lance"):
        path = fixtures / f"omni-stream-plugin-{kind}"
        path.write_text(f'#!/bin/sh\ntouch "{marker}"\nexit 1\n')
        path.chmod(0o700)
    os.environ["OMNI_PLUGIN_DIR"] = str(fixtures)
    check_server(binary, root, True, True, capabilities_only=True)
    assert not marker.exists()
    del os.environ["OMNI_PLUGIN_DIR"]
    if core_only:
        return
    check_managed_plugins(binary, root, wheels)
    for extra, sql, lance in [("duckdb", True, False), ("full", True, True)]:
        subprocess.run([*install, f"omni-stream[{extra}]"], check=True)
        check_server(binary, root, sql, lance)
    for name in ("duckdb", "lance"):
        subprocess.run([*pip, "uninstall", "-y", f"omni-stream-plugin-{name}"], check=True)
        check_server(binary, root, False, name == "duckdb")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        smoke(Path(temp).resolve(), Path(sys.argv[1]).resolve(), "--core-only" in sys.argv)
