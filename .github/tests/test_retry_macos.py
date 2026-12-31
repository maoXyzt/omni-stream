# /// script
# dependencies = ["pyyaml>=6"]
# ///
"""用 uv run .github/tests/test_retry_macos.py 离线模拟 GitHub API。"""
import json
import os
from pathlib import Path
import subprocess
import unittest

import yaml


WORKFLOW = Path(__file__).resolve().parents[1] / "workflows/retry-macos.yml"
SCRIPT = yaml.safe_load(WORKFLOW.read_text())["jobs"]["retry"]["steps"][0]["run"]
MOCK = """
gh() {
  case "$2" in
    */attempts/1/jobs*) echo "$JOBS" ;;
    */check-runs/42/annotations) echo "$NOTES" ;;
    */check-runs/43/annotations) echo "$WHEEL_NOTES" ;;
    --method) echo "$3 $4" ;;
    */actions/runs/123) echo "$ATTEMPT" ;;
    *) return 1 ;;
  esac
}
"""


class RetryMacOS(unittest.TestCase):
    def run_case(self, *, attempt=1, note="The job was not acquired by Runner",
                 tag="success", linux="success", count=5, wheel="success",
                 wheel_note="The job was not acquired by Runner", **mac):
        jobs = [
            {"name": "Verify tag and release notes", "conclusion": tag},
            {"name": "x86_64-unknown-linux-gnu", "conclusion": linux},
            {"name": "aarch64-apple-darwin", "id": 42, "conclusion": "cancelled",
             "runner_id": 0, "steps": [], **mac},
            {"name": "macOS wheels", "id": 43, "conclusion": wheel,
             "runner_id": 0, "steps": []},
            {"name": "Release", "conclusion": "skipped"},
        ]
        output = subprocess.check_output(
            ["bash", "-c", MOCK + SCRIPT], text=True,
            env={"PATH": os.environ["PATH"], "GITHUB_REPOSITORY": "test/repo",
                 "RUN_ID": "123", "ATTEMPT": str(attempt),
                 "NOTES": json.dumps([{"message": note}]),
                 "WHEEL_NOTES": json.dumps([{"message": wheel_note}]),
                 "JOBS": json.dumps({"total_count": count, "jobs": jobs})},
        )
        return [line for line in output.splitlines() if line.startswith("POST ")]

    def test_unassigned_runner(self):
        for case in ({}, dict(conclusion="success", wheel="cancelled"), dict(wheel="cancelled")):
            with self.subTest(**case):
                self.assertEqual(self.run_case(**case), ["POST repos/test/repo/actions/runs/123/rerun-failed-jobs"])

    def test_publish_gates(self):
        jobs = yaml.safe_load((WORKFLOW.parent / "build.yml").read_text())["jobs"]
        for name in ("release", "publish", "publish-pypi-plugins"):
            self.assertTrue({"backend", "macos-wheels"}.issubset(jobs[name]["needs"]), name)
        self.assertIn("publish-pypi-plugins", jobs["publish-pypi"]["needs"])

    def test_no_retry(self):
        for case in (dict(attempt=2), dict(note="Cancelled"), dict(tag="skipped"),
                     dict(linux="failure"), dict(count=6), dict(runner_id=1),
                     dict(steps=[{}]), dict(conclusion="failure"), dict(wheel="failure"),
                     dict(wheel="cancelled", wheel_note="Cancelled"),
                     dict(wheel="cancelled", note="Cancelled"), dict(conclusion="success")):
            with self.subTest(**case):
                self.assertEqual(self.run_case(**case), [])


if __name__ == "__main__":
    unittest.main()
