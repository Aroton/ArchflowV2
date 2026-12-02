# <Run title> — progress

**STATUS: PLANNING**

Resume: <invoke the active host's plan skill with this plan's name and branch>.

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
<!-- Rewritten at each handoff to active state only (in flight, environment, next); do not append per-session lesson
     logs or recaps.
- In flight: <ids, worktrees, or nothing>
- Environment: <what the next session must know to run things: a local stack, a path that changes per session, or nothing>
- Carry-overs: <items the next tasks must take that DEFERRED.md does not already hold, plus any `ALREADY-THERE:` structural-debt notes from implementers carried across handoffs until the milestone's architecture gate lens reads them and milestone compaction clears them; or none>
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
Review details live in reviews/<id>-r<k>.md, not here. Clear this section when the milestone completes and compacts
(git history is the permanent record). -->

## Decisions to report
<!-- Calls the orchestrator made on the human's behalf that they have not been told about yet. Reported in full in the
     next turn-ending message, then cleared from this section.
- <ADR id or review row>: <what was decided, in plain words> — why: <reason> — undo: <how> -->

## Gate log
| Gate | Date | Lenses (c/M/m per lens) | Verdict |
|---|---|---|---|
