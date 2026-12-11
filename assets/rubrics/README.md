# Review rubrics

The review criteria every reviewer ArchFlow spawns reads. `archflow-local config` reports the installed path of
each file, and the `/archflow-run-forge` resolver (`prepare-spawn.mjs resolve`) puts the file for the stage under
review into the reviewer's spawn `files`. The same resolver serves `/archflow-run-forge` and
`/archflow-counter-review`, so a run's reviewers and a standalone counter-review judge by the same criteria.

| File | Review subject | Read by |
| --- | --- | --- |
| `simple-plan.yaml` | plan stage | the run's plan reviewer; a plan-stage counter-review |
| `implementation.yaml` | implementation stage | Reviewer 1 and Reviewer 2, in a run and in a counter-review |

## Review intent

These criteria are focus guidance for real, evidence-backed review—not speculative
edge-case hunting or coverage padding. Use plans as context for intent and
constraints, not as a checklist or a whitelist of possible defects. Inspect
existing code, tests, and the diff before claiming behavior or verification is
missing. Extra coverage needs a concrete, realistic undetected failure;
equivalent behavioral evidence is sufficient. Test correctness (broken,
vacuous, circular, over-mocked, flaky, or weakened/deleted pre-existing tests,
and missing tests on core behavior or real boundaries) is separated from test
hygiene (useless, redundant, brittle, or needlessly slow tests, answered with
the test to remove or the cheaper equivalent). Structure and test hygiene are
advice, kept apart from defects.

Plan review judges what makes a good plan: fidelity to the ask, real approach
and security/scaling/assumption risks, feasibility against current code and
persisted state with compatibility owed only to what is live (on the
repository's `live` ref, outside its prototype paths), reuse of what the repository already has
over parallel new code, dependency choices checked against current releases,
consequential decisions, proportionality
(stopping over-engineering and bloat before code is written), planned code
architecture and structure, and right-layered verification. A finding names the
missing decision or realistic failure and its consequence; plan length, a
preferred representation, or a model recommendation alone is not a defect.
Implementation review judges intent and design fit, real bugs, security, and
reachable reliability/scaling failures, interfaces and persisted-state
compatibility with live surfaces (and no cutover machinery for in-flight ones),
anti-shortcut integrity, verification evidence, test correctness,
and non-blocking structure/proportion and test-hygiene advice; implementation
notes and raw logs are supporting evidence when provided.

A criterion marked `blocking: true` is one whose supported failure is a defect
the work must fix; `blocking: false` criteria are advice. Reviewers report in the
findings format of the review contract (`skill-resources/arch-plan/REVIEW.md`),
which sets the severities.

## Editing rules

- **Edits take effect on an explicitly requested install.** Refresh the tracked
  release payload and its asset manifest (`release:stage` → `release:check` →
  `release:write`) before installing. Never update shared installations
  without the user's per-action request.
- Keep `schema_version` quoted (`"1"`) so YAML parses it as a string.
- `archflow-local config` fails with `CONFIG_INVALID` when either file is
  missing from the installed bundle; there is no fallback rubric.
- These files ship in the install bundle and are never scaffolded into target
  repositories.
