#!/usr/bin/env bash
# Runs ArchFlow's cross-model counter-review on one directory: every changed and untracked file there is the subject.
# An implementation review leaves the run's own files (.archflow/runs/) out of the subject: the ledger and the agents'
# notes are context for the reviewers, not work under review. A plan review keeps them, because they are the plan,
# excluding prior review files under .archflow/runs/*/reviews/.
#
#   bash counter-review.sh <directory> <out-dir> <producer> <plan|implementation> [roles] [md-out]
#
# [roles] is a comma-separated subset of counter-reviewer and adjudicator (the constitution reviewer). Omit it to run
# all applicable roles (counter-reviewer — covering behavior, code architecture/structure, verification evidence, and
# test correctness/hygiene in one pass — and, when active rules exist, adjudicator), as a milestone gate does. Name
# counter-reviewer alone for a delta review of a fix, or one failed role to retry. A task's first review needs no
# counter-review: its Reviewer 1 is already from another family than the writer's.
#
# <out-dir> must hold ask.txt and plan.txt, plus verification.txt for an implementation review. The script writes
# payload.json, a decision-only markdown review document ([md-out] when given, otherwise <out-dir>/summary.md, generated
# with zero LLM tokens), a slim metadata-only result.json linking to that markdown document (no duplicated feedback
# prose, no summary.json), and exit. It prints one line.
# ARCHFLOW_LOCAL overrides the command, e.g. ARCHFLOW_LOCAL="node /path/to/dist/archflow-local.mjs".
#
# Everything runs inside main, called on the last line: bash reads a script as it goes, so a copy still running when an
# install or an edit rewrites this file would otherwise continue at its old position in the new bytes.
set -u

main() {
  dir=$1 out=$2 producer=$3 stage=$4 roles=${5:-} md_out=${6:-}
  # Resolve paths before the cd below, so relative paths still name the caller's directory.
  caller_pwd=$(pwd)
  out=$(cd "$out" 2> /dev/null && pwd) || { echo "counter-review: cannot enter out-dir $2"; exit 2; }
  if [ -n "$md_out" ] && [[ "$md_out" != /* ]]; then
    md_out="$caller_pwd/$md_out"
  fi
  md_target=${md_out:-$out/summary.md}
  cd "$dir" || { echo "counter-review: cannot enter $dir"; exit 2; }
  git rev-parse HEAD > "$out/base" || exit 2
  # NUL-separated so unusual file names survive; a trailing slash is a nested repository, never this one's bytes.
  { git diff HEAD --name-only --no-renames -z; git ls-files --others --exclude-standard -z; } \
    | jq -Rs --arg stage "$stage" 'split("\u0000") | map(select(length > 0 and (endswith("/") | not)
        and ($stage != "implementation" or (startswith(".archflow/runs/") | not))
        and ($stage != "plan" or (test("^\\.archflow/runs/[^/]+/reviews/") | not)))) | unique' > "$out/paths.json"
  [ -f "$out/verification.txt" ] || : > "$out/verification.txt"
  jq -n --arg stage "$stage" --rawfile ask "$out/ask.txt" --rawfile plan "$out/plan.txt" \
    --rawfile verification "$out/verification.txt" --rawfile base "$out/base" --slurpfile paths "$out/paths.json" \
    --arg roles "$roles" \
    '{schema_version:"1", stage:$stage, ask:$ask, plan:$plan, base_commit:($base|rtrimstr("\n")), paths:$paths[0]}
     + (if $verification == "" then {} else {verification:$verification} end)
     + (if $roles == "" then {} else {roles:($roles|split(","))} end)' > "$out/payload.json" || exit 2
  # shellcheck disable=SC2086 # ARCHFLOW_LOCAL may be a command with arguments
  ${ARCHFLOW_LOCAL:-archflow-local} review --producer "$producer" --input "$out/payload.json" > "$out/result.raw.json"
  code=$?

  md_tmp="$out/summary.md.tmp"
  parsed_ok=1
  if ! jq -r --arg stage "$stage" --arg roles "$roles" --argjson code "$code" '
    "# Counter-review (\($stage)" + (if $roles != "" then ", \($roles)" else "" end) + ")\n\n"
    + "**OK:** \(.ok) · **Exit:** \($code) · **Human-review reasons:** \((.value.human_review_reasons // []) | length) · **Failed roles:** \((.value.failures // []) | length)\n"
    + (if .error then
        if (.error | type) == "object" then
          "\n**Error:** `\(.error.code // "ERROR")` — \(.error.message // ((.error.diagnostic.parameters.issues // []) | join("; ")))\n"
        else
          "\n**Error:** \(.error | tostring)\n"
        end
       else "" end)
    + (
        [ (.value.reports // [])[] |
          "\n## \(.role) (`\(.route.model // "unknown")`"
          + (if .route.effort then " / `\(.route.effort)`" else "" end)
          + ")"
          + (if .outcome then " — `\(.outcome)`" else "" end)
          + "\n\n"
          + ((.feedback // .report // "(no feedback)") | tostring)
          + "\n"
        ] | join("")
      )
    + (if ((.value.human_review_reasons // []) | length) > 0 then
        "\n## Human-review reasons\n" + ([.value.human_review_reasons[] | "- \(.)\n"] | join(""))
       else "" end)
    + (if ((.value.failures // []) | length) > 0 then
        "\n## Failures\n" + ([.value.failures[] | "- `\(.role // "unknown")` (`\(.route.model // "unknown")`): `\(.code // "FAILED")` — \(.message // "")\n"] | join(""))
       else "" end)
  ' "$out/result.raw.json" > "$md_tmp" 2>/dev/null || [ ! -s "$md_tmp" ]; then
    parsed_ok=0
    printf '# Counter-review (%s)\n\n**OK:** false · **Exit:** %s\n\nNo parseable review output was produced; inspect `%s/result.raw.json`.\n' "$stage" "$code" "$out" > "$md_tmp"
  fi

  if [ -d "$md_target" ] || ! mkdir -p "$(dirname "$md_target")" || ! mv -f -- "$md_tmp" "$md_target"; then
    rm -f "$md_tmp"
    echo "counter-review: cannot write $md_target" >&2
    exit 2
  fi

  if [ "$parsed_ok" -eq 1 ]; then
    jq --arg review_md "$md_target" --argjson code "$code" '{
      ok,
      exit: $code,
      review_md: $review_md,
      error,
      failures: (.value.failures // []),
      human_review_reasons: (.value.human_review_reasons // []),
      reports: [(.value.reports // [])[] | {role, route, outcome, usage}]
    }' "$out/result.raw.json" > "$out/result.json" 2>/dev/null && rm -f "$out/result.raw.json"
  else
    jq -n --arg review_md "$md_target" --argjson code "$code" '{
      ok: false,
      exit: $code,
      review_md: $review_md,
      error: null,
      failures: [],
      human_review_reasons: [],
      reports: []
    }' > "$out/result.json"
  fi

  echo "$code" > "$out/exit"
  echo "counter-review $stage${roles:+ ($roles)}: exit $code, ok=$(jq -r '.ok' "$out/result.json" 2>/dev/null), $(jq -r '[.failures[]?.role] | length' "$out/result.json" 2>/dev/null) failed roles, $(jq -r '.human_review_reasons | length? // 0' "$out/result.json" 2>/dev/null) human-review reasons, wrote $md_target"
  exit "$code"
}

main "$@"; exit
