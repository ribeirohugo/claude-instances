#!/bin/sh
# claude-instances: create and manage independent Claude Code instances (macOS / Linux).
#
# Each instance gets its own command (claude-<name>) and its own config folder
# (~/.claude-instances/<name>): separate login, settings, history, MCP servers,
# plugins and memory.

set -eu

VERSION=1.3.0
MARKER=claude-instance-managed
TAG_FILE=.claude-instance
BIN_DIR="${CLAUDE_INSTANCE_BIN:-$HOME/.local/bin}"
MAIN_CFG="$HOME/.claude"
# Claude Code keeps the main config's state file next to the folder, not in it.
MAIN_STATE="$HOME/.claude.json"
# The original Claude Code ('claude', ~/.claude). Listed and inspected like an
# instance, but never created, renamed or removed by this tool.
MAIN_NAME=main
# All instance config folders live here, one per instance.
INSTANCES_DIR="${CLAUDE_INSTANCES_DIR:-$HOME/.claude-instances}"
COPY_ITEMS="CLAUDE.md settings.json keybindings.json skills agents commands"

usage() {
    cat <<EOF
claude-instances $VERSION - manage independent Claude Code instances

Usage:
  claude-instances <command> [options]

Commands:
  create <name>         Create the command 'claude-<name>'
                        (config: ~/.claude-instances/<name>)
      --copy-config       copy CLAUDE.md, settings, keybindings, skills, agents,
                          commands from your main ~/.claude
      --from <name>       copy the same items from another instance instead
      --force             rewrite the launcher if it already exists
      --no-badge          do not show the instance name in Claude Code
  ls                    List instances (the first row, 'main', is your original
                        'claude' with ~/.claude; it is never changed or removed)
      -a, --all           also show config folders left behind by 'rm'
      -q, --quiet         print names only (without 'main')
  run <name> [args]     Start an instance ('main' runs plain claude);
                        extra args go to claude
  inspect <name>        Show details: command, config, account, size, last use
      --json              print as JSON
  rename <old> <new>    Rename an instance (moves its config folder)
  clone <src> <new>     Create <new> with the config of <src> (no login/history)
  rm <name>...          Remove instance commands; config folders are kept unless
      --purge             also delete its config folder (login, history, settings)
      -y, --yes           do not ask for confirmation
  prune                 Delete config folders of removed instances
      -y, --yes           do not ask for confirmation
  env <name>            Print the line that points 'claude' in this shell at
                        an instance, e.g.: eval "\$(claude-instances env work)"
                        ('env main' points it back at ~/.claude)
      -u, --unset         print the line that undoes it
  help | version

Aliases: add/new = create, list/ps = ls, remove = rm, start = run, mv = rename

Names: lowercase letters, digits and dashes, e.g. work, personal, client-a.
Logins and history are never copied. Set CLAUDE_INSTANCES_DIR to keep the
config folders somewhere other than ~/.claude-instances.
EOF
}

die() {
    printf 'claude-instances: %s\n' "$*" >&2
    exit 1
}

valid_name() {
    case "$1" in
        instance|instances|code|"$MAIN_NAME") return 1 ;;
    esac
    printf '%s\n' "$1" | grep -Eqx '[a-z0-9][a-z0-9-]*'
}

check_name() {
    [ -n "${1:-}" ] || die "missing instance name (see: claude-instances help)"
    case "$1" in
        "$MAIN_NAME") die "'$1' is your main Claude Code ('claude', ~/.claude), pick another name" ;;
        instance|instances|code) die "'$1' is reserved, pick another name" ;;
    esac
    valid_name "$1" || die "invalid name '$1': use lowercase letters, digits and dashes"
}

is_main() { [ "$1" = "$MAIN_NAME" ]; }

# The main Claude Code is not managed by this tool: refuse to change it.
check_not_main() { # check_not_main <name> <action>
    ! is_main "$1" || die "'$MAIN_NAME' is your main Claude Code ('claude', ~/.claude); claude-instances does not $2 it"
}

cfg_dir() { printf '%s/%s' "$INSTANCES_DIR" "$1"; }
launcher() { printf '%s/claude-%s' "$BIN_DIR" "$1"; }

# A launcher made by this tool has the marker on a line of its own.
is_managed() {
    [ -f "$1" ] && grep -Eqx "(#|rem) $MARKER" "$1"
}

check_instance() {
    check_name "$1"
    is_managed "$(launcher "$1")" || die "no instance named '$1' (see: claude-instances ls)"
}

confirm() {
    printf '%s ' "$1"
    read -r answer || answer=""
    [ "$answer" = "$2" ]
}

# Marks a config folder as belonging to this tool, so 'prune' never touches
# folders that something else put in ~/.claude-instances.
set_tag() {
    mkdir -p "$(cfg_dir "$1")"
    printf '%s\n' "$1" >"$(cfg_dir "$1")/$TAG_FILE"
}

write_launcher() {
    mkdir -p "$BIN_DIR"
    # Under the home folder the launcher uses $HOME.
    cfg_ref=$(cfg_dir "$1")
    case "$cfg_ref" in
        "$HOME"/*) cfg_ref="\$HOME/${cfg_ref#"$HOME"/}" ;;
    esac
    # 'claude' is resolved from PATH at run time, so the launcher keeps
    # working when Claude Code updates or moves.
    cat >"$(launcher "$1")" <<EOF
#!/bin/sh
# $MARKER
# Claude Code instance '$1'. Manage with: claude-instances
CLAUDE_INSTANCE=$1 CLAUDE_CONFIG_DIR="$cfg_ref" exec claude "\$@"
EOF
    chmod +x "$(launcher "$1")"
}

copy_config() {
    src=$1
    dst=$2
    [ -d "$src" ] || die "source config folder not found: $src"
    mkdir -p "$dst"
    for item in $COPY_ITEMS; do
        [ -e "$src/$item" ] || continue
        cp -R "$src/$item" "$dst/"
        printf '  copied %s\n' "$item"
    done
}

# ---- name badge -------------------------------------------------------------
# Shows the instance name inside Claude Code: in the status line and as a
# message on the startup screen. Written into the instance's settings.json
# only for keys that are not set yet, so a user's own status line is kept.

badge_status() { printf '"statusLine": { "type": "command", "command": "echo claude-%s" }' "$1"; }
badge_notice() { printf '"companyAnnouncements": ["Claude Code instance: %s"]' "$1"; }

add_badge() {
    f="$(cfg_dir "$1")/settings.json"
    mkdir -p "$(cfg_dir "$1")"
    if [ ! -s "$f" ] || [ -z "$(tr -d ' \t\r\n{}' <"$f")" ]; then
        printf '{\n  %s,\n  %s\n}\n' "$(badge_status "$1")" "$(badge_notice "$1")" >"$f"
        printf '  added name badge to %s\n' "$f"
        return 0
    fi
    add=""
    grep -q '"statusLine"' "$f" || add="$add\n  $(badge_status "$1"),"
    grep -q '"companyAnnouncements"' "$f" || add="$add\n  $(badge_notice "$1"),"
    if [ -z "$add" ]; then
        printf '  kept status line and announcements already in %s\n' "$f"
        return 0
    fi
    # Insert the keys right after the first '{' of the file.
    awk -v add="$add" 'done != 1 && sub(/\{/, "{" add) { done = 1 } { print }' "$f" >"$f.tmp" &&
        mv "$f.tmp" "$f"
    printf '  added name badge to %s\n' "$f"
}

# Rewrites a badge written for <old> so it shows <new>; other text is untouched.
move_badge() { # move_badge <old> <new>
    f="$(cfg_dir "$2")/settings.json"
    [ -f "$f" ] || return 0
    sed -e "s/\"echo claude-$1\"/\"echo claude-$2\"/" \
        -e "s/\"Claude Code instance: $1\"/\"Claude Code instance: $2\"/" "$f" >"$f.tmp" &&
        mv "$f.tmp" "$f"
}

# ---- instance details -------------------------------------------------------

json_field() { # json_field <file> <key>
    [ -f "$1" ] || return 0
    grep -o "\"$2\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" "$1" 2>/dev/null |
        head -n 1 | sed 's/.*:[[:space:]]*"\(.*\)"$/\1/'
}

state_file() {
    if is_main "$1"; then printf '%s' "$MAIN_STATE"; else printf '%s/.claude.json' "$(cfg_dir "$1")"; fi
}

last_used() {
    state=$(state_file "$1")
    if [ -f "$state" ]; then
        date -r "$state" '+%Y-%m-%d %H:%M' 2>/dev/null || echo '?'
    else
        echo never
    fi
}

instances() {
    for f in "$BIN_DIR"/claude-*; do
        [ -f "$f" ] || continue
        n=${f##*/claude-}
        valid_name "$n" || continue
        is_managed "$f" || continue
        printf '%s\n' "$n"
    done
}

orphans() {
    for d in "$INSTANCES_DIR"/*; do
        [ -d "$d" ] || continue
        n=${d##*/}
        valid_name "$n" || continue
        [ -f "$d/$TAG_FILE" ] || continue
        [ -e "$(launcher "$n")" ] && continue
        printf '%s\n' "$n"
    done
}

# ---- commands ---------------------------------------------------------------

cmd_create() {
    name=""
    copy_from=""
    force=0
    badge=1
    while [ $# -gt 0 ]; do
        case "$1" in
            --copy-config) copy_from=main ;;
            --from)
                shift
                [ $# -gt 0 ] || die "--from needs an instance name"
                copy_from=$1
                ;;
            -f|--force) force=1 ;;
            --no-badge) badge=0 ;;
            -h|--help) usage; exit 0 ;;
            -*) die "unknown option '$1'" ;;
            *)
                [ -z "$name" ] || die "unexpected argument '$1'"
                name=$1
                ;;
        esac
        shift
    done
    check_name "$name"

    command -v claude >/dev/null 2>&1 || die "claude is not on PATH. Install Claude Code first."

    l=$(launcher "$name")
    if [ -e "$l" ] && [ "$force" -eq 0 ]; then
        if is_managed "$l"; then
            die "instance '$name' already exists (use --force to rewrite its launcher)"
        fi
        die "$l already exists and was not created by claude-instances (use --force to replace it)"
    fi

    src=""
    if [ -n "$copy_from" ]; then
        if [ "$copy_from" = main ]; then
            src=$MAIN_CFG
        else
            check_name "$copy_from"
            src=$(cfg_dir "$copy_from")
        fi
        [ -d "$src" ] || die "source config folder not found: $src"
    fi

    write_launcher "$name"
    set_tag "$name"
    cfg=$(cfg_dir "$name")

    printf "Created instance '%s'\n" "$name"
    printf '  command: claude-%s\n' "$name"
    printf '  config:  %s\n' "$cfg"

    if [ -n "$src" ]; then
        printf 'Copying config from %s\n' "$src"
        copy_config "$src" "$cfg"
        [ "$copy_from" = main ] || move_badge "$copy_from" "$name"
    fi
    [ "$badge" -eq 0 ] || add_badge "$name"

    case ":$PATH:" in
        *":$BIN_DIR:"*) ;;
        *) printf "\nWarning: %s is not on your PATH, so 'claude-%s' will not be found.\n" "$BIN_DIR" "$name" ;;
    esac
    printf "\nRun 'claude-%s' (or: claude-instances run %s). It will ask you to log in.\n" "$name" "$name"
}

cmd_clone() {
    [ $# -ge 2 ] || die "usage: claude-instances clone <src> <new>"
    src_name=$1
    new_name=$2
    shift 2
    cmd_create "$new_name" --from "$src_name" "$@"
}

print_row() { # print_row <name> <command> [config]
    acct=$(json_field "$(state_file "$1")" emailAddress)
    printf '%-14s %-20s %-30s %-17s %s\n' "$1" "$2" "${acct:--}" "$(last_used "$1")" "${3:-$(cfg_dir "$1")}"
}

cmd_list() {
    all=0
    quiet=0
    while [ $# -gt 0 ]; do
        case "$1" in
            -a|--all) all=1 ;;
            -q|--quiet) quiet=1 ;;
            -aq|-qa) all=1; quiet=1 ;;
            -h|--help) usage; exit 0 ;;
            *) die "unknown option '$1'" ;;
        esac
        shift
    done
    names=$(instances)
    lost=""
    [ "$all" -eq 0 ] || lost=$(orphans)

    if [ "$quiet" -eq 1 ]; then
        [ -z "$names" ] || printf '%s\n' "$names"
        [ -z "$lost" ] || printf '%s\n' "$lost"
        return 0
    fi
    printf '%-14s %-20s %-30s %-17s %s\n' NAME COMMAND ACCOUNT 'LAST USED' CONFIG
    print_row "$MAIN_NAME" claude "$MAIN_CFG"
    for n in $names; do print_row "$n" "claude-$n"; done
    for n in $lost; do print_row "$n" "(removed)"; done
    if [ -z "$names" ] && [ -z "$lost" ]; then
        printf '\nNo instances yet. Create one with: claude-instances create <name>\n'
    fi
}

cmd_run() {
    [ $# -ge 1 ] || die "usage: claude-instances run <name> [claude args...]"
    name=$1
    shift
    [ "${1:-}" != "--" ] || shift
    if is_main "$name"; then
        # Unset rather than pointed at ~/.claude: with CLAUDE_CONFIG_DIR set,
        # Claude Code looks for its state file in another place.
        unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE
        exec claude "$@"
    fi
    check_instance "$name"
    CLAUDE_CONFIG_DIR=$(cfg_dir "$name")
    CLAUDE_INSTANCE=$name
    export CLAUDE_CONFIG_DIR CLAUDE_INSTANCE
    exec claude "$@"
}

json_str() {
    if [ -z "$1" ]; then printf 'null'; return; fi
    printf '"%s"' "$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"
}

cmd_inspect() {
    name=""
    json=0
    while [ $# -gt 0 ]; do
        case "$1" in
            --json) json=1 ;;
            -h|--help) usage; exit 0 ;;
            -*) die "unknown option '$1'" ;;
            *)
                [ -z "$name" ] || die "unexpected argument '$1'"
                name=$1
                ;;
        esac
        shift
    done
    main=false
    if is_main "$name"; then
        main=true
        cfg=$MAIN_CFG
        l=""
        cmd=claude
    else
        check_name "$name"
        cfg=$(cfg_dir "$name")
        l=$(launcher "$name")
        if is_managed "$l"; then cmd="claude-$name"; else cmd=""; fi
        [ -n "$cmd" ] || [ -d "$cfg" ] || die "no instance named '$name' (see: claude-instances ls -a)"
    fi

    acct=$(json_field "$(state_file "$name")" emailAddress)
    org=$(json_field "$(state_file "$name")" organizationName)
    used=$(last_used "$name")
    if [ -d "$cfg" ]; then
        kb=$(du -sk "$cfg" 2>/dev/null | cut -f1)
        size=$(du -sh "$cfg" 2>/dev/null | cut -f1)
    else
        kb=0
        size=0
    fi

    if [ "$json" -eq 1 ]; then
        [ "$used" != never ] || used=""
        printf '{\n'
        printf '  "name": %s,\n' "$(json_str "$name")"
        printf '  "command": %s,\n' "$(json_str "$cmd")"
        printf '  "main": %s,\n' "$main"
        printf '  "config": %s,\n' "$(json_str "$cfg")"
        printf '  "launchers": [%s],\n' "$( [ -n "$l" ] && [ -n "$cmd" ] && json_str "$l" )"
        printf '  "account": %s,\n' "$(json_str "$acct")"
        printf '  "org": %s,\n' "$(json_str "$org")"
        printf '  "lastUsed": %s,\n' "$(json_str "$used")"
        printf '  "sizeBytes": %s\n' "$((${kb:-0} * 1024))"
        printf '}\n'
        return 0
    fi
    [ -n "$acct" ] || acct="not logged in"
    [ -z "$org" ] || acct="$acct ($org)"
    printf 'Name:       %s\n' "$name"
    printf 'Command:    %s\n' "${cmd:-(removed)}"
    [ "$main" = false ] || printf 'Managed:    no (your main Claude Code; never changed or removed by claude-instances)\n'
    printf 'Config:     %s\n' "$cfg"
    [ -z "$cmd" ] || [ -z "$l" ] || printf 'Launcher:   %s\n' "$l"
    printf 'Account:    %s\n' "$acct"
    printf 'Last used:  %s\n' "$used"
    printf 'Size:       %s\n' "$size"
}

cmd_rename() {
    [ $# -eq 2 ] || die "usage: claude-instances rename <old> <new>"
    old=$1
    new=$2
    check_not_main "$old" rename
    check_instance "$old"
    check_name "$new"
    for p in "$(launcher "$new")" "$(cfg_dir "$new")"; do
        [ ! -e "$p" ] || die "$p already exists"
    done
    if [ -d "$(cfg_dir "$old")" ]; then
        mkdir -p "$INSTANCES_DIR"
        mv "$(cfg_dir "$old")" "$(cfg_dir "$new")"
    fi
    write_launcher "$new"
    set_tag "$new"
    move_badge "$old" "$new"
    rm -f "$(launcher "$old")"
    printf "Renamed '%s' to '%s'\n" "$old" "$new"
    printf '  command: claude-%s\n' "$new"
    printf '  config:  %s\n' "$(cfg_dir "$new")"
}

cmd_remove() {
    names=""
    purge=0
    yes=0
    while [ $# -gt 0 ]; do
        case "$1" in
            --purge) purge=1 ;;
            -y|--yes) yes=1 ;;
            -h|--help) usage; exit 0 ;;
            -*) die "unknown option '$1'" ;;
            *) names="$names $1" ;;
        esac
        shift
    done
    [ -n "$names" ] || die "missing instance name (see: claude-instances help)"
    for n in $names; do
        check_not_main "$n" remove
        check_instance "$n"
    done

    for name in $names; do
        rm -f "$(launcher "$name")"
        printf "Removed command 'claude-%s'\n" "$name"

        cfg=$(cfg_dir "$name")
        [ -d "$cfg" ] || continue
        if [ "$purge" -eq 0 ]; then
            set_tag "$name"
            printf 'Kept config folder %s (delete later with: claude-instances prune)\n' "$cfg"
            continue
        fi
        if [ "$yes" -eq 0 ] && ! confirm "Delete $cfg (login, history, settings)? Type '$name' to confirm:" "$name"; then
            set_tag "$name"
            printf 'Kept config folder %s\n' "$cfg"
            continue
        fi
        rm -rf "$cfg"
        printf 'Deleted %s\n' "$cfg"
    done
}

cmd_prune() {
    yes=0
    while [ $# -gt 0 ]; do
        case "$1" in
            -y|--yes) yes=1 ;;
            -h|--help) usage; exit 0 ;;
            *) die "unknown option '$1'" ;;
        esac
        shift
    done
    lost=$(orphans)
    if [ -z "$lost" ]; then
        echo "Nothing to prune."
        return 0
    fi
    echo "Config folders of removed instances:"
    for n in $lost; do printf '  %s\n' "$(cfg_dir "$n")"; done
    if [ "$yes" -eq 0 ]; then
        confirm "Delete these folders (logins, history, settings)? Type yes to confirm:" yes ||
            die "aborted, nothing deleted"
    fi
    for n in $lost; do
        rm -rf "$(cfg_dir "$n")"
        printf 'Deleted %s\n' "$(cfg_dir "$n")"
    done
}

cmd_env() {
    name=""
    unset_=0
    while [ $# -gt 0 ]; do
        case "$1" in
            -u|--unset) unset_=1 ;;
            --shell) shift ;;  # accepted for compatibility with the Windows version
            -h|--help) usage; exit 0 ;;
            -*) die "unknown option '$1'" ;;
            *)
                [ -z "$name" ] || die "unexpected argument '$1'"
                name=$1
                ;;
        esac
        shift
    done
    # 'env main' points plain claude back at ~/.claude: the same as --unset.
    if [ "$unset_" -eq 1 ] || is_main "$name"; then
        echo "unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE"
        return 0
    fi
    check_instance "$name"
    printf "export CLAUDE_CONFIG_DIR='%s' CLAUDE_INSTANCE='%s'\n" "$(cfg_dir "$name")" "$name"
    # shellcheck disable=SC2016 # printed for the user to run, not expanded here.
    printf '# Run: eval "$(claude-instances env %s)"\n' "$name"
}

command=${1:-help}
[ $# -gt 0 ] && shift

case "$command" in
    create|add|new) cmd_create "$@" ;;
    ls|list|ps) cmd_list "$@" ;;
    run|start) cmd_run "$@" ;;
    inspect) cmd_inspect "$@" ;;
    rename|mv) cmd_rename "$@" ;;
    clone|cp) cmd_clone "$@" ;;
    rm|remove) cmd_remove "$@" ;;
    prune) cmd_prune "$@" ;;
    env) cmd_env "$@" ;;
    help|-h|--help) usage ;;
    version|-v|--version) echo "claude-instances $VERSION" ;;
    *) die "unknown command '$command' (see: claude-instances help)" ;;
esac
