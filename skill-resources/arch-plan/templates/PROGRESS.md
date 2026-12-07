# <Run title> — progress

**STATUS: PLANNING**

Resume: `/archflow-run-forge <name>` (`$archflow-run-forge <name>` in Codex) in an Archforge session, on branch `<run branch>`.

<!-- Strictly live state (typically ≤ 5–10 KB): every session reads this file whole and carries it on every turn, so
     it holds only what a session needs in order to act next. Git history is the permanent record of merged work;
     closed `won't fix` findings and brief milestone summaries go to HISTORY.md, and open deferred findings live in
     DEFERRED.md (read for the task that owns them). Do not add narrative history or extra sections here. -->

## Waiting on the human
<!-- Empty unless the status is AWAITING USER. Written so a fresh session can ask again in full:
- <what must be decided, and why it matters>
  - Choices: <each choice and what it leads to>
  - Recommendation: <choice, and why>
  - Blocked meanwhile: <tasks or none> -->

## Resume here
<!-- Rewritten at each context compaction to active state only (in flight, environment, next); do not append per-session lesson
     logs or recaps.
- In flight: <each id — worktree — agent id — writer CLI (note when a fix round resumed the same implementer)>, or nothing
- Environment: <what the next session must know to run things: a local stack, a path that changes per session, or nothing>
- Carry-overs: <items the next tasks must take that DEFERRED.md does not already hold; or none>
- Next: <ordered list> -->

## Milestone board
| Milestone | Goal | Status | Gate | STOP |
|---|---|---|---|---|
| M1 | <goal> | — | — | — |

## Approvals
- STOP 0 (plan): <pending | approved <date>: summary of the human's answer>
<!-- one line per later STOP or halt: - <STOP n | halt: topic> — <date>: <the question in a few words> → <the human's answer> -->

## Task log
<!-- Active milestone only: one compact line (typically ~100 bytes) per merged task:
- <id> — <short sha> — <full | light> — <model> — <c/M/m; s> <n fix>
Review details live in reviews/<id>-r1.md, reviews/<id>-r2.md (`full`) and reviews/<id>-cr<k>.md, not here. Clear this section when the milestone completes and compacts
(git history is the permanent record). -->

## Decisions to report
<!-- Material calls the orchestrator made on the human's behalf that they have not been told about yet. Record the full
     decision once in DECISIONS.md and keep only a one-line pointer here; report in the next turn-ending message, then
     clear from this section. Routine triage decisions stay in their review file only.
- ADR-NNN: <what was decided, in plain words> — undo: <how> -->

## Gate log
| Gate | Date | Lenses (c/M/m per lens) | Verdict |
|---|---|---|---|
