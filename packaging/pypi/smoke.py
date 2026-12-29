"""Exercise the installed wheel against a temporary local storage."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.request import Request, urlopen


def request(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = Request("http://127.0.0.1:28080/api/" + path, data=data,
                  headers={"Content-Type": "application/json", "Authorization": "Bearer wheel-test"})
    with urlopen(req, timeout=15) as response:
        return json.load(response)


def check(variant, root, lite_only):
    sql = variant in ("duckdb", "full")
    lance_enabled = variant == "full"
    command = "omni-stream" if variant == "lite" else f"omni-stream-{variant}"
    if lance_enabled:
        import lance
        import pyarrow as pa
        lance.write_dataset(pa.table({"id": [42]}), str(root / "test.lance"))
    config = root / "config.toml"
    config.write_text(f"""[auth]
enabled = true
token = "wheel-test"
[sql]
enabled = true
[lance]
enabled = true
[[storages]]
name = "local"
type = "local"
[storages.local]
root_path = {json.dumps(str(root))}
""")
    env = dict(os.environ, OMNI_CONFIG=str(config))
    log = root / "startup.log"
    with log.open("w") as output:
        proc = subprocess.Popen([command], env=env, stdout=output, stderr=subprocess.STDOUT)
    try:
        for attempt in range(120):
            try:
                server = request("server")
                break
            except OSError:
                if proc.poll() is not None or attempt == 119:
                    raise
                time.sleep(0.5)
        assert server["sql_enabled"] == sql and server["lance_enabled"] == lance_enabled, server
        startup = log.read_text()
        if lance_enabled:
            assert "unavailable in this build" not in startup, startup
        else:
            if lite_only:
                assert "No omni-stream-full wheel" in startup, startup
                assert "Linux x86_64 (glibc 2.28+) or macOS arm64" in startup, startup
                assert "uvx " not in startup and "pip install" not in startup, startup
            else:
                assert "uvx omni-stream-full" in startup, startup
                assert "pip install -U omni-stream-full" in startup, startup
            assert "lance.enabled" in startup, startup
            assert ("sql.enabled" in startup) == (not sql), startup
        if sql:
            assert request("query", {"sql": "SELECT 42", "storage": "local"})["rows"] == [[42]]
        if lance_enabled:
            assert request("lance/test.lance?storage=local&limit=1")["rows"] == [{"id": 42}]
    finally:
        proc.terminate()
        proc.wait(timeout=15)
        print(log.read_text())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("variant", choices=("lite", "duckdb", "full"))
    parser.add_argument("--lite-only", action="store_true", help="Target has no DuckDB or Full wheels")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temporary:
        check(args.variant, Path(temporary), args.lite_only)
