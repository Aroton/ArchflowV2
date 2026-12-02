#!/bin/bash
# Install the verified ArchFlow bundle, the archflow-local launcher, and the shared skills, and
# remove what earlier installs left for the retired MCP server wherever it is provably ArchFlow's.

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SKILLS_SOURCE_DIR="$SCRIPT_DIR/skills"
PLAN_RESOURCE_DIR="$SCRIPT_DIR/skill-resources/arch-plan"
CLAUDE_TARGET_DIR="$HOME/.claude/skills"
CODEX_TARGET_DIR="$HOME/.agents/skills"
ANTIGRAVITY_TARGET_DIR="$HOME/.gemini/config/skills"
ARCHFLOW_ROOT="${ARCHFLOW_HOME:-$HOME/.archflow}"
ARCHFLOW_BIN_DIR="${ARCHFLOW_BIN:-$HOME/.local/bin}"
BUNDLE_DIR="$ARCHFLOW_ROOT/bundle"
# Skills earlier releases installed and this one no longer ships.
RETIRED_SKILLS=(
  archflow-phase
  archflow-prd
  archflow-design
  archflow-phase-design
  archflow-phase-impl
  archflow-status
  archflow-upgrade
  archflow-simple
)

install_claude=true
install_codex=true
install_antigravity=true

case "${1:-}" in
  "") ;;
  --claude) install_codex=false; install_antigravity=false ;;
  --codex) install_claude=false; install_antigravity=false ;;
  --antigravity|--agy) install_claude=false; install_codex=false ;;
  --help|-h)
    echo "Usage: ./install.sh [--claude|--codex|--antigravity|--agy]"
    exit 0
    ;;
  *)
    echo "Unknown option: $1" >&2
    echo "Usage: ./install.sh [--claude|--codex|--antigravity|--agy]" >&2
    exit 1
    ;;
esac

if [ "$#" -gt 1 ]; then
  echo "Unexpected extra arguments: $*" >&2
  echo "Usage: ./install.sh [--claude|--codex|--antigravity|--agy]" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "ArchFlow requires Node $(node -p 'require(process.argv[1]).engines.node' "$SCRIPT_DIR/package.json" 2>/dev/null || echo '^24.15.0'); node was not found on PATH." >&2
  exit 1
fi

node -e '
const { readFileSync } = require("node:fs");
const packagePath = process.argv[1];
const required = JSON.parse(readFileSync(packagePath, "utf8")).engines.node;
const observed = process.versions.node;
const match = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(required);
const actual = /^(\d+)\.(\d+)\.(\d+)/.exec(observed);
if (!match || !actual) {
  console.error(`Unable to compare Node ${observed} with required range ${required}.`);
  process.exit(1);
}
const minimum = match.slice(1).map(Number);
const version = actual.slice(1).map(Number);
const supported = version[0] === minimum[0] && (
  version[1] > minimum[1] ||
  (version[1] === minimum[1] && version[2] >= minimum[2])
);
if (!supported) {
  console.error(`ArchFlow requires Node ${required}; observed ${observed}.`);
  process.exit(1);
}
' "$SCRIPT_DIR/package.json"

verify_payload() {
  node -e '
const { createHash } = require("node:crypto");
const { readFileSync, statSync } = require("node:fs");
const { join, resolve, sep } = require("node:path");
const root = resolve(process.argv[1]);
const manifest = JSON.parse(readFileSync(join(root, "dist", "manifest.json"), "utf8"));
const records = [
  ...manifest.artifacts.filter((record) => record.path !== "manifest.json").map((record) => ({ ...record, source: join("dist", record.path) })),
  ...(manifest.runtime_assets ?? []).map((record) => ({ ...record, source: record.path })),
];
if (!Array.isArray(manifest.runtime_assets) || manifest.runtime_assets.length === 0) {
  throw new Error("release manifest has no runtime asset records");
}
for (const record of records) {
  if (typeof record.path !== "string" || typeof record.digest !== "string" || !Number.isSafeInteger(record.size)) {
    throw new Error(`incomplete manifest record for ${String(record.path)}`);
  }
  const target = resolve(root, record.source);
  if (!target.startsWith(`${root}${sep}`)) throw new Error(`manifest path escapes checkout: ${record.path}`);
  const bytes = readFileSync(target);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (statSync(target).size !== record.size || digest !== record.digest) {
    throw new Error(`payload verification failed for ${record.path}`);
  }
}
' "$SCRIPT_DIR"
}

# Copies exactly the runtime assets the verified release manifest lists into the staged bundle.
stage_runtime_assets() {
  node -e '
const { cpSync, mkdirSync, readFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const [root, staging] = process.argv.slice(1);
const manifest = JSON.parse(readFileSync(join(root, "dist", "manifest.json"), "utf8"));
for (const record of manifest.runtime_assets) {
  const target = join(staging, record.path);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(root, record.path), target);
}
' "$SCRIPT_DIR" "$1"
}

# Exits 0 only when $1 is a regular file holding exactly the two-line archflow-mcp launcher
# earlier installers wrote: `#!/bin/sh` and `exec node "<bundle>/dist/archflow-mcp.mjs" "$@"`.
is_installed_mcp_launcher() {
  node -e '
const { lstatSync, readFileSync } = require("node:fs");
const stats = lstatSync(process.argv[1]);
if (!stats.isFile() || stats.size > 4096) process.exit(1);
const launcher = /^#!\/bin\/sh\nexec node "\/[^"\n]*\/dist\/archflow-mcp\.mjs" "\$@"\n$/;
process.exit(launcher.test(readFileSync(process.argv[1], "utf8")) ? 0 : 1);
' "$1"
}

remove_mcp_launcher() {
  local launcher="$ARCHFLOW_BIN_DIR/archflow-mcp"
  [ -e "$launcher" ] || [ -L "$launcher" ] || return 0
  if is_installed_mcp_launcher "$launcher"; then
    rm -f "$launcher"
    echo "Removed the retired archflow-mcp launcher from $ARCHFLOW_BIN_DIR/"
  else
    echo "Kept $launcher: it is not the archflow-mcp launcher an earlier ArchFlow install wrote." >&2
  fi
}

# Prints the `name:` value from the YAML frontmatter of the SKILL.md at $1, or nothing.
skill_name() {
  awk '
    NR == 1 { if ($0 != "---") exit; next }
    /^---[[:space:]]*$/ { exit }
    /^name:/ {
      sub(/^name:[[:space:]]*/, "")
      sub(/[[:space:]]+$/, "")
      gsub(/^["\047]|["\047]$/, "")
      print
      exit
    }
  ' "$1"
}

# Removes a retired skill directory only when its SKILL.md names that skill, so a directory a
# person owns under the same name in a shared skills location is kept. A symbolic link is never
# removed or followed.
remove_retired_skills() {
  local target_dir="$1"
  local skill skill_dir name
  local removed=()
  for skill in "${RETIRED_SKILLS[@]}"; do
    skill_dir="$target_dir/$skill"
    [ -e "$skill_dir" ] || [ -L "$skill_dir" ] || continue
    if [ -L "$skill_dir" ]; then
      echo "Kept $skill_dir: it is a symbolic link, so the installer does not remove it or anything it points to." >&2
    elif [ ! -d "$skill_dir" ]; then
      echo "Kept $skill_dir: it is not a directory, so it is not the retired ArchFlow skill $skill." >&2
    elif [ -L "$skill_dir/SKILL.md" ] || [ ! -f "$skill_dir/SKILL.md" ]; then
      echo "Kept $skill_dir: it holds files but no SKILL.md naming the retired ArchFlow skill $skill, so they are not provably ArchFlow's." >&2
    else
      name="$(skill_name "$skill_dir/SKILL.md")"
      if [ "$name" = "$skill" ]; then
        rm -rf "${skill_dir:?}"
        removed+=("$skill")
      elif [ -z "$name" ]; then
        echo "Kept $skill_dir: its SKILL.md has no name:, so it is not provably the retired ArchFlow skill $skill." >&2
      else
        echo "Kept $skill_dir: its SKILL.md names \"$name\", not the retired ArchFlow skill $skill." >&2
      fi
    fi
  done
  if [ "${#removed[@]}" -gt 0 ]; then
    echo "Removed retired ArchFlow skills from $target_dir/: ${removed[*]}"
  fi
}

# Prints the first entry that blocks writing a regular file at $2 under the skills root $1.
blocked_skill_component() {
  local target_dir="$1"
  local rest="$2"
  local prefix=""
  while [ "${rest#*/}" != "$rest" ]; do
    prefix="${prefix:+$prefix/}${rest%%/*}"
    rest="${rest#*/}"
    if [ -L "$target_dir/$prefix" ] || { [ -e "$target_dir/$prefix" ] && [ ! -d "$target_dir/$prefix" ]; }; then
      printf '%s\n' "$target_dir/$prefix"
      return
    fi
  done
  if [ -L "$target_dir/$2" ] || { [ -e "$target_dir/$2" ] && [ ! -f "$target_dir/$2" ]; }; then
    printf '%s\n' "$target_dir/$2"
  fi
}

# Removes the now-empty directories above a pruned skill file, stopping at the skills root.
remove_empty_parents() {
  local target_dir="$1"
  local parent
  parent="$(dirname "$2")"
  while [ "$parent" != "." ] && [ "$parent" != "/" ]; do
    rmdir "$target_dir/$parent" 2>/dev/null || break
    parent="$(dirname "$parent")"
  done
}

# Exact shipped bytes for paths relocated out of an earlier install.
pristine_legacy_plan_file() {
  local expected
  case "$1" in
    archflow-run/scripts/cleanup.sh) expected=5b0c5d504cf429492a3e2ce26a3699d672c01a87372288f09d5819ad95021973 ;;
    archflow-run/templates/DEFERRED.md) expected=2664f196f304025f46f0e8f4e99e978ac9ee1a50ee837b9922802e4ee0dcafb9 ;;
    archflow-run/templates/HISTORY.md) expected=f80d38f2346e4bac7d4429e58ceb3aa22fd104b8df02e277f17e12c367743279 ;;
    archflow-run/templates/MILESTONE.md) expected=1acdb450a3dd19f74596283cd1738db1f78a431c6244756fe199a1e43763d64d ;;
    archflow-run/templates/PLAN.md) expected=b036f05bbe72b6c9a04e990d53cf8a884903133065a8de0fc85fdf72f96f71b3 ;;
    archflow-run/templates/PROGRESS.md) expected=4f02509d7df405126d0914d27f3e6a5a1daa97652c969667efc7a18c523a893d ;;
    archflow-run/templates/agents/implementer.md) expected=e3332c601c257215eced4cd147241772a41a2d4204a354fc5849c6656fcd571f ;;
    archflow-run/templates/agents/reviewer.md) expected=cb46e976bade9228c2061efc163dceb7d03625a663385f7a94e74c912cc8705f ;;
    arch-plan-t3/SKILL.md) expected=9efb6bc6331a7db06c21690250e10cee29e2a0cc6104e5dc3aecb2febc16985c ;;
    arch-plan-t3/T3.md) expected=729960000a1c826835e7670f5e7ae0c62066e044d6b847342674e0afa336fe79 ;;
    arch-plan-t3/scripts/policy.py) expected=49b7643a80992b264ebf40a0676135e186d9979c0d725ab75cdf646dbc248f6e ;;
    arch-plan-t3/shared/HANDOFF.md) expected=a08694497850fb52bee8f60799362b85dc5e5b0da6bb56ae0c10e9389aa8da9a ;;
    arch-plan-t3/shared/REVIEW.md) expected=5755b632894d3416b23a64eac74324908bbf9907e528c8b6b94c50b47b612466 ;;
    arch-plan-t3/shared/WORKTREES.md) expected=cadc737b31fe0935762ca45ce7ada3e7460691f715056cef0b72d59ab4d5262c ;;
    arch-plan-t3/shared/scripts/cleanup.sh) expected=5d6c64ebb63f273af83e50b9464fcf57347fcc3706aaa329e671311932f232ea ;;
    arch-plan-t3/shared/templates/.gitignore) expected=360f5ca222afe3d844341b11b4e99099bfa15f2e62f5b289d42cbcfbd846001a ;;
    arch-plan-t3/shared/templates/DEFERRED.md) expected=2664f196f304025f46f0e8f4e99e978ac9ee1a50ee837b9922802e4ee0dcafb9 ;;
    arch-plan-t3/shared/templates/HISTORY.md) expected=f80d38f2346e4bac7d4429e58ceb3aa22fd104b8df02e277f17e12c367743279 ;;
    arch-plan-t3/shared/templates/MILESTONE.md) expected=1acdb450a3dd19f74596283cd1738db1f78a431c6244756fe199a1e43763d64d ;;
    arch-plan-t3/shared/templates/PLAN.md) expected=15f33ddba8bcff6d95ac3c7fc295ddd8ccd5cb866e383091391c5d9a7fc6926a ;;
    arch-plan-t3/shared/templates/PROGRESS.md) expected=470ac90296a24e2e86bf98877687c12b23ac2764b080fae4b7a9c904ac733047 ;;
    arch-plan-t3/shared/templates/agents/implementer.md) expected=e3332c601c257215eced4cd147241772a41a2d4204a354fc5849c6656fcd571f ;;
    arch-plan-t3/shared/templates/agents/reviewer.md) expected=cb46e976bade9228c2061efc163dceb7d03625a663385f7a94e74c912cc8705f ;;
    *) return 1 ;;
  esac
  [ "$(node -p 'require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")' "$2")" = "$expected" ]
}

# Earlier versions of `archflow-local init` registered the MCP server for Antigravity in this
# machine-global file. Remove that `archflow` entry only when its command is the archflow-mcp
# launcher; keep every other server and setting, and leave a symlinked or unreadable file alone.
remove_antigravity_registration() {
  node -e '
const { closeSync, fchmodSync, fsyncSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } = require("node:fs");
const { basename, dirname, join } = require("node:path");
const path = process.argv[1];
const manual = "Remove its \"archflow\" MCP server entry by hand if it runs archflow-mcp.";
const leave = (reason) => {
  console.error(`Left ${path} alone: ${reason}. ${manual}`);
  process.exit(0);
};
let temporary;
let command;
try {
  let stats;
  try {
    stats = lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") process.exit(0);
    throw error;
  }
  if (stats.isSymbolicLink()) leave("it is a symbolic link");
  if (!stats.isFile()) leave("it is not a regular file");
  const source = readFileSync(path, "utf8");
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    leave("it is not valid JSON");
  }
  const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isRecord(parsed) || !isRecord(parsed.mcpServers) || !Object.hasOwn(parsed.mcpServers, "archflow")) process.exit(0);
  const entry = parsed.mcpServers.archflow;
  command = isRecord(entry) && typeof entry.command === "string" ? entry.command : undefined;
  if (command === undefined || basename(command) !== "archflow-mcp") {
    console.error(`Kept the "archflow" MCP server entry in ${path}: its command is not the archflow-mcp launcher ArchFlow registered.`);
    process.exit(0);
  }
  delete parsed.mcpServers.archflow;
  const candidate = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  const descriptor = openSync(candidate, "wx", stats.mode & 0o777);
  temporary = candidate;
  fchmodSync(descriptor, stats.mode & 0o777);
  writeSync(descriptor, `${JSON.stringify(parsed, null, 2)}\n`);
  fsyncSync(descriptor);
  closeSync(descriptor);
  renameSync(temporary, path);
  temporary = undefined;
} catch (error) {
  // Any failure leaves the config as it was; only a temporary file this run created is removed.
  if (temporary !== undefined) {
    try { unlinkSync(temporary); } catch {}
  }
  leave(error instanceof Error ? error.message : String(error));
}
console.log(`Removed the retired "archflow" MCP server entry (command ${command}) from ${path}; its other servers and settings were kept.`);
' "$HOME/.gemini/config/mcp_config.json"
}

install_skills() {
  local target_dir="$1"
  local owner_manifest="$target_dir/.archflow-installed"
  local next_manifest installed_manifest block skill relative source destination
  local kept_blocks=""
  local skipped_blocks=""
  local old_t3_entry="arch-plan-t3/SKILL.md"
  local keep_old_t3=false
  if [ -L "$owner_manifest" ]; then
    echo "Kept $owner_manifest: it is a symbolic link. Skipped updating these skills." >&2
    return 0
  fi
  next_manifest="$(mktemp)"
  installed_manifest="$(mktemp)"
  (
    cd "$SKILLS_SOURCE_DIR"
    find . \( -path './archflow-run/shared' -o -path './archflow-plan-t3/shared' -o -path './archflow-compact/shared' \) -prune -o -type f -print | sed 's#^./##'
    cd "$PLAN_RESOURCE_DIR"
    for skill in archflow-run archflow-plan-t3 archflow-compact; do
      find . -type f -print | sed "s#^./#$skill/shared/#"
    done
  ) > "$next_manifest"
  LC_ALL=C sort -u -o "$next_manifest" "$next_manifest"
  mkdir -p "$target_dir"
  if [ -f "$owner_manifest" ]; then
    # An entrypoint that stays discoverable still needs its original procedure and helpers.
    if [ ! -L "$target_dir/arch-plan-t3" ] &&
       { [ -L "$target_dir/$old_t3_entry" ] ||
         { [ -f "$target_dir/$old_t3_entry" ] &&
           { ! grep -Fqx -- "$old_t3_entry" "$owner_manifest" ||
             ! pristine_legacy_plan_file "$old_t3_entry" "$target_dir/$old_t3_entry"; }; }; }; then
      keep_old_t3=true
      echo "Kept the former T3 skill at $target_dir/arch-plan-t3 and its supporting files because its entrypoint is customized, unowned, or a symbolic link." >&2
    fi
    while IFS= read -r owned_path; do
      [ -n "$owned_path" ] || continue
      case "$owned_path" in
        /*|../*|*/../*|*/..) echo "Invalid owned skill path: $owned_path" >&2; rm -f "$next_manifest" "$installed_manifest"; exit 1 ;;
      esac
      if [ "$keep_old_t3" = true ] && [[ "$owned_path" == arch-plan-t3/* ]]; then
        continue
      fi
      if ! grep -Fqx "$owned_path" "$next_manifest"; then
        block="$(blocked_skill_component "$target_dir" "$owned_path")"
        if [ -n "$block" ]; then
          case "$kept_blocks" in
            *"|$block|"*) ;;
            *)
              kept_blocks="$kept_blocks|$block|"
              if [ -L "$block" ]; then
                echo "Kept the files an earlier install put under $block: it is a symbolic link, so the installer does not remove anything through it." >&2
              else
                echo "Kept $block: its file type blocks pruning the old skill path $owned_path." >&2
              fi
              ;;
          esac
          continue
        fi
        destination="$target_dir/$owned_path"
        case "$owned_path" in
          archflow-run/templates/*|archflow-run/scripts/cleanup.sh|arch-plan-t3/*)
            if [ -f "$destination" ] && ! pristine_legacy_plan_file "$owned_path" "$destination"; then
              echo "Kept $destination: it differs from the old shipped file." >&2
              continue
            fi
            ;;
        esac
        rm -f "$destination"
        remove_empty_parents "$target_dir" "$owned_path"
      fi
    done < "$owner_manifest"
  fi
  remove_retired_skills "$target_dir"
  while IFS= read -r relative; do
    destination="$target_dir/$relative"
    block="$(blocked_skill_component "$target_dir" "$relative")"
    if [ -n "$block" ]; then
      case "$skipped_blocks" in
        *"|$block|"*) ;;
        *)
          skipped_blocks="$skipped_blocks|$block|"
          skill="${relative%%/*}"
          if [ ! -L "$block" ]; then
            echo "Kept $block: its file type blocks installing $relative." >&2
          elif [ "$block" = "$target_dir/$skill" ]; then
            echo "Skipped installing $skill into $block: it is a symbolic link, so the installer does not write through it. Replace it with a directory to install this skill." >&2
          else
            echo "Kept $block: it is a symbolic link, so the installer does not write through it." >&2
          fi
          ;;
      esac
      continue
    fi
    case "$relative" in
      archflow-run/shared/*|archflow-plan-t3/shared/*|archflow-compact/shared/*) source="$PLAN_RESOURCE_DIR/${relative#*/shared/}" ;;
      *) source="$SKILLS_SOURCE_DIR/$relative" ;;
    esac
    if [ -f "$destination" ] && ! cmp -s "$source" "$destination" &&
      { [ ! -f "$owner_manifest" ] || ! grep -Fqx -- "$relative" "$owner_manifest"; }; then
      echo "Kept $destination: the existing skill file is not owned by this installer." >&2
      continue
    fi
    mkdir -p "$(dirname "$destination")"
    cp -p "$source" "$destination"
    printf '%s\n' "$relative" >> "$installed_manifest"
  done < "$next_manifest"
  mv "$installed_manifest" "$owner_manifest"
  rm -f "$next_manifest"
}

if [ ! -d "$PLAN_RESOURCE_DIR" ]; then
  echo "Missing shared plan resources: $PLAN_RESOURCE_DIR" >&2
  exit 1
fi
verify_payload

mkdir -p "$ARCHFLOW_ROOT"
staging_dir="$(mktemp -d "$ARCHFLOW_ROOT/.bundle.new.XXXXXX")"
cp -R "$SCRIPT_DIR/dist" "$staging_dir/dist"
stage_runtime_assets "$staging_dir"
if [ -e "$BUNDLE_DIR" ]; then
  rm -rf "$BUNDLE_DIR"
fi
mv "$staging_dir" "$BUNDLE_DIR"

mkdir -p "$ARCHFLOW_BIN_DIR"
resolved_bundle_dir="$(cd "$BUNDLE_DIR" && pwd)"
for executable in archflow-local; do
  launcher="$ARCHFLOW_BIN_DIR/$executable"
  printf '#!/bin/sh\nexec node "%s/dist/%s.mjs" "$@"\n' "$resolved_bundle_dir" "$executable" > "$launcher"
  chmod 755 "$launcher"
done
remove_mcp_launcher

case ":$PATH:" in
  *:"$ARCHFLOW_BIN_DIR":*) ;;
  *)
    echo "The ArchFlow launcher was installed, but $ARCHFLOW_BIN_DIR is not on PATH." >&2
    printf "Add this line to your shell profile, open a new terminal, and re-run the installer:\nexport PATH=\"%s:\$PATH\"\n" "$ARCHFLOW_BIN_DIR" >&2
    exit 1
    ;;
esac

if [ "$install_claude" = true ]; then
  install_skills "$CLAUDE_TARGET_DIR"
  echo "ArchFlow Claude Code skills installed to $CLAUDE_TARGET_DIR/"
fi

if [ "$install_codex" = true ]; then
  install_skills "$CODEX_TARGET_DIR"
  echo "ArchFlow Codex skills installed to $CODEX_TARGET_DIR/"
fi

if [ "$install_antigravity" = true ]; then
  install_skills "$ANTIGRAVITY_TARGET_DIR"
  echo "ArchFlow Antigravity skills installed to $ANTIGRAVITY_TARGET_DIR/"
  remove_antigravity_registration
fi

echo "ArchFlow bundle installed to $BUNDLE_DIR/"
echo "ArchFlow launcher installed to $ARCHFLOW_BIN_DIR/archflow-local"
echo ""
if [ "$install_claude" = true ]; then
  echo "Claude Code: /archflow-init, /archflow-constitution, /archflow-explore, /archflow-counter-review, /archflow-compact, /archflow-run"
fi
if [ "$install_codex" = true ]; then
  echo 'Codex: $archflow-init, $archflow-constitution, $archflow-explore, $archflow-counter-review, $archflow-compact'
  echo 'T3 Code: $archflow-plan-t3'
  echo "Restart Codex if the skills do not appear immediately."
fi
if [ "$install_antigravity" = true ]; then
  echo "Antigravity: /archflow-init, /archflow-constitution, /archflow-explore, /archflow-counter-review, /archflow-compact"
fi
