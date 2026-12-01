"""Prepare T3 review inputs from committed Git objects. No provider calls."""

import argparse
import json
from pathlib import PurePosixPath
import re
import subprocess
import sys

import yaml


YAML_INT = "tag:yaml.org,2002:int"
CORE_INTEGER = re.compile(r"^(?:[-+]?[0-9]+|0o[0-7]+|0x[0-9a-fA-F]+)$")


class PolicyLoader(yaml.SafeLoader):
    yaml_implicit_resolvers = {
        key: [(tag, pattern) for tag, pattern in resolvers
              if tag not in ("tag:yaml.org,2002:bool", "tag:yaml.org,2002:timestamp", YAML_INT)]
        for key, resolvers in yaml.SafeLoader.yaml_implicit_resolvers.items()
    }

    def compose_node(self, parent, index):
        if self.check_event(yaml.AliasEvent):
            raise ValueError("YAML aliases are unsupported")
        return super().compose_node(parent, index)

    def construct_mapping(self, node, deep=False):
        result = {}
        for key_node, value_node in node.value:
            key = self.construct_object(key_node, deep=deep)
            if not isinstance(key, str) or key in result:
                raise ValueError(f"Invalid or repeated YAML key: {key!r}")
            result[key] = self.construct_object(value_node, deep=deep)
        return result

    def construct_core_integer(self, node):
        value = self.construct_scalar(node)
        if not CORE_INTEGER.fullmatch(value):
            raise ValueError(f"Invalid YAML 1.2 integer: {value}")
        return int(value, 0 if value.startswith(("0o", "0x")) else 10)


PolicyLoader.add_implicit_resolver("tag:yaml.org,2002:bool",
                                   re.compile(r"^(?:true|false|True|False|TRUE|FALSE)$"), list("tTfF"))
PolicyLoader.add_implicit_resolver(YAML_INT, CORE_INTEGER, list("-+0123456789"))
PolicyLoader.add_constructor(YAML_INT, PolicyLoader.construct_core_integer)

RULE_NAME = re.compile(r"[0-9]{2}-[A-Za-z0-9][A-Za-z0-9._-]*\.md")
RULE_ID = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*")
PHASES = {"plan": "phase-design", "implementation": "phase-impl"}
EFFORTS = {"low", "medium", "high", "xhigh", "max", "ultra"}


def git(*args):
    return subprocess.check_output(["git", *args]).decode("utf-8")


def commit(value):
    if not re.fullmatch(r"(?:[a-f0-9]{40}|[a-f0-9]{64})", value):
        raise ValueError("Expected a full Git commit ID")
    if git("rev-parse", "--verify", f"{value}^{{commit}}").strip() != value:
        raise ValueError(f"Not a commit: {value}")
    return value


def mapping(value, label):
    if not isinstance(value, dict):
        raise ValueError(f"{label} must be a mapping")
    return value


def known_keys(value, label, allowed):
    extra = set(mapping(value, label)) - allowed
    if extra:
        raise ValueError(f"Unknown {label} keys: {', '.join(sorted(extra))}")
    return value


def policy_files(revision):
    files = {}
    for entry in git("ls-tree", "--full-tree", "-rz", revision, "--",
                     ".archflow/config.yaml", ".archflow/constitution").split("\0"):
        if not entry:
            continue
        metadata, path = entry.split("\t", 1)
        if path in (".archflow/constitution", ".archflow/constitution/default", ".archflow/constitution/custom"):
            raise ValueError(f"Policy directory must be a Git tree: {path}")
        relative = PurePosixPath(path).parts[2:]
        if path != ".archflow/config.yaml" and not (
            relative and RULE_NAME.fullmatch(relative[-1]) and (
                len(relative) == 1 or len(relative) == 2 and relative[0] in ("default", "custom")
            )
        ):
            continue
        mode, kind, oid = metadata.split()
        if mode not in ("100644", "100755") or kind != "blob":
            raise ValueError(f"Policy must be a regular file: {path}")
        files[path] = git("cat-file", "blob", oid)
    if ".archflow/config.yaml" not in files:
        raise ValueError("Commit .archflow/config.yaml before starting")
    if len(files) == 1:
        raise ValueError("Commit the repository's constitution rules before starting")
    return files


def active_rules(files):
    layers = {"legacy": {}, "default": {}, "custom": {}}
    for path, source in files.items():
        parts = PurePosixPath(path).parts
        layer = layers[parts[2] if len(parts) == 4 else "legacy"]
        opening, _, rest = source.replace("\r\n", "\n").partition("\n")
        frontmatter, close, text = rest.partition("\n---\n")
        if opening != "---" or not close or not text.strip():
            raise ValueError(f"Invalid constitution rule: {path}")
        rule = mapping(yaml.load(frontmatter, Loader=PolicyLoader), path)
        rule_id, version = rule.get("id"), rule.get("version")
        if (not isinstance(rule_id, str) or not RULE_ID.fullmatch(rule_id)
                or type(version) is not int or not 1 <= version <= 2**53 - 1
                or rule.get("status") not in ("active", "deprecated")
                or rule_id in layer
                or set(rule) - {"id", "version", "status", "review_trigger", "enforced_by"}):
            raise ValueError(f"Invalid or duplicate constitution rule: {path}")
        trigger = rule.get("review_trigger")
        if "review_trigger" in rule and (not isinstance(trigger, str) or not trigger.strip()):
            raise ValueError(f"Invalid review_trigger: {path}")
        if "enforced_by" in rule:
            strings(rule["enforced_by"], f"enforced_by in {path}", allow_empty=False)
        layer[rule_id] = {**rule, "path": path, "text": text.strip()}
    if layers["legacy"] and (layers["default"] or layers["custom"]):
        raise ValueError("Mixed flat and split constitution rules")
    effective = layers["legacy"] or {**layers["default"], **layers["custom"]}
    return [rule for _, rule in sorted(effective.items()) if rule["status"] == "active"]


def strings(value, label, allow_empty=True):
    if (not isinstance(value, list) or (not allow_empty and not value)
            or any(not isinstance(item, str) or not item.strip() for item in value)):
        raise ValueError(f"Invalid {label}")
    return value


def match(pattern, path):
    """Match the full path. Only a whole ** segment can cross directories."""
    def segments(pattern_parts, path_parts):
        if not pattern_parts:
            return not path_parts
        head, *tail = pattern_parts
        if head == "**":
            return any(segments(tail, path_parts[index:]) for index in range(len(path_parts) + 1))
        regex = "".join(".*" if c == "*" else "." if c == "?" else re.escape(c) for c in head)
        return bool(path_parts and re.fullmatch(regex, path_parts[0], re.DOTALL)
                    and segments(tail, path_parts[1:]))

    return segments(pattern.split("/"), path.split("/"))


def approval_matches(config, phase, paths):
    if "approval_rules" not in config:
        return []
    approval = mapping(config["approval_rules"], "approval_rules")
    subjects = strings(approval.get("subjects"), "approval subjects")
    content = approval.get("content")
    if (set(approval) != {"subjects", "content"} or len(subjects) != len(set(subjects))
            or set(subjects) - {"prd", "design", *PHASES.values()} or not isinstance(content, list)):
        raise ValueError("Invalid approval_rules")
    globs = []
    for entry in content:
        if set(mapping(entry, "approval content entry")) != {"paths"}:
            raise ValueError("Invalid approval content entry")
        globs.extend(strings(entry["paths"], "approval path globs"))
    if phase in subjects:
        return [f"Review stage {phase} requires human approval."]
    return [f"Changed path requires human approval: {path}"
            for path in paths if any(match(pattern, path) for pattern in globs)]


def routes(config, phase, producer):
    producers = known_keys(config.get("producers", {}), "producer", {"claude", "codex", "antigravity"})
    overrides = known_keys(config.get("overrides", {}), "override", {"explore", "prd", "design", *PHASES.values()})
    role_keys = {"counter-reviewer", "counter-reviewers", "test-reviewer", "adjudicator",
                 "producer", "effort-reviewer"}
    base = known_keys(config["roles"], "role", role_keys)
    stage = known_keys(overrides.get(phase, {}), "override role", role_keys)
    layers = []
    if producer:
        layers.append(known_keys(producers.get(producer, {}), "producer role", role_keys))
    layers.extend([stage, base])
    result = {}
    for role in ("counter-reviewer", "test-reviewer", "adjudicator"):
        for layer in layers:
            key = "counter-reviewers" if role == "counter-reviewer" and "counter-reviewers" in layer else role
            if key not in layer:
                continue
            value = layer[key]
            if key == "counter-reviewers" or role == "counter-reviewer" and isinstance(value, list):
                if not isinstance(value, list) or not value:
                    raise ValueError("Expected at least one counter-reviewer route")
                result[role] = [route(item, role, allow_provider=True) for item in value]
            else:
                result[role] = [route(value, role, allow_provider=True)]
            break
    result.setdefault("test-reviewer", [{"model": "gpt-6.2-sol", "effort": "low"}])
    return result


def route(value, label, allow_provider=False):
    value = mapping(value, label)
    keys = {"model", "effort", "provider"} if allow_provider else {"model", "effort"}
    if (set(value) - keys or not isinstance(value.get("model"), str) or not value["model"].strip()
            or value.get("effort") not in EFFORTS
            or ("provider" in value and (not isinstance(value["provider"], str) or not value["provider"].strip()))):
        raise ValueError(f"Invalid {label} route")
    return value


def run_routes(config):
    required = {"designer", "implementer"}
    optional = {"explorer", "milestone-planner", "fidelity-reviewer", "runtime-reviewer",
                "hard-task-implementer", "hard-task-reviewer", "task-reviewer",
                "second-opinion-reviewer", "test-reviewer",
                "minor-fix-verifier", "major-fix-verifier"}
    configured = known_keys(config.get("run", {}), "run", required | optional)
    if "run" in config and not required.issubset(configured):
        raise ValueError("run must define designer and implementer")
    workers = {key: route(value, key) for key, value in configured.items()}
    primary = workers.get("task-reviewer")
    second = workers.get("second-opinion-reviewer")
    if primary is not None and second is not None and primary["model"] == second["model"]:
        raise ValueError("run task reviewers must use distinct models")
    return workers


def prepare(base, candidate, policy, stage, producer):
    files = policy_files(policy)
    config = known_keys(yaml.load(files.pop(".archflow/config.yaml"), Loader=PolicyLoader), "config", {
        "schema_version", "roles", "run", "producers", "overrides", "approval_rules",
        "max_attempts", "repositories", "implementation",
    })
    if config.get("schema_version") != "1":
        raise ValueError("Expected ArchFlow config schema version 1")
    workers = run_routes(config)
    paths = [path for path in git("diff", "--name-only", "--no-relative", "--no-renames", "-z", base, candidate, "--").split("\0")
             if path and (stage == "plan" or not path.startswith(".archflow/runs/"))]
    phase = PHASES[stage]
    reviewers = routes(config, phase, producer)
    if producer is None:
        if "task-reviewer" in workers and "second-opinion-reviewer" in workers:
            reviewers["counter-reviewer"] = [workers["task-reviewer"], workers["second-opinion-reviewer"]]
        if "test-reviewer" in workers:
            reviewers["test-reviewer"] = [workers["test-reviewer"]]
    rules = active_rules(files)
    if "counter-reviewer" not in reviewers:
        raise ValueError("No counter-reviewer configured")
    if rules and "adjudicator" not in reviewers:
        raise ValueError("No constitution reviewer configured for active rules")
    return {"base": base, "candidate": candidate, "policy": policy, "stage": stage,
            "paths": paths, "workers": workers, "reviewers": reviewers,
            "rules": rules, "approvals": approval_matches(config, phase, paths)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=PHASES)
    parser.add_argument("base", type=commit)
    parser.add_argument("candidate", type=commit)
    parser.add_argument("policy", type=commit)
    parser.add_argument("--producer", choices=["claude"], help="preview native routes for a Claude handoff")
    args = parser.parse_args()
    print(json.dumps(prepare(args.base, args.candidate, args.policy, args.stage, args.producer)))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, TypeError, KeyError, yaml.YAMLError, subprocess.CalledProcessError) as error:
        sys.exit(f"Cannot prepare review policy: {error}")
