"""Exercise the installed wheel against a temporary local storage."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from urllib.request import Request, urlopen


def request(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = Request("http://127.0.0.1:28080/api/" + path, data=data,
                  headers={"Content-Type": "application/json", "Authorization": "Bearer wheel-test"})
    with urlopen(req, timeout=15) as response:
        return json.load(response)


def check(variant, root):
    sql = variant in ("duckdb", "full")
    lance_enabled = variant in ("lance", "full")
    if lance_enabled:
        import lance
        import pyarrow as pa
        lance.write_dataset(pa.table({"id": [42]}), str(root / "test.lance"))
    config = root / "config.toml"
    config.write_text(f"""[auth]
enabled = true
token = "wheel-test"
[[storages]]
name = "local"
type = "local"
[storages.local]
root_path = {json.dumps(str(root))}
""")
    env = dict(os.environ, OMNI_CONFIG=str(config))
    proc = subprocess.Popen(["omni-stream"], env=env)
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
        if sql:
            assert request("query", {"sql": "SELECT 42", "storage": "local"})["rows"] == [[42]]
        if lance_enabled:
            assert request("lance/test.lance?storage=local&limit=1")["rows"] == [{"id": 42}]
    finally:
        proc.terminate()
        proc.wait(timeout=15)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temporary:
        check(sys.argv[1], Path(temporary))
