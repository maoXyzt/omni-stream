# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Run with uv run --no-project .github/tests/test_dependencies.py."""
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import unittest

import yaml


GITHUB = Path(__file__).resolve().parents[1]
WORKFLOWS = GITHUB / "workflows"
BUILD = yaml.safe_load((WORKFLOWS / "build.yml").read_text())["jobs"]
PLAN = next(step["run"] for step in BUILD["prepare"]["steps"] if step.get("id") == "plan")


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
            subprocess.run(
                ["bash", "-c", PLAN], cwd=root, check=True, capture_output=True,
                env={"PATH": os.environ["PATH"], "GITHUB_OUTPUT": str(out),
                     "BASE": base or initial, "GITHUB_EVENT_NAME": event, "GITHUB_REF": ref},
            )
            return dict(line.split("=", 1) for line in out.read_text().splitlines())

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
        for path in [*WORKFLOWS.glob("*.yml"), *GITHUB.glob("actions/*/action.yml")]:
            for ref in re.findall(r"^\s*(?:-\s+)?uses:\s*(\S+)", path.read_text(), re.M):
                if not ref.startswith("./"):
                    self.assertRegex(ref, r"@[a-f0-9]{40}$", str(path))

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
