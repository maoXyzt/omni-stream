# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Run with uv run --no-project .github/tests/test_dependencies.py."""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import yaml


GITHUB = Path(__file__).resolve().parents[1]
WORKFLOWS = GITHUB / "workflows"
BUILD = yaml.safe_load((WORKFLOWS / "build.yml").read_text())["jobs"]
PLAN = next(step["run"] for step in BUILD["prepare"]["steps"] if step.get("id") == "plan")


def action_refs(data):
    if isinstance(data, dict):
        for key, value in data.items():
            if key == "uses":
                yield value
            else:
                yield from action_refs(value)
    elif isinstance(data, list):
        for item in data:
            yield from action_refs(item)


class DependencyTests(unittest.TestCase):
    def plan(self, path, *, event="pull_request", ref="refs/pull/1/merge", base=None):
        with TemporaryDirectory() as directory:
            root = Path(directory)

            def git(*args):
                return subprocess.check_output(["git", *args], cwd=root, text=True).strip()

            git("init", "-q")
            git("-c", "user.name=CI", "-c", "user.email=ci@example.org",
                "commit", "--allow-empty", "-qm", "base")
            initial = git("rev-parse", "HEAD")
            file = root / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text("changed")
            git("add", path)
            git("-c", "user.name=CI", "-c", "user.email=ci@example.org",
                "commit", "-qm", "change")
            out = root / "outputs"
            result = subprocess.run(
                ["bash", "-c", PLAN], cwd=root, text=True, capture_output=True,
                env={"PATH": os.environ["PATH"], "GITHUB_OUTPUT": str(out),
                     "BASE": base or initial, "GITHUB_EVENT_NAME": event, "GITHUB_REF": ref},
            )
            self.assertEqual(result.returncode, 0, f"{result.stdout}\n{result.stderr}")
            self.assertTrue(out.is_file(), "Build plan did not create GITHUB_OUTPUT")
            outputs = {}
            for line in out.read_text().splitlines():
                if not line.strip():
                    continue
                name, separator, value = line.partition("=")
                self.assertTrue(name and separator, f"Malformed GITHUB_OUTPUT line: {line!r}")
                outputs[name] = value
            self.assertIn("audit", outputs)
            return outputs

    def test_selective_scans(self):
        for path in ("Cargo.lock", "Cargo.toml", "frontend/package.json",
                     "frontend/pnpm-lock.yaml", "frontend/.npmrc", ".github/dependabot.yml",
                     ".github/workflows/dependency-audit.yml", ".github/actions/macos-wheels/action.yml"):
            with self.subTest(path=path):
                self.assertEqual(self.plan(path)["audit"], "true")
        self.assertEqual(self.plan("src/main.rs")["audit"], "false")
        self.assertEqual(self.plan("frontend/src/App.tsx", event="push",
                                  ref="refs/heads/main")["audit"], "false")
        self.assertEqual(self.plan("Cargo.lock", event="push", ref="refs/heads/main")["audit"], "true")

    def test_release_manual_and_missing_base_scan(self):
        self.assertEqual(self.plan("README.md", event="push", ref="refs/tags/v0.21.1")["audit"], "true")
        self.assertEqual(self.plan("src/main.rs", event="workflow_dispatch")["audit"], "true")
        self.assertEqual(self.plan("src/main.rs", base="0" * 40)["audit"], "true")

    def test_audit_gates_every_publisher(self):
        self.assertEqual(BUILD["dependency-audit"]["uses"], "./.github/workflows/dependency-audit.yml")
        self.assertEqual(BUILD["verify-tag"]["needs"], "dependency-audit")
        for job in ("release", "publish", "publish-pypi-plugins"):
            self.assertIn("verify-tag", BUILD[job]["needs"])
        self.assertIn("publish-pypi-plugins", BUILD["publish-pypi"]["needs"])

    def test_pinned_external_actions(self):
        for pattern in ("workflows/*.yml", "workflows/*.yaml", "actions/**/action.yml",
                        "actions/**/action.yaml"):
            for path in GITHUB.glob(pattern):
                for ref in action_refs(yaml.safe_load(path.read_text())):
                    if not ref.startswith("./"):
                        self.assertRegex(ref, r"@[a-f0-9]{40}$", str(path))

    def test_quoted_references_and_shell_text(self):
        workflow = yaml.safe_load("""
jobs:
  demo:
    steps:
      - uses: 'actions/checkout@v5'
      - run: |
          echo 'uses: ignored'
""")
        self.assertEqual(list(action_refs(workflow)), ["actions/checkout@v5"])

    def test_update_schedules(self):
        config = yaml.safe_load((GITHUB / "dependabot.yml").read_text())
        self.assertEqual(
            {(e["package-ecosystem"], e["directory"], e["schedule"]["interval"])
             for e in config["updates"]},
            {("npm", "/frontend", "weekly"), ("cargo", "/", "weekly"),
             ("github-actions", "/", "monthly")},
        )


if __name__ == "__main__":
    unittest.main()
