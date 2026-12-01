#!/usr/bin/env bash
# Removes one run's working files and commits the removal, so nobody deletes them by hand before a pull request.
#
#   bash cleanup.sh <repository root> <run name> [--dry-run]
#
# Removes the run's registered, released worktrees, review scratch worktrees, run files and generated agents. It then
# makes one local commit holding only those deletions, and never pushes.
#
# It removes only what is provably this run's, and keeps and reports everything else:
#   - an agent file counts only when it is a regular file named <name>-implementer.md, <name>-reviewer.md or
#     <name>-<domain>-<role>.md whose frontmatter `name` equals the file name and whose description carries
#     "Spawned only by the <name> orchestrator". That sentence tells run `foo` domain `bar` from run `foo-bar`;
#   - nothing reached through a symbolic link is touched;
#   - task worktrees must be listed in worktrees.tsv and still clean at the recorded, released commit;
#   - unregistered worktrees and every branch are left alone.
#
# It refuses, removing nothing, while a run or agent file has uncommitted changes: everything it deletes is then in
# git history, and `git revert <commit>` brings it back. --dry-run prints what would happen and changes nothing.
# Exit 0: removed, or nothing to remove. Exit 1: refused, or the commit failed. Exit 2: usage.
#
# Everything runs inside main, called on the last line: bash reads a script as it goes, so a copy still running when an
# install or an edit rewrites this file would otherwise continue at its old position in the new bytes.
set -u

main() {
  usage() { echo "usage: cleanup.sh <repository root> <run name> [--dry-run]"; exit 2; }
  { [ $# -eq 2 ] || [ $# -eq 3 ]; } || usage
  root=$1 name=$2 dry=
  if [ $# -eq 3 ]; then [ "$3" = "--dry-run" ] || usage; dry=1; fi
  [[ $name =~ ^[a-z0-9][a-z0-9-]*$ ]] \
    || { echo "cleanup: \"$name\" is not a run name (lowercase letters, digits and hyphens)"; exit 2; }
  cd "$root" 2> /dev/null || { echo "cleanup: cannot enter $root"; exit 2; }
  top=$(git rev-parse --show-toplevel 2> /dev/null) || { echo "cleanup: $root is not in a git work tree"; exit 2; }
  [ "$top" = "$(pwd -P)" ] || { echo "cleanup: $root is not the repository root, which is $top"; exit 2; }

  run=.archflow/runs/$name
  targets=() kept=() scratch=() others=() released=()
  owns_run=
  worktree_root="$top/$run/worktrees"
  ledger="$run/worktrees.tsv"
  packets="$run/packets"

  if [ -L .archflow ] || [ -L .archflow/runs ] || [ -L "$run" ]; then
    kept+=("$run (reached through a symbolic link)")
  elif [ -d "$run" ]; then
    targets+=("$run")
    owns_run=1
  elif [ -e "$run" ]; then
    kept+=("$run (not a directory)")
  fi

  # Prints the frontmatter: the lines between a first-line `---` and the next one.
  frontmatter() { awk 'NR == 1 { if ($0 !~ /^---[ \t\r]*$/) exit; next } /^---[ \t\r]*$/ { exit } { print }' "$1"; }

  if [ -L .claude ] || [ -L .claude/agents ]; then
    kept+=(".claude/agents (reached through a symbolic link)")
  else
    for file in ".claude/agents/$name-implementer.md" ".claude/agents/$name-reviewer.md" \
                .claude/agents/"$name"-*-implementer.md .claude/agents/"$name"-*-reviewer.md; do
      if [ -L "$file" ]; then kept+=("$file (a symbolic link)"); continue; fi
      [ -e "$file" ] || continue
      if [ ! -f "$file" ]; then kept+=("$file (not a regular file)"); continue; fi
      base=${file##*/} base=${base%.md}
      declared=$(frontmatter "$file" | sed -n 's/^name:[[:space:]]*//p' | head -n 1 | tr -d "\"'\r" | sed 's/[[:space:]]*$//')
      if [ "$declared" != "$base" ]; then
        kept+=("$file (its frontmatter name is not $base)")
      elif ! frontmatter "$file" | grep -qF -- "Spawned only by the $name orchestrator"; then
        kept+=("$file (its description does not say \"Spawned only by the $name orchestrator\")")
      else
        targets+=("$file")
      fi
    done
  fi

  # Use Git's registry, including worktrees created by the host outside the run folder.
  read_worktrees() {
    local line path='' detached='' first=1 parent
    scratch=() others=()
    while IFS= read -r -d '' line; do
      case $line in
        "worktree "*) path=${line#worktree } detached='' ;;
        detached) detached=1 ;;
        "")
          if [ -n "$path" ] && [ -z "$first" ] && [ "$path" != "$top" ]; then
            parent=${path%/*} parent=${parent##*/}
            if [ -n "$owns_run" ] && [ -n "$detached" ] && [ "${path##*/}" = wt ] &&
              [ "${path%/*/*}" = "$worktree_root" ] && [[ $parent =~ ^review\.[A-Za-z0-9]{6}$ ]]
            then scratch+=("$path"); else others+=("$path"); fi
          fi
          first='' path=''
          ;;
      esac
    done < <(git worktree list --porcelain -z)
  }

  listed() {
    local match=$1 entry
    shift
    for entry in "$@"; do [ "$entry" != "$match" ] || return 0; done
    return 1
  }

  physical_worktree() {
    [ ! -L "$1/.git" ] &&
      [ "$(cd -P "$1" 2> /dev/null && pwd -P)" = "$1" ] &&
      [ "$(git -C "$1" rev-parse --show-toplevel 2> /dev/null)" = "$1" ]
  }

  refuse_worktree() {
    echo "cleanup $name: kept the run ledger. $1"
    exit 1
  }

  load_released_worktrees() {
    local row wt expected dirty
    [ ! -L "$ledger" ] || refuse_worktree "Worktree ledger is a symbolic link: $ledger"
    [ -e "$ledger" ] || return 0
    [ -f "$ledger" ] || refuse_worktree "Worktree ledger is not a regular file: $ledger"
    while IFS= read -r row || [ -n "$row" ]; do
      [ -n "$row" ] || continue
      wt=${row%%$'\t'*} expected=${row#*$'\t'}
      if [[ $wt != /* || $row != *$'\t'* || ! $expected =~ ^(pending|[a-f0-9]{40}|[a-f0-9]{64})$ ]]; then
        refuse_worktree "Invalid worktree ledger entry in $ledger"
      fi
      [ "$expected" != pending ] || refuse_worktree "Worktree is still pending: $wt"
      if ! listed "$wt" ${others[@]+"${others[@]}"}; then
        if [ -e "$wt" ] || [ -L "$wt" ]; then
          refuse_worktree "Cannot verify ownership of worktree $wt"
        fi
        continue
      fi
      if [[ $top/ = "$wt/"* ]] || ! physical_worktree "$wt"; then
        refuse_worktree "Worktree is still in use or cannot be verified: $wt"
      fi
      [ "$(git -C "$wt" rev-parse HEAD)" = "$expected" ] ||
        refuse_worktree "Worktree has a different commit than the one released: $wt"
      dirty=$(git -C "$wt" status --porcelain --untracked-files=all --ignored=matching) ||
        refuse_worktree "Cannot check worktree status: $wt"
      [ -z "$dirty" ] || refuse_worktree "Worktree contains local files or changes: $wt"
      if ! listed "$wt" ${released[@]+"${released[@]}"}; then released+=("$wt"); fi
    done < "$ledger"
  }

  report_rest() {
    local item wt branch
    for item in ${kept[@]+"${kept[@]}"}; do echo "kept: $item"; done
    for wt in ${others[@]+"${others[@]}"}; do
      branch=$(git -C "$wt" branch --show-current 2> /dev/null)
      echo "left alone: worktree $wt [${branch:-detached}], $(git -C "$wt" status --porcelain 2> /dev/null | wc -l | tr -d ' ') uncommitted files"
    done
  }

  read_worktrees
  if [ -n "$owns_run" ]; then
    [ ! -L "$packets" ] || refuse_worktree "Packet directory is a symbolic link: $packets"
    if [ -e "$packets" ] && [ ! -d "$packets" ]; then
      refuse_worktree "Packet directory is blocked by a file: $packets"
    fi
    [ ! -L "$worktree_root" ] || refuse_worktree "Worktree directory is a symbolic link: $worktree_root"
    if [ -e "$worktree_root" ] && [ ! -d "$worktree_root" ]; then
      refuse_worktree "Worktree directory is blocked by a file: $worktree_root"
    fi
    load_released_worktrees
    for wt in ${others[@]+"${others[@]}"}; do
      if [[ $wt = "$top/$run/"* ]] && ! listed "$wt" ${released[@]+"${released[@]}"}; then
        refuse_worktree "Unregistered run worktree: $wt"
      fi
    done
    ignored=$(
      set -o pipefail
      git ls-files -z --others --ignored --exclude-standard -- "$run" |
        while IFS= read -r -d '' path; do
          case "$path" in
            "$packets/"*|"$run/worktrees/"*) ;;
            *) printf '%s\n' "$path" ;;
          esac
        done
    ) || refuse_worktree "Cannot check for ignored files in $run"
    if [ -n "$ignored" ]; then
      echo "cleanup $name: kept the run ledger. Ignored files outside run scratch directories:"
      printf '%s\n' "$ignored"
      exit 1
    fi
  fi
  for wt in ${released[@]+"${released[@]}"} ${scratch[@]+"${scratch[@]}"}; do
    physical_worktree "$wt" || refuse_worktree "Cannot verify worktree path: $wt"
    for child in ${others[@]+"${others[@]}"} ${scratch[@]+"${scratch[@]}"}; do
      [[ $child != "$wt/"* ]] || refuse_worktree "Another worktree is nested in $wt: $child"
    done
  done

  if [ ${#targets[@]} -gt 0 ]; then
    dirty=$(git status --porcelain --untracked-files=all -- "${targets[@]}") || exit 1
    if [ -n "$dirty" ]; then
      echo "cleanup $name: refused, nothing was removed. These run files have uncommitted changes; commit or discard them first:"
      printf '%s\n' "$dirty"
      exit 1
    fi
  fi

  if [ ${#targets[@]} -eq 0 ] && [ ${#scratch[@]} -eq 0 ] && [ ${#released[@]} -eq 0 ]; then
    echo "cleanup $name: nothing to remove"
    report_rest
    exit 0
  fi

  if [ -n "$dry" ]; then
    echo "cleanup $name: dry run, nothing was changed"
    for item in ${targets[@]+"${targets[@]}"}; do echo "would remove: $item"; done
    for item in ${released[@]+"${released[@]}"}; do echo "would remove: task worktree $item"; done
    for item in ${scratch[@]+"${scratch[@]}"}; do echo "would remove: scratch worktree $item"; done
    report_rest
    exit 0
  fi

  summary="nothing was tracked, so there is no commit"
  status=0
  for wt in ${released[@]+"${released[@]}"}; do
    git worktree remove "$wt" || refuse_worktree "Git could not remove task worktree $wt"
    echo "removed: task worktree $wt"
  done
  for wt in ${scratch[@]+"${scratch[@]}"}; do
    git worktree remove --force "$wt" || refuse_worktree "Git could not remove scratch worktree $wt"
    rmdir "${wt%/*}" 2> /dev/null
    echo "removed: scratch worktree $wt"
  done
  if [ -n "$owns_run" ] && [ -e "$worktree_root" ]; then
    rmdir "$worktree_root" 2> /dev/null || refuse_worktree "Unaccounted files remain in $worktree_root"
  fi
  if [ ${#targets[@]} -gt 0 ]; then
    git rm -r -q --ignore-unmatch -- "${targets[@]}" || { echo "cleanup $name: git rm failed, nothing was committed"; exit 1; }
    if [ -n "$owns_run" ]; then
      if [ -d "$packets" ]; then rm -rf -- "$packets" || refuse_worktree "Could not remove packet scratch: $packets"; fi
      if [ -d "$run" ] && ! rmdir -- "$run" 2> /dev/null; then
        kept+=("$run (contains remaining files or directories)")
      fi
    fi
    rmdir .archflow/runs 2> /dev/null
    if ! git diff --cached --quiet -- "${targets[@]}"; then
      if git commit -q -m "Remove the $name run's working files" -- "${targets[@]}"; then
        sha=$(git rev-parse --short HEAD)
        summary="commit $sha (undo: git revert $sha)"
      else
        summary="THE COMMIT FAILED: the files are deleted and the deletion is staged, so commit it or restore with git restore --staged --worktree"
        status=1
      fi
    fi
  fi
  echo "cleanup $name: $summary"
  for item in ${targets[@]+"${targets[@]}"}; do echo "removed: $item"; done
  read_worktrees
  report_rest
  exit "$status"
}

main "$@"; exit
