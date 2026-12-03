# Review rubrics

Counter-review rubrics for standalone work. `archflow-local review` selects the file
for the stage under review, reads it fresh from the installed bundle on every
review, and strictly validates it before use.

| File | Review subject | `rubric_id` |
| --- | --- | --- |
| `simple-plan.yaml` | plan stage | `simple-plan-v1` |
| `implementation.yaml` | implementation stage | `implementation-v1` |

## Review intent

These criteria are focus guidance for real, evidence-backed review—not speculative
edge-case hunting or coverage padding. Use plans as context for intent and
constraints, not as a checklist or a whitelist of possible defects. Inspect
existing code, tests, and baseline-vs-primary diffs before claiming behavior or
verification is missing. Extra coverage needs a concrete, realistic undetected
failure; equivalent behavioral evidence is sufficient. Test correctness (broken,
vacuous, circular, over-mocked, flaky, or weakened/deleted pre-existing tests,
and missing tests on core behavior or real boundaries) is separated from test
hygiene (useless, redundant, brittle, or needlessly slow tests, answered with
the test to remove or the cheaper equivalent). Structure and test-hygiene are
non-blocking advice labeled `[structure]` and `[test-hygiene]`, kept apart from
defects so advisory notes alone return `no_issues_found` while still reaching
the caller in `feedback`. Free-form reports need no finding taxonomy, special
IDs, or agreement on every suggestion. The producer resolves supported material
concerns and finishes when none remain.

Plan review judges what makes a good plan: fidelity to the ask, real approach
and security/scaling/assumption risks, feasibility and compatibility against
current code and persisted state, consequential decisions, proportionality
(stopping over-engineering and bloat before code is written), planned code
architecture and structure, and right-layered verification. A finding names the
missing decision or realistic failure and its consequence; plan length, a
preferred representation, or a model recommendation alone is not a defect.
Implementation review judges intent and design fit, real bugs, security, and
reachable reliability/scaling failures, interfaces and persisted-state
compatibility, anti-shortcut integrity, verification evidence, test correctness,
and non-blocking structure/proportion and test-hygiene advice; implementation
notes and raw logs are supporting evidence when provided.

The shared reviewer prompt carries this standard to every assigned role. Each
criterion's `blocking` flag defines when the reviewer reports `issues_found`
(any supported `blocking: true` finding) versus `no_issues_found` (when only
`blocking: false` advisory observations or no concerns remain), without turning
rubric fields into finding-level verdicts or completion authority.

## Editing rules

- **Edits take effect on an explicitly requested install.** Refresh the tracked
  release payload and its asset manifest before installing; rubric text itself
  is read at runtime and is not cached. Never update shared installations
  without the user’s per-action request.
- `rubric_id` must match the table above (the review refuses a file whose id
  does not match its selected stage) and is excluded from the rubric digest.
- Criterion order is significant. The rubric digest and the review contract
  both depend on it; keep `schema_version` quoted (`"1"`) so YAML parses it as
  a string.
- `counter-reviewer` receives every criterion in the stage rubric — including
  `test-strategy` and `structure` for plans, and `verification-evidence`,
  `test-correctness`, `structure`, and `test-hygiene` for implementation.
- A missing or invalid file fails the review closed with `CONFIG_INVALID`,
  naming the file — there is no silent fallback to a previous rubric.
- These files ship in the install bundle and are never scaffolded into target
  repositories. The active rubric is read-only to the producer, who cannot
  substitute their own.
