#!/bin/sh
# Tests for src/claude-instances.sh (macOS / Linux / Git Bash).
#
# Every test runs the real script in a throwaway HOME, with a fake 'claude'
# first on PATH that prints the environment it was started with. Nothing
# outside the temporary folder is read or written.
#
# Usage: sh tests/claude-instances.test.sh
#        TEST_SHELL=bash sh tests/claude-instances.test.sh   (run the CLI with another shell)

# Literal '$...' strings are expected values here, not expansions.
# shellcheck disable=SC2016

set -u

ROOT=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
CLI="$ROOT/src/claude-instances.sh"
CLI_SHELL=${TEST_SHELL:-sh}
BASE_PATH=$PATH

passed=0
failed=0
failed_names=""

# ---- harness ---------------------------------------------------------------

setup() {
    T=$(mktemp -d)
    HOME="$T/home"
    BIN="$T/bin"
    CLAUDE_INSTANCE_BIN=$BIN
    export HOME CLAUDE_INSTANCE_BIN
    unset CLAUDE_INSTANCES_DIR CLAUDE_CONFIG_DIR CLAUDE_INSTANCE
    IDIR="$HOME/.claude-instances"
    mkdir -p "$HOME" "$T/fakebin"
    cat >"$T/fakebin/claude" <<'EOF'
#!/bin/sh
printf 'CLAUDE_CONFIG_DIR=%s\n' "${CLAUDE_CONFIG_DIR-<unset>}"
printf 'CLAUDE_INSTANCE=%s\n' "${CLAUDE_INSTANCE-<unset>}"
printf 'ARGS=%s\n' "$*"
EOF
    chmod +x "$T/fakebin/claude"
    PATH="$T/fakebin:$BIN:$BASE_PATH"
    export PATH
}

teardown() {
    PATH=$BASE_PATH
    export PATH
    rm -rf "$T"
}

# cli <args...>: runs the CLI; sets $out, $err and $status.
cli() {
    out=$("$CLI_SHELL" "$CLI" "$@" 2>"$T/stderr")
    status=$?
    err=$(cat "$T/stderr")
}

# cli_input <stdin text> <args...>: like cli, answering a confirmation prompt.
cli_input() {
    input=$1
    shift
    out=$(printf '%s\n' "$input" | "$CLI_SHELL" "$CLI" "$@" 2>"$T/stderr")
    status=$?
    err=$(cat "$T/stderr")
}

fail() {
    printf '      %s\n' "$*"
    test_failed=1
}

assert_status() {
    [ "$status" -eq "$1" ] || fail "expected exit code $1, got $status (stderr: $err)"
}
assert_ok() { assert_status 0; }
assert_fails() { assert_status 1; }

assert_contains() { # assert_contains <text> <expected part>
    case "$1" in
        *"$2"*) ;;
        *) fail "expected '$2' in: $1" ;;
    esac
}

assert_not_contains() {
    case "$1" in
        *"$2"*) fail "did not expect '$2' in: $1" ;;
    esac
}

assert_file() { [ -f "$1" ] || fail "missing file $1"; }
assert_no_file() { [ ! -e "$1" ] || fail "should not exist: $1"; }
assert_dir() { [ -d "$1" ] || fail "missing folder $1"; }
assert_no_dir() { [ ! -e "$1" ] || fail "should not exist: $1"; }

it() { # it <description> <test function>
    test_failed=0
    setup
    "$2"
    teardown
    if [ "$test_failed" -eq 0 ]; then
        passed=$((passed + 1))
        printf 'ok    %s\n' "$1"
    else
        failed=$((failed + 1))
        failed_names="$failed_names
  - $1"
        printf 'FAIL  %s\n' "$1"
    fi
}

# ---- tests: basics -----------------------------------------------------------

t_version() {
    cli version
    assert_ok
    sh_version=$(sed -n "s/^VERSION=//p" "$CLI")
    ps_version=$(sed -n "s/^\$Version *= *'\(.*\)'.*/\1/p" "$ROOT/src/claude-instances.ps1")
    assert_contains "$out" "claude-instances $sh_version"
    [ "$sh_version" = "$ps_version" ] || fail "version differs: sh $sh_version, ps1 $ps_version"
}

t_help() {
    cli help
    assert_ok
    assert_contains "$out" "Usage:"
    cli
    assert_ok
    assert_contains "$out" "Usage:"
}

t_unknown_command() {
    cli frobnicate
    assert_fails
    assert_contains "$err" "unknown command 'frobnicate'"
}

# ---- tests: create ---------------------------------------------------------

t_create() {
    cli create work
    assert_ok
    assert_contains "$out" "Created instance 'work'"
    assert_file "$BIN/claude-work"
    [ -x "$BIN/claude-work" ] || fail "launcher is not executable"
    grep -qx '# claude-instance-managed' "$BIN/claude-work" || fail "launcher has no marker"
    assert_dir "$IDIR/work"
    [ "$(cat "$IDIR/work/.claude-instance")" = work ] || fail "config folder is not tagged"
    assert_file "$IDIR/work/settings.json"
    grep -q '"echo claude-work"' "$IDIR/work/settings.json" || fail "status line badge missing"
    grep -q '"Claude Code instance: work"' "$IDIR/work/settings.json" || fail "announcement badge missing"
}

t_launcher_runs_claude() {
    cli create work
    out=$(sh "$BIN/claude-work" -c --model opus)
    assert_contains "$out" "CLAUDE_CONFIG_DIR=$IDIR/work"
    assert_contains "$out" "CLAUDE_INSTANCE=work"
    assert_contains "$out" "ARGS=-c --model opus"
}

t_launcher_uses_home_variable() {
    cli create work
    grep -q 'CLAUDE_CONFIG_DIR="\$HOME/.claude-instances/work"' "$BIN/claude-work" ||
        fail "launcher should refer to the config folder through \$HOME: $(cat "$BIN/claude-work")"
}

t_create_no_badge() {
    cli create work --no-badge
    assert_ok
    assert_no_file "$IDIR/work/settings.json"
}

t_badge_keeps_user_settings() {
    mkdir -p "$IDIR/work"
    printf '{\n  "statusLine": { "type": "command", "command": "my-line" },\n  "model": "opus"\n}\n' >"$IDIR/work/settings.json"
    cli create work
    assert_ok
    s=$(cat "$IDIR/work/settings.json")
    assert_contains "$s" '"my-line"'
    assert_not_contains "$s" '"echo claude-work"'
    assert_contains "$s" '"Claude Code instance: work"'
    assert_contains "$s" '"model": "opus"'
}

t_create_existing() {
    cli create work
    cli create work
    assert_fails
    assert_contains "$err" "already exists"
    cli create work --force
    assert_ok
}

t_create_custom_instances_dir() {
    CLAUDE_INSTANCES_DIR="$T/elsewhere"
    export CLAUDE_INSTANCES_DIR
    cli create work
    assert_ok
    assert_dir "$T/elsewhere/work"
    assert_no_dir "$IDIR/work"
    out=$(sh "$BIN/claude-work")
    assert_contains "$out" "CLAUDE_CONFIG_DIR=$T/elsewhere/work"
}

t_create_without_claude() {
    # A PATH with the usual tools but no 'claude' anywhere on it.
    p=""
    old_ifs=$IFS
    IFS=:
    for d in $BASE_PATH; do
        [ -n "$d" ] && [ ! -e "$d/claude" ] && [ ! -e "$d/claude.exe" ] && p="$p:$d"
    done
    IFS=$old_ifs
    PATH=${p#:}
    out=$("$CLI_SHELL" "$CLI" create work 2>&1)
    status=$?
    PATH="$T/fakebin:$BIN:$BASE_PATH"
    err=$out
    assert_fails
    assert_contains "$out" "claude is not on PATH"
    assert_no_file "$BIN/claude-work"
}

# ---- tests: security: names, unmanaged files, main, logins -----------------

t_rejects_bad_names() {
    for n in '../evil' 'a/b' 'Work' 'a b' 'a;touch x' '$(id)' '.hidden' 'main' 'code' 'instance' 'instances'; do
        cli create "$n"
        [ "$status" -ne 0 ] || fail "name '$n' was accepted"
    done
    for f in "$T"/* "$T"/.[!.]*; do
        case "${f##*/}" in
            home|fakebin|stderr|'*'|'.[!.]*') ;;
            *) fail "created outside the sandbox: $f" ;;
        esac
    done
    assert_no_dir "$BIN"
    assert_no_dir "$IDIR"
}

t_rejects_option_like_names() {
    cli create -rf
    assert_fails
    assert_contains "$err" "unknown option '-rf'"
}

t_create_does_not_replace_foreign_file() {
    mkdir -p "$BIN"
    printf '#!/bin/sh\necho mine\n' >"$BIN/claude-foo"
    cli create foo
    assert_fails
    assert_contains "$err" "was not created by claude-instances"
    [ "$(cat "$BIN/claude-foo")" = "$(printf '#!/bin/sh\necho mine')" ] || fail "foreign file was changed"
}

t_ls_ignores_foreign_files() {
    mkdir -p "$BIN"
    printf '#!/bin/sh\necho mine\n' >"$BIN/claude-foo"
    printf '#!/bin/sh\n# claude-instance-managed\n' >"$BIN/claude-code"
    cli create work
    cli ls -q
    assert_ok
    [ "$out" = work ] || fail "expected only 'work', got: $out"
}

t_rm_refuses_foreign_file() {
    mkdir -p "$BIN"
    printf '#!/bin/sh\necho mine\n' >"$BIN/claude-foo"
    cli rm foo --yes
    assert_fails
    assert_file "$BIN/claude-foo"
}

t_main_is_protected() {
    mkdir -p "$HOME/.claude"
    printf 'keep\n' >"$HOME/.claude/CLAUDE.md"
    cli create main
    assert_fails
    cli rm main --purge --yes
    assert_fails
    assert_contains "$err" "does not remove it"
    cli rename main other
    assert_fails
    assert_contains "$err" "does not rename it"
    cli prune --yes
    assert_ok
    [ "$(cat "$HOME/.claude/CLAUDE.md")" = keep ] || fail "$HOME/.claude was changed"
    assert_no_file "$BIN/claude-main"
}

t_prune_keeps_untagged_folders() {
    mkdir -p "$IDIR/not-ours" "$IDIR/.hidden"
    printf 'data\n' >"$IDIR/not-ours/file"
    cli create work
    cli rm work
    cli prune --yes
    assert_ok
    assert_contains "$out" "Deleted $IDIR/work"
    assert_no_dir "$IDIR/work"
    assert_file "$IDIR/not-ours/file"
    assert_dir "$IDIR/.hidden"
}

t_copy_never_copies_logins() {
    mkdir -p "$HOME/.claude/skills/s1"
    printf 'mine\n' >"$HOME/.claude/CLAUDE.md"
    printf 'skill\n' >"$HOME/.claude/skills/s1/SKILL.md"
    printf '{"claudeAiOauth":{}}\n' >"$HOME/.claude/.credentials.json"
    printf '{}\n' >"$HOME/.claude/history.jsonl"
    printf '{"oauthAccount":{"emailAddress":"me@example.com"}}\n' >"$HOME/.claude.json"
    cli create work --copy-config
    assert_ok
    assert_file "$IDIR/work/CLAUDE.md"
    assert_file "$IDIR/work/skills/s1/SKILL.md"
    assert_no_file "$IDIR/work/.credentials.json"
    assert_no_file "$IDIR/work/history.jsonl"
    assert_no_file "$IDIR/work/.claude.json"
}

t_clone_never_copies_logins() {
    cli create work
    printf '{"claudeAiOauth":{}}\n' >"$IDIR/work/.credentials.json"
    printf '{"oauthAccount":{"emailAddress":"me@example.com"}}\n' >"$IDIR/work/.claude.json"
    printf 'rules\n' >"$IDIR/work/CLAUDE.md"
    cli clone work copy
    assert_ok
    assert_file "$IDIR/copy/CLAUDE.md"
    assert_no_file "$IDIR/copy/.credentials.json"
    assert_no_file "$IDIR/copy/.claude.json"
    grep -q '"echo claude-copy"' "$IDIR/copy/settings.json" || fail "badge was not renamed"
    grep -q '"echo claude-work"' "$IDIR/copy/settings.json" && fail "badge still shows the source"
}

t_clone_missing_source() {
    cli clone nope copy
    assert_fails
    assert_contains "$err" "source config folder not found"
    assert_no_file "$BIN/claude-copy"
}

# ---- tests: ls / inspect / run / env ---------------------------------------

t_ls() {
    printf '{"oauthAccount":{"emailAddress":"main@example.com"}}\n' >"$HOME/.claude.json"
    cli ls
    assert_ok
    assert_contains "$out" "main@example.com"
    assert_contains "$out" "No instances yet"
    cli create work
    printf '{"oauthAccount":{"emailAddress":"work@example.com"}}\n' >"$IDIR/work/.claude.json"
    cli ls
    assert_contains "$out" "claude-work"
    assert_contains "$out" "work@example.com"
    first=$(printf '%s\n' "$out" | sed -n 2p)
    assert_contains "$first" "main"
}

t_ls_all_shows_removed() {
    cli create work
    cli create home
    cli rm home
    cli ls -q
    [ "$out" = work ] || fail "expected 'work', got: $out"
    cli ls -aq
    assert_contains "$out" home
    cli ls -a
    assert_contains "$out" "(removed)"
}

t_inspect_json() {
    cli create work
    printf '{"oauthAccount":{"emailAddress":"work@example.com","organizationName":"Acme \\"Q\\""}}\n' >"$IDIR/work/.claude.json"
    cli inspect work --json
    assert_ok
    assert_contains "$out" '"name": "work"'
    assert_contains "$out" '"command": "claude-work"'
    assert_contains "$out" '"main": false'
    assert_contains "$out" '"account": "work@example.com"'
    if command -v node >/dev/null 2>&1; then
        printf '%s' "$out" | node -e 'JSON.parse(require("fs").readFileSync(0, "utf8"))' 2>/dev/null ||
            fail "inspect --json is not valid JSON: $out"
    fi
    cli inspect main --json
    assert_ok
    assert_contains "$out" '"main": true'
    cli inspect nope
    assert_fails
}

t_run() {
    cli create work
    cli run work -- -p hello
    assert_ok
    assert_contains "$out" "CLAUDE_CONFIG_DIR=$IDIR/work"
    assert_contains "$out" "CLAUDE_INSTANCE=work"
    assert_contains "$out" "ARGS=-p hello"
    CLAUDE_CONFIG_DIR=/somewhere CLAUDE_INSTANCE=x
    export CLAUDE_CONFIG_DIR CLAUDE_INSTANCE
    cli run main -c
    unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE
    assert_ok
    assert_contains "$out" "CLAUDE_CONFIG_DIR=<unset>"
    assert_contains "$out" "CLAUDE_INSTANCE=<unset>"
    cli run nope
    assert_fails
}

t_env() {
    cli create work
    cli env work
    assert_ok
    assert_contains "$out" "export CLAUDE_CONFIG_DIR='$IDIR/work' CLAUDE_INSTANCE='work'"
    cli env main
    assert_contains "$out" "unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE"
    cli env work --unset
    assert_contains "$out" "unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE"
}

# ---- tests: rename / rm / prune --------------------------------------------

t_rename() {
    cli create work
    printf 'rules\n' >"$IDIR/work/CLAUDE.md"
    cli rename work job
    assert_ok
    assert_no_file "$BIN/claude-work"
    assert_no_dir "$IDIR/work"
    assert_file "$BIN/claude-job"
    assert_file "$IDIR/job/CLAUDE.md"
    [ "$(cat "$IDIR/job/.claude-instance")" = job ] || fail "tag was not updated"
    grep -q '"echo claude-job"' "$IDIR/job/settings.json" || fail "badge was not renamed"
    out=$(sh "$BIN/claude-job")
    assert_contains "$out" "CLAUDE_CONFIG_DIR=$IDIR/job"
}

t_rename_onto_existing() {
    cli create work
    cli create job
    cli rename work job
    assert_fails
    assert_contains "$err" "already exists"
    assert_file "$BIN/claude-work"
}

t_rm_keeps_config() {
    cli create work
    cli rm work
    assert_ok
    assert_no_file "$BIN/claude-work"
    assert_dir "$IDIR/work"
    assert_contains "$out" "Kept config folder"
}

t_rm_purge_asks() {
    cli create work
    cli_input nope rm work --purge
    assert_ok
    assert_dir "$IDIR/work"
    cli create work2
    cli_input work2 rm work2 --purge
    assert_ok
    assert_no_dir "$IDIR/work2"
    cli create work3
    cli rm work3 --purge --yes
    assert_ok
    assert_no_dir "$IDIR/work3"
}

t_rm_checks_every_name_first() {
    cli create work
    cli rm work nope --yes
    assert_fails
    assert_file "$BIN/claude-work"
}

t_prune_asks() {
    cli create work
    cli rm work
    cli_input no prune
    assert_fails
    assert_contains "$err" "aborted, nothing deleted"
    assert_dir "$IDIR/work"
    cli_input yes prune
    assert_ok
    assert_no_dir "$IDIR/work"
    cli prune
    assert_contains "$out" "Nothing to prune."
}

# ---- run ---------------------------------------------------------------------

it "version matches the PowerShell script" t_version
it "help is shown with no command" t_help
it "unknown commands fail" t_unknown_command
it "create writes a marked launcher, a tagged folder and the badge" t_create
it "the launcher starts claude with the instance's config" t_launcher_runs_claude
it "the launcher refers to the config folder through \$HOME" t_launcher_uses_home_variable
it "create --no-badge leaves settings.json alone" t_create_no_badge
it "the badge keeps the user's own status line and settings" t_badge_keeps_user_settings
it "create refuses an existing instance unless --force" t_create_existing
it "CLAUDE_INSTANCES_DIR moves the config folders" t_create_custom_instances_dir
it "create fails when claude is not installed" t_create_without_claude
it "security: unsafe and reserved names are refused" t_rejects_bad_names
it "security: option-like names are refused" t_rejects_option_like_names
it "security: create never replaces a launcher it did not write" t_create_does_not_replace_foreign_file
it "security: ls only lists marked launchers with valid names" t_ls_ignores_foreign_files
it "security: rm never removes a launcher it did not write" t_rm_refuses_foreign_file
it "security: main (~/.claude) is never created, renamed or removed" t_main_is_protected
it "security: prune only deletes tagged config folders" t_prune_keeps_untagged_folders
it "security: --copy-config never copies logins or history" t_copy_never_copies_logins
it "security: clone never copies logins or history" t_clone_never_copies_logins
it "clone fails when the source does not exist" t_clone_missing_source
it "ls shows main first and each account" t_ls
it "ls -a shows config folders of removed instances" t_ls_all_shows_removed
it "inspect --json prints valid JSON" t_inspect_json
it "run sets the instance's config; run main unsets it" t_run
it "env prints the export and unset lines" t_env
it "rename moves the launcher, folder, tag and badge" t_rename
it "rename refuses to overwrite another instance" t_rename_onto_existing
it "rm keeps the config folder" t_rm_keeps_config
it "rm --purge asks for the name unless --yes" t_rm_purge_asks
it "rm checks every name before removing any" t_rm_checks_every_name_first
it "prune asks for confirmation unless --yes" t_prune_asks

printf '\n%d passed, %d failed\n' "$passed" "$failed"
if [ "$failed" -gt 0 ]; then
    printf 'Failed:%s\n' "$failed_names"
    exit 1
fi
