import json
from pathlib import Path
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / "skills" / "archflow-plan-t3" / "scripts" / "policy.py"


class PolicyTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Policy test")
        self.git("config", "user.email", "policy@example.test")
        self.write(".archflow/config.yaml", (ROOT / ".archflow/config.yaml").read_text())
        self.write(".archflow/constitution/default/00-process.md",
                   "---\nid: process\nversion: 1\nstatus: active\n---\nA default rule.\n")
        self.write("schema.sql", "CREATE TABLE example (id INTEGER);\n")
        self.base = self.snapshot()

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, text=True).strip()

    def write(self, path, content):
        file = self.repo / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(content)

    def snapshot(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "Policy test snapshot")
        return self.git("rev-parse", "HEAD")

    def policy(self, candidate, *flags, policy=None, cwd=None):
        return subprocess.run(
            ["python3", str(HELPER), "implementation", self.base, candidate, policy or self.base, *flags],
            cwd=cwd or self.repo, capture_output=True, text=True, check=False,
        )

    def test_uses_committed_worker_roster_and_checks_both_sides_of_renames(self):
        self.write("db/second.sql", "-- new migration\n")
        self.git("mv", "schema.sql", "db/schema.txt")
        candidate = self.snapshot()
        self.write(".archflow/config.yaml", "approval_rules: {}\n")
        result = self.policy(candidate)
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(result.stdout)
        self.assertEqual(data["workers"]["designer"]["model"], "claude-fable-5-2")
        self.assertEqual(data["workers"]["implementer"], {"model": "gpt-6.2-sol", "effort": "high"})
        self.assertEqual(data["workers"]["runtime-reviewer"], {"model": "gpt-6.2-sol", "effort": "high"})
        self.assertEqual(data["workers"]["hard-task-implementer"], {"model": "gpt-6.2-astra", "effort": "high"})
        self.assertEqual(data["reviewers"]["counter-reviewer"], [
            {"model": "claude-opus-5-5", "effort": "high"},
            {"model": "gpt-6.2-astra", "effort": "high"},
        ])
        self.assertEqual(data["reviewers"]["test-reviewer"], [{"model": "gpt-6.1-terra", "effort": "high"}])
        self.assertEqual(data["approvals"], [
            "Changed path requires human approval: db/second.sql",
            "Changed path requires human approval: schema.sql",
        ])
        claude = self.policy(candidate, "--producer", "claude")
        self.assertEqual(claude.returncode, 0, claude.stderr)
        native = json.loads(claude.stdout)["reviewers"]
        self.assertEqual(native["counter-reviewer"], [{"model": "gpt-6.2-sol", "effort": "high"}])
        self.assertEqual(native["test-reviewer"], [{"model": "gpt-6.2-sol", "effort": "low"}])

        self.git("config", "diff.relative", "true")
        nested = self.policy(candidate, cwd=self.repo / "db")
        self.assertEqual(nested.returncode, 0, nested.stderr)
        self.assertEqual(json.loads(nested.stdout), data)

    def test_custom_rule_replaces_default_and_a_malformed_rule_blocks_policy(self):
        self.write(".archflow/constitution/custom/10-process.md",
                   "---\nid: process\nversion: 2\nstatus: active\nreview_trigger: A trigger.\n---\nReplacement.\n")
        candidate = self.snapshot()
        result = self.policy(candidate, policy=candidate)
        self.assertEqual(result.returncode, 0, result.stderr)
        rules = json.loads(result.stdout)["rules"]
        self.assertEqual([(rule["id"], rule["version"], rule["review_trigger"]) for rule in rules],
                         [("process", 2, "A trigger.")])
        self.write(".archflow/constitution/custom/11-process.md",
                   "---\nid: process\nversion: 3\nstatus: active\n---\nDuplicate.\n")
        candidate = self.snapshot()
        invalid = self.policy(candidate, policy=candidate)
        self.assertNotEqual(invalid.returncode, 0)
        self.assertIn("duplicate constitution rule", invalid.stderr)

    def test_fails_closed_on_a_misspelled_approval_key_or_missing_constitution_route(self):
        path = ".archflow/config.yaml"
        counter_only = ("schema_version: '1'\nroles:\n"
                        "  counter-reviewer: {model: claude-opus-5-5, effort: high}\n")
        for config, error in (
            (counter_only + "approval_rule: {}\n", "Unknown config keys"),
            (counter_only, "No constitution reviewer configured"),
        ):
            with self.subTest(error=error):
                self.write(path, config)
                candidate = self.snapshot()
                result = self.policy(candidate, policy=candidate)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(error, result.stderr)

    def test_rejects_duplicate_task_review_routes(self):
        source = (ROOT / ".archflow/config.yaml").read_text()
        second = "second-opinion-reviewer: { model: gpt-6.2-astra, effort: high }"
        self.write(".archflow/config.yaml", source.replace(second, second.replace("gpt-6.2-astra", "claude-opus-5-5")))
        candidate = self.snapshot()
        result = self.policy(candidate, policy=candidate)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("must use distinct models", result.stderr)

    def test_shipped_config_routes_default_t3_plans_and_accepts_native_policy_values(self):
        source = (ROOT / "assets/config.template.yaml").read_text()
        self.write(".archflow/config.yaml", source.replace("  content:\n", "  content:\n    - paths: []\n"))
        self.write(".archflow/constitution/default/00-process.md",
                   "---\nid: process\nversion: 010\nstatus: active\n---\nA default rule.\n")
        candidate = self.snapshot()
        result = self.policy(candidate, policy=candidate)
        self.assertEqual(result.returncode, 0, result.stderr)
        prepared = json.loads(result.stdout)
        self.assertEqual(prepared["rules"][0]["version"], 10)
        self.assertEqual(prepared["approvals"], [])
        self.assertEqual(prepared["workers"]["designer"], {"model": "claude-fable-5-2", "effort": "high"})
        self.assertEqual(prepared["reviewers"]["counter-reviewer"], [
            {"model": "claude-opus-5-5", "effort": "high"},
            {"model": "gpt-6.2-astra", "effort": "high"},
        ])
        self.assertEqual(prepared["reviewers"]["test-reviewer"], [{"model": "gpt-6.1-terra", "effort": "high"}])
