package main

// End-to-end tests: every test runs the real program in a throwaway home
// folder, with a fake 'claude' first on PATH that prints the environment it
// was started with. Nothing outside the temporary folder is read or written.
// They started as a port of the earlier shell scripts' tests, so the program
// still manages the files those scripts made.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

var (
	cliBin    string // the built claude-instances
	fakeBin   string // folder with the fake claude
	isWindows = runtime.GOOS == "windows"
)

func exe(name string) string {
	if isWindows {
		return name + ".exe"
	}
	return name
}

func TestMain(m *testing.M) {
	os.Exit(func() int {
		dir, err := os.MkdirTemp("", "claude-instances-e2e-")
		if err != nil {
			panic(err)
		}
		defer func() { _ = os.RemoveAll(dir) }()
		cliBin = filepath.Join(dir, "cli", exe("claude-instances"))
		fakeBin = filepath.Join(dir, "fakebin")
		build := func(out, pkg string) {
			cmd := exec.Command("go", "build", "-o", out, pkg)
			cmd.Stderr = os.Stderr
			if err := cmd.Run(); err != nil {
				panic(fmt.Sprintf("go build %s: %v", pkg, err))
			}
		}
		build(cliBin, ".")
		build(filepath.Join(fakeBin, exe("claude")), "../../test/fakeclaude")
		return m.Run()
	}())
}

// ---- harness --------------------------------------------------------------------

type sandbox struct {
	t    *testing.T
	home string
	bin  string // ~/.local/bin
	idir string // ~/.claude-instances
	env  map[string]string
	path []string
}

type result struct {
	out, err string
	code     int
}

func newSandbox(t *testing.T) *sandbox {
	t.Helper()
	home := t.TempDir()
	// Resolve symlinks (macOS /var -> /private/var) so paths match the output.
	if r, err := filepath.EvalSymlinks(home); err == nil {
		home = r
	}
	s := &sandbox{
		t:    t,
		home: home,
		bin:  filepath.Join(home, ".local", "bin"),
		idir: filepath.Join(home, ".claude-instances"),
		env:  map[string]string{},
	}
	s.path = []string{fakeBin, s.bin}
	if isWindows {
		root := os.Getenv("SystemRoot")
		s.path = append(s.path, filepath.Join(root, "System32"), root)
		s.env["SystemRoot"] = root
		s.env["ComSpec"] = os.Getenv("ComSpec")
		s.env["PATHEXT"] = ".COM;.EXE;.BAT;.CMD"
	} else {
		s.path = append(s.path, "/usr/bin", "/bin")
	}
	return s
}

func (s *sandbox) environ() []string {
	env := []string{
		"HOME=" + s.home,
		"USERPROFILE=" + s.home,
		"PATH=" + strings.Join(s.path, string(os.PathListSeparator)),
		"TMP=" + os.TempDir(),
		"TEMP=" + os.TempDir(),
		"TMPDIR=" + os.TempDir(),
	}
	for k, v := range s.env {
		env = append(env, k+"="+v)
	}
	return env
}

func (s *sandbox) runProgram(stdin, program string, args ...string) result {
	s.t.Helper()
	cmd := exec.Command(program, args...)
	cmd.Env = s.environ()
	cmd.Dir = s.home
	cmd.Stdin = strings.NewReader(stdin)
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	err := cmd.Run()
	r := result{out: out.String(), err: errb.String()}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		r.code = exit.ExitCode()
	} else if err != nil {
		s.t.Fatalf("run %s: %v", program, err)
	}
	return r
}

func (s *sandbox) cli(args ...string) result {
	s.t.Helper()
	return s.runProgram("", cliBin, args...)
}

func (s *sandbox) cliInput(stdin string, args ...string) result {
	s.t.Helper()
	return s.runProgram(stdin, cliBin, args...)
}

// launch runs the launcher of an instance, as a user typing claude-<name> would.
func (s *sandbox) launch(name string, args ...string) result {
	s.t.Helper()
	if isWindows {
		return s.runProgram("", "cmd.exe", append([]string{"/d", "/c", filepath.Join(s.bin, "claude-"+name+".cmd")}, args...)...)
	}
	return s.runProgram("", "sh", append([]string{filepath.Join(s.bin, "claude-"+name)}, args...)...)
}

func (s *sandbox) write(path, text string) {
	s.t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		s.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		s.t.Fatal(err)
	}
}

func (s *sandbox) read(path string) string {
	s.t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		s.t.Fatal(err)
	}
	return string(data)
}

// launcher is the launcher file a user runs on this system.
func (s *sandbox) launcher(name string) string {
	if isWindows {
		return filepath.Join(s.bin, "claude-"+name+".cmd")
	}
	return filepath.Join(s.bin, "claude-"+name)
}

func (r result) ok(t *testing.T) result {
	t.Helper()
	if r.code != 0 {
		t.Fatalf("exit code %d, want 0\nstdout: %s\nstderr: %s", r.code, r.out, r.err)
	}
	return r
}

func (r result) fails(t *testing.T) result {
	t.Helper()
	if r.code == 0 {
		t.Fatalf("succeeded, want a failure\nstdout: %s", r.out)
	}
	return r
}

func contains(t *testing.T, text, want string) {
	t.Helper()
	if !strings.Contains(text, want) {
		t.Fatalf("missing %q in:\n%s", want, text)
	}
}

func notContains(t *testing.T, text, unwanted string) {
	t.Helper()
	if strings.Contains(text, unwanted) {
		t.Fatalf("unexpected %q in:\n%s", unwanted, text)
	}
}

func exists(p string) bool {
	_, err := os.Lstat(p)
	return err == nil
}

func mustExist(t *testing.T, p string) {
	t.Helper()
	if !exists(p) {
		t.Fatalf("missing %s", p)
	}
}

func mustNotExist(t *testing.T, p string) {
	t.Helper()
	if exists(p) {
		t.Fatalf("should not exist: %s", p)
	}
}

// ---- basics ---------------------------------------------------------------------

func TestVersionAndHelp(t *testing.T) {
	s := newSandbox(t)
	for _, args := range [][]string{{"version"}, {"--version"}, {"-v"}} {
		contains(t, s.cli(args...).ok(t).out, "claude-instances ")
	}
	contains(t, s.cli().ok(t).out, "Usage:")
	contains(t, s.cli("help").ok(t).out, "Usage:")

	var v map[string]string
	if err := json.Unmarshal([]byte(s.cli("version", "--json").ok(t).out), &v); err != nil || v["version"] == "" {
		t.Fatalf("version --json: %v %v", v, err)
	}
}

func TestUnknownCommand(t *testing.T) {
	s := newSandbox(t)
	contains(t, s.cli("frobnicate").fails(t).err, "unknown command 'frobnicate'")
}

// ---- create ---------------------------------------------------------------------

func TestCreate(t *testing.T) {
	s := newSandbox(t)
	contains(t, s.cli("create", "work").ok(t).out, "Created instance 'work'")

	l := s.launcher("work")
	mustExist(t, l)
	marker := "# claude-instance-managed"
	if isWindows {
		marker = "rem claude-instance-managed"
		mustExist(t, filepath.Join(s.bin, "claude-work")) // Git Bash launcher
	} else if st, _ := os.Stat(l); st.Mode()&0o111 == 0 {
		t.Fatal("launcher is not executable")
	}
	contains(t, s.read(l), marker)

	if got := s.read(filepath.Join(s.idir, "work", ".claude-instance")); strings.TrimSpace(got) != "work" {
		t.Fatalf("config folder is not tagged: %q", got)
	}
	settings := s.read(filepath.Join(s.idir, "work", "settings.json"))
	contains(t, settings, `"echo claude-work"`)
	contains(t, settings, `"Claude Code instance: work"`)
	var parsed map[string]any
	if err := json.Unmarshal([]byte(settings), &parsed); err != nil {
		t.Fatalf("settings.json is not valid JSON: %v\n%s", err, settings)
	}
}

func TestCreateAliases(t *testing.T) {
	s := newSandbox(t)
	s.cli("add", "a").ok(t)
	s.cli("new", "b").ok(t)
	out := s.cli("ls", "-q").ok(t).out
	contains(t, out, "a\n")
	contains(t, out, "b\n")
}

func TestLauncherRunsClaude(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	out := s.launch("work", "-c", "--model", "opus").ok(t).out
	contains(t, out, "CLAUDE_CONFIG_DIR="+filepath.Join(s.idir, "work"))
	contains(t, out, "CLAUDE_INSTANCE=work")
	contains(t, out, "ARGS=-c --model opus")
}

func TestLauncherUsesHomeVariable(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	if isWindows {
		contains(t, s.read(s.launcher("work")), `set "CLAUDE_CONFIG_DIR=%USERPROFILE%\.claude-instances\work"`)
		return
	}
	contains(t, s.read(s.launcher("work")), `CLAUDE_CONFIG_DIR="$HOME/.claude-instances/work"`)
}

func TestCreateNoBadge(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work", "--no-badge").ok(t)
	mustNotExist(t, filepath.Join(s.idir, "work", "settings.json"))
}

func TestBadgeKeepsUserSettings(t *testing.T) {
	s := newSandbox(t)
	f := filepath.Join(s.idir, "work", "settings.json")
	s.write(f, "{\n  \"statusLine\": { \"type\": \"command\", \"command\": \"my-line\" },\n  \"model\": \"opus\"\n}\n")
	s.cli("create", "work").ok(t)
	got := s.read(f)
	contains(t, got, `"my-line"`)
	notContains(t, got, `"echo claude-work"`)
	contains(t, got, `"Claude Code instance: work"`)
	contains(t, got, `"model": "opus"`)
	var parsed map[string]any
	if err := json.Unmarshal([]byte(got), &parsed); err != nil {
		t.Fatalf("settings.json is not valid JSON: %v\n%s", err, got)
	}
}

func TestCreateExisting(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	contains(t, s.cli("create", "work").fails(t).err, "already exists")
	s.cli("create", "work", "--force").ok(t)
}

func TestCreateCustomInstancesDir(t *testing.T) {
	s := newSandbox(t)
	elsewhere := filepath.Join(s.home, "elsewhere")
	s.env["CLAUDE_INSTANCES_DIR"] = elsewhere
	s.cli("create", "work").ok(t)
	mustExist(t, filepath.Join(elsewhere, "work"))
	mustNotExist(t, filepath.Join(s.idir, "work"))
	contains(t, s.launch("work").ok(t).out, "CLAUDE_CONFIG_DIR="+filepath.Join(elsewhere, "work"))
}

func TestCreateWithoutClaude(t *testing.T) {
	s := newSandbox(t)
	s.path = s.path[1:] // drop the fake claude
	contains(t, s.cli("create", "work").fails(t).err, "claude is not on PATH")
	mustNotExist(t, s.launcher("work"))
}

func TestCreateWarnsWhenBinNotOnPath(t *testing.T) {
	s := newSandbox(t)
	s.path = []string{s.path[0]}
	if isWindows {
		s.path = append(s.path, filepath.Join(os.Getenv("SystemRoot"), "System32"))
	}
	contains(t, s.cli("create", "work").ok(t).out, "is not on your PATH")
}

// ---- security: names, unmanaged files, main, logins -------------------------------

func TestRejectsBadNames(t *testing.T) {
	s := newSandbox(t)
	for _, n := range []string{"../evil", "a/b", `a\b`, "Work", "a b", "a;touch x", "$(id)", ".hidden", "main", "code", "instance", "instances"} {
		if r := s.cli("create", n); r.code == 0 {
			t.Errorf("name %q was accepted", n)
		}
	}
	entries, _ := os.ReadDir(s.home)
	for _, e := range entries {
		t.Errorf("created %s", e.Name())
	}
}

func TestRejectsOptionLikeNames(t *testing.T) {
	s := newSandbox(t)
	contains(t, s.cli("create", "-rf").fails(t).err, "unknown option '-rf'")
}

func TestCreateDoesNotReplaceForeignFile(t *testing.T) {
	s := newSandbox(t)
	s.write(s.launcher("foo"), "mine\n")
	contains(t, s.cli("create", "foo").fails(t).err, "was not created by claude-instances")
	if s.read(s.launcher("foo")) != "mine\n" {
		t.Fatal("foreign file was changed")
	}
}

func TestLsIgnoresForeignFiles(t *testing.T) {
	s := newSandbox(t)
	s.write(filepath.Join(s.bin, "claude-foo"), "#!/bin/sh\necho hi\n")
	s.write(filepath.Join(s.bin, "claude-foo.cmd"), "@echo hi\r\n")
	s.cli("create", "work").ok(t)
	out := s.cli("ls", "-q").ok(t).out
	if strings.TrimSpace(out) != "work" {
		t.Fatalf("ls -q = %q, want only work", out)
	}
}

func TestRmRefusesForeignFile(t *testing.T) {
	s := newSandbox(t)
	s.write(s.launcher("foo"), "mine\n")
	s.cli("rm", "foo", "-y").fails(t)
	mustExist(t, s.launcher("foo"))
}

func TestMainIsProtected(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "main").fails(t)
	contains(t, s.cli("rm", "main", "-y").fails(t).err, "does not remove it")
	s.cli("create", "work").ok(t)
	contains(t, s.cli("rename", "main", "x").fails(t).err, "does not rename it")
	contains(t, s.cli("rename", "work", "main").fails(t).err, "your main Claude Code")
	s.cli("inspect", "main").ok(t)
	mustNotExist(t, s.launcher("main"))
}

func TestRemoveAll(t *testing.T) {
	s := newSandbox(t)
	contains(t, s.cli("rm", "--all").ok(t).out, "No instances to remove.")
	s.write(filepath.Join(s.home, ".claude", "settings.json"), "{}")
	s.write(filepath.Join(s.idir, "not-ours", "file"), "x")
	s.write(filepath.Join(s.bin, "claude-mine"), "#!/bin/sh\n")
	s.cli("self", "install").ok(t)
	s.cli("create", "old").ok(t)
	s.cli("rm", "old").ok(t)
	s.cli("create", "work").ok(t)
	s.cli("create", "home").ok(t)

	contains(t, s.cli("rm", "work", "--all").fails(t).err, "not both")
	mustExist(t, s.launcher("work"))

	// Without the right answer nothing changes.
	r := s.cliInput("no\n", "rm", "--all", "--purge").fails(t)
	contains(t, r.err, "aborted, nothing deleted")
	for _, n := range []string{"old", "work", "home"} {
		contains(t, r.out, n)
		mustExist(t, filepath.Join(s.idir, n))
	}
	mustExist(t, s.launcher("home"))

	// Without --purge the config folders are kept.
	s.cli("rm", "--all").ok(t)
	mustNotExist(t, s.launcher("work"))
	mustNotExist(t, s.launcher("home"))
	mustExist(t, filepath.Join(s.idir, "work"))

	// With it they go, and so do those of instances removed earlier.
	s.cli("create", "new").ok(t)
	out := s.cli("rm", "--all", "--purge", "--yes").ok(t).out
	contains(t, out, "Removed command 'claude-new'")
	notContains(t, out, "Removed command 'claude-old'")
	for _, n := range []string{"old", "work", "home", "new"} {
		contains(t, out, "Deleted "+filepath.Join(s.idir, n))
		mustNotExist(t, filepath.Join(s.idir, n))
	}

	// main, the command and files of others are left alone.
	mustExist(t, filepath.Join(s.home, ".claude", "settings.json"))
	mustExist(t, filepath.Join(s.bin, exe("claude-instances")))
	mustExist(t, filepath.Join(s.bin, "claude-mine"))
	mustExist(t, filepath.Join(s.idir, "not-ours", "file"))
}

// A file that is in use cannot be deleted on Windows: the others are still
// removed, and what is left can be removed later.
func TestRemoveAllGoesOnAfterAFailure(t *testing.T) {
	if !isWindows {
		t.Skip("open files can be deleted here")
	}
	s := newSandbox(t)
	s.cli("create", "busy").ok(t)
	s.cli("create", "free").ok(t)
	busy := filepath.Join(s.idir, "busy", "history.jsonl")
	s.write(busy, "x")
	f, err := os.Open(busy)
	if err != nil {
		t.Fatal(err)
	}
	r := s.cli("rm", "--all", "--purge", "--yes").fails(t)
	_ = f.Close()
	contains(t, r.err, "is busy still running?")
	mustNotExist(t, filepath.Join(s.idir, "free"))
	mustExist(t, busy)
	s.cli("rm", "--all", "--purge", "--yes").ok(t)
	mustNotExist(t, filepath.Join(s.idir, "busy"))
}

func TestPruneKeepsUntaggedFolders(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.cli("rm", "work").ok(t)
	s.write(filepath.Join(s.idir, "not-ours", "file"), "x")
	s.write(filepath.Join(s.idir, ".hidden", "file"), "x")
	contains(t, s.cli("prune", "--yes").ok(t).out, "Deleted "+filepath.Join(s.idir, "work"))
	mustNotExist(t, filepath.Join(s.idir, "work"))
	mustExist(t, filepath.Join(s.idir, "not-ours", "file"))
	mustExist(t, filepath.Join(s.idir, ".hidden"))
}

func TestCopyNeverCopiesLogins(t *testing.T) {
	s := newSandbox(t)
	main := filepath.Join(s.home, ".claude")
	s.write(filepath.Join(main, "CLAUDE.md"), "hi")
	s.write(filepath.Join(main, "skills", "s1", "SKILL.md"), "skill")
	s.write(filepath.Join(main, ".credentials.json"), "secret")
	s.write(filepath.Join(main, "history.jsonl"), "history")
	s.write(filepath.Join(main, ".claude.json"), "state")
	out := s.cli("create", "work", "--copy-config", "--no-share").ok(t).out
	contains(t, out, "copied CLAUDE.md")
	w := filepath.Join(s.idir, "work")
	mustExist(t, filepath.Join(w, "CLAUDE.md"))
	mustExist(t, filepath.Join(w, "skills", "s1", "SKILL.md"))
	mustNotExist(t, filepath.Join(w, ".credentials.json"))
	mustNotExist(t, filepath.Join(w, "history.jsonl"))
	mustNotExist(t, filepath.Join(w, ".claude.json"))
}

func TestCreateSharesMainInstructions(t *testing.T) {
	s := newSandbox(t)
	contains(t, s.cli("create", "work").ok(t).out, "loads your ~/.claude/CLAUDE.md")
	if got := s.read(filepath.Join(s.idir, "work", "CLAUDE.md")); got != "@~/.claude/CLAUDE.md\n" {
		t.Fatalf("CLAUDE.md = %q", got)
	}
	contains(t, s.cli("inspect", "work", "--json").ok(t).out, `"shares": true`)
	notContains(t, s.cli("inspect", "main", "--json").ok(t).out, `"shares"`)

	// Copying from main loads its CLAUDE.md instead of copying it.
	s.write(filepath.Join(s.home, ".claude", "CLAUDE.md"), "be brief")
	notContains(t, s.cli("create", "copy", "--copy-config").ok(t).out, "copied CLAUDE.md")
	if got := s.read(filepath.Join(s.idir, "copy", "CLAUDE.md")); got != "@~/.claude/CLAUDE.md\n" {
		t.Fatalf("CLAUDE.md = %q", got)
	}

	// A clone keeps the line once, and --no-share takes it out.
	s.cli("clone", "work", "twin").ok(t)
	if got := s.read(filepath.Join(s.idir, "twin", "CLAUDE.md")); got != "@~/.claude/CLAUDE.md\n" {
		t.Fatalf("CLAUDE.md = %q", got)
	}
	s.cli("clone", "work", "alone", "--no-share").ok(t)
	mustNotExist(t, filepath.Join(s.idir, "alone", "CLAUDE.md"))
	contains(t, s.cli("inspect", "alone", "--json").ok(t).out, `"shares": false`)
}

func TestShareAndUnshare(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work", "--no-share").ok(t)
	f := filepath.Join(s.idir, "work", "CLAUDE.md")
	s.write(f, "# Work\nUse the work style.\n")
	contains(t, s.cli("inspect", "work").ok(t).out, "claude-instances share work")

	contains(t, s.cli("share", "work").ok(t).out, "'work' now loads your ~/.claude/CLAUDE.md")
	if got := s.read(f); got != "@~/.claude/CLAUDE.md\n\n# Work\nUse the work style.\n" {
		t.Fatalf("CLAUDE.md = %q", got)
	}
	contains(t, s.cli("share", "work").ok(t).out, "already loads")

	contains(t, s.cli("unshare", "work").ok(t).out, "no longer loads")
	if got := s.read(f); got != "# Work\nUse the work style.\n" {
		t.Fatalf("CLAUDE.md = %q", got)
	}

	s.cli("create", "other", "--no-share").ok(t)
	out := s.cli("share", "--all").ok(t).out
	contains(t, out, "'work' now loads")
	contains(t, out, "'other' now loads")

	contains(t, s.cli("share", "main").fails(t).err, "main Claude Code")
	contains(t, s.cli("share", "nope").fails(t).err, "no instance named")
	s.cli("share").fails(t)
	contains(t, s.cli("share", "work", "--all").fails(t).err, "not both")
}

func TestDoctorShare(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work", "--no-share").ok(t)
	for _, c := range s.doctor().Checks {
		if strings.Contains(c.Title, "CLAUDE.md") {
			t.Fatalf("unexpected check: %+v", c)
		}
	}
	s.write(filepath.Join(s.home, ".claude", "CLAUDE.md"), "be brief")
	contains(t, s.doctor().find(t, "info", "Not loading your ~/.claude/CLAUDE.md: work"), "claude-instances share work")
	if got := s.doctor().byID(t, "share").FixArgs; strings.Join(got, " ") != "share work" {
		t.Fatalf("fixArgs = %q", got)
	}
	s.cli("share", "work").ok(t)
	for _, c := range s.doctor().Checks {
		if strings.Contains(c.Title, "Not loading") {
			t.Fatalf("still reported: %+v", c)
		}
	}
}

func TestCloneNeverCopiesLogins(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	w := filepath.Join(s.idir, "work")
	s.write(filepath.Join(w, "CLAUDE.md"), "hi")
	s.write(filepath.Join(w, ".credentials.json"), "secret")
	s.write(filepath.Join(w, ".claude.json"), `{"oauthAccount":{"emailAddress":"work@example.com"}}`)
	s.cli("clone", "work", "copy").ok(t)
	c := filepath.Join(s.idir, "copy")
	mustExist(t, filepath.Join(c, "CLAUDE.md"))
	mustNotExist(t, filepath.Join(c, ".credentials.json"))
	mustNotExist(t, filepath.Join(c, ".claude.json"))
	// The badge copied with settings.json now names the clone.
	settings := s.read(filepath.Join(c, "settings.json"))
	contains(t, settings, `"echo claude-copy"`)
	notContains(t, settings, `"echo claude-work"`)
}

func TestCloneMissingSource(t *testing.T) {
	s := newSandbox(t)
	contains(t, s.cli("clone", "nope", "copy").fails(t).err, "source config folder not found")
	mustNotExist(t, s.launcher("copy"))
}

// ---- ls / inspect / run / env ---------------------------------------------------------

func TestLs(t *testing.T) {
	s := newSandbox(t)
	s.write(filepath.Join(s.home, ".claude.json"), `{"oauthAccount":{"emailAddress":"main@example.com"}}`)
	out := s.cli("ls").ok(t).out
	contains(t, out, "main@example.com")
	contains(t, out, "No instances yet")

	s.cli("create", "work").ok(t)
	s.write(filepath.Join(s.idir, "work", ".claude.json"), `{"oauthAccount":{"emailAddress":"work@example.com"}}`)
	out = s.cli("list").ok(t).out
	contains(t, out, "claude-work")
	contains(t, out, "work@example.com")
	lines := strings.Split(out, "\n")
	if !strings.HasPrefix(lines[1], "main ") {
		t.Fatalf("first row should be main: %q", lines[1])
	}
}

func TestLsAllShowsRemoved(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "home").ok(t)
	s.cli("rm", "home").ok(t)
	notContains(t, s.cli("ls").ok(t).out, "home")
	out := s.cli("ls", "-a").ok(t).out
	contains(t, out, "home")
	contains(t, out, "(removed)")
	if got := s.cli("ls", "-aq").ok(t).out; strings.TrimSpace(got) != "home" {
		t.Fatalf("ls -aq = %q", got)
	}
}

func TestLsJSON(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.cli("create", "old").ok(t)
	s.cli("rm", "old").ok(t)
	var list []map[string]any
	if err := json.Unmarshal([]byte(s.cli("ls", "-a", "--json").ok(t).out), &list); err != nil {
		t.Fatal(err)
	}
	if len(list) != 3 || list[0]["name"] != "main" || list[0]["main"] != true || list[1]["name"] != "work" || list[2]["command"] != nil {
		t.Fatalf("ls --json = %v", list)
	}
	if _, ok := list[1]["sizeBytes"]; ok {
		t.Fatal("ls --json without --size should not report sizes")
	}

	if err := json.Unmarshal([]byte(s.cli("ls", "-a", "--json", "--size").ok(t).out), &list); err != nil {
		t.Fatal(err)
	}
	if size, ok := list[1]["sizeBytes"].(float64); !ok || size <= 0 {
		t.Fatalf("ls --json --size: sizeBytes = %v", list[1]["sizeBytes"])
	}
	contains(t, s.cli("ls", "-s").ok(t).out, "SIZE")
}

func TestInspectJSON(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.write(filepath.Join(s.idir, "work", ".claude.json"),
		`{"oauthAccount":{"emailAddress":"work@example.com","organizationName":"Acme"}}`)
	out := s.cli("inspect", "work", "--json").ok(t).out
	contains(t, out, `"name": "work"`)
	contains(t, out, `"command": "claude-work"`)
	contains(t, out, `"main": false`)
	contains(t, out, `"account": "work@example.com"`)
	var j struct {
		Launchers []string `json:"launchers"`
		Org       string   `json:"org"`
		LastUsed  string   `json:"lastUsed"`
		SizeBytes int64    `json:"sizeBytes"`
	}
	if err := json.Unmarshal([]byte(out), &j); err != nil {
		t.Fatal(err)
	}
	if j.Org != "Acme" || len(j.Launchers) == 0 || j.SizeBytes == 0 {
		t.Fatalf("inspect --json = %+v", j)
	}
	if _, err := time.Parse(time.RFC3339, j.LastUsed); err != nil {
		t.Fatalf("lastUsed %q: %v", j.LastUsed, err)
	}

	contains(t, s.cli("inspect", "main", "--json").ok(t).out, `"main": true`)
	s.cli("inspect", "nope").fails(t)

	out = s.cli("inspect", "work").ok(t).out
	contains(t, out, "work@example.com (Acme)")
	contains(t, out, "Launcher:")
}

func TestRun(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	out := s.cli("run", "work", "-p", "hello").ok(t).out
	contains(t, out, "CLAUDE_CONFIG_DIR="+filepath.Join(s.idir, "work"))
	contains(t, out, "CLAUDE_INSTANCE=work")
	contains(t, out, "ARGS=-p hello")

	contains(t, s.cli("start", "work", "--", "--help").ok(t).out, "ARGS=--help")

	s.env["CLAUDE_CONFIG_DIR"] = "/somewhere"
	s.env["CLAUDE_INSTANCE"] = "x"
	out = s.cli("run", "main").ok(t).out
	contains(t, out, "CLAUDE_CONFIG_DIR=<unset>")
	contains(t, out, "CLAUDE_INSTANCE=<unset>")

	s.cli("run", "nope").fails(t)
}

func TestRunPassesExitCode(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.env["FAKE_CLAUDE_EXIT"] = "3"
	if r := s.cli("run", "work"); r.code != 3 {
		t.Fatalf("exit code %d, want 3", r.code)
	}
}

func TestEnv(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	cfg := filepath.ToSlash(filepath.Join(s.idir, "work"))
	contains(t, s.cli("env", "work", "--shell", "sh").ok(t).out, "export CLAUDE_CONFIG_DIR='"+cfg+"' CLAUDE_INSTANCE='work'")
	contains(t, s.cli("env", "-u", "--shell", "sh").ok(t).out, "unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE")
	contains(t, s.cli("env", "main", "--shell", "sh").ok(t).out, "unset CLAUDE_CONFIG_DIR CLAUDE_INSTANCE")

	contains(t, s.cli("env", "work", "--shell", "powershell").ok(t).out,
		"$env:CLAUDE_CONFIG_DIR = '"+filepath.Join(s.idir, "work")+"'; $env:CLAUDE_INSTANCE = 'work'")
	contains(t, s.cli("env", "work", "--shell", "cmd").ok(t).out,
		`set "CLAUDE_CONFIG_DIR=`+filepath.Join(s.idir, "work")+`"& set "CLAUDE_INSTANCE=work"`)
	contains(t, s.cli("env", "work", "--shell", "fish").fails(t).err, "unknown shell")
	s.cli("env", "nope").fails(t)

	// The default follows the system, and CLAUDE_INSTANCES_SHELL overrides it.
	if isWindows {
		contains(t, s.cli("env", "work").ok(t).out, "$env:CLAUDE_CONFIG_DIR")
	} else {
		contains(t, s.cli("env", "work").ok(t).out, "export CLAUDE_CONFIG_DIR")
	}
	s.env["CLAUDE_INSTANCES_SHELL"] = "cmd"
	contains(t, s.cli("env", "work").ok(t).out, `set "CLAUDE_CONFIG_DIR=`)
}

// ---- rename / rm / prune -----------------------------------------------------------------

func TestRename(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.write(filepath.Join(s.idir, "work", "CLAUDE.md"), "keep me")
	contains(t, s.cli("mv", "work", "job").ok(t).out, "Renamed 'work' to 'job'")
	mustNotExist(t, s.launcher("work"))
	mustNotExist(t, filepath.Join(s.idir, "work"))
	if s.read(filepath.Join(s.idir, "job", "CLAUDE.md")) != "keep me" {
		t.Fatal("config was not moved")
	}
	settings := s.read(filepath.Join(s.idir, "job", "settings.json"))
	contains(t, settings, `"echo claude-job"`)
	contains(t, settings, `"Claude Code instance: job"`)
	contains(t, s.launch("job").ok(t).out, "CLAUDE_INSTANCE=job")
}

func TestRenameToExisting(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "a").ok(t)
	s.cli("create", "b").ok(t)
	contains(t, s.cli("rename", "a", "b").fails(t).err, "already exists")
	mustExist(t, s.launcher("a"))
	contains(t, s.cli("rename", "a").fails(t).err, "usage: claude-instances rename <old> <new>")
}

func TestRmKeepsConfig(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	out := s.cli("remove", "work").ok(t).out
	contains(t, out, "Removed command 'claude-work'")
	contains(t, out, "Kept config folder")
	mustNotExist(t, s.launcher("work"))
	mustExist(t, filepath.Join(s.idir, "work"))
	// Restoring is creating it again: the config folder is still there.
	s.cli("create", "work").ok(t)
	mustExist(t, s.launcher("work"))
}

func TestRmPurge(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "a").ok(t)
	s.cli("create", "b").ok(t)
	s.cli("rm", "a", "b", "--purge", "--yes").ok(t)
	mustNotExist(t, filepath.Join(s.idir, "a"))
	mustNotExist(t, filepath.Join(s.idir, "b"))
}

func TestRmPurgeAsks(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "a").ok(t)
	s.cli("create", "b").ok(t)
	out := s.cliInput("nope\nb\n", "rm", "a", "b", "--purge").ok(t).out
	contains(t, out, "Type 'a' to confirm")
	contains(t, out, "Kept config folder "+filepath.Join(s.idir, "a"))
	contains(t, out, "Deleted "+filepath.Join(s.idir, "b"))
	mustExist(t, filepath.Join(s.idir, "a", ".claude-instance"))
	mustNotExist(t, filepath.Join(s.idir, "b"))
}

func TestRmChecksAllNamesFirst(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "a").ok(t)
	s.cli("rm", "a", "nope", "-y").fails(t)
	mustExist(t, s.launcher("a"))
	contains(t, s.cli("rm").fails(t).err, "missing instance name")
}

func TestPrune(t *testing.T) {
	s := newSandbox(t)
	contains(t, s.cli("prune").ok(t).out, "Nothing to prune.")
	s.cli("create", "work").ok(t)
	s.cli("rm", "work").ok(t)
	r := s.cliInput("no\n", "prune").fails(t)
	contains(t, r.out, filepath.Join(s.idir, "work"))
	contains(t, r.err, "aborted, nothing deleted")
	mustExist(t, filepath.Join(s.idir, "work"))
	s.cliInput("yes\n", "prune").ok(t)
	mustNotExist(t, filepath.Join(s.idir, "work"))
}

// ---- files of the script versions ------------------------------------------------------

// Instances made by the shell and PowerShell scripts are managed as they are.
func TestManagesScriptLaunchers(t *testing.T) {
	s := newSandbox(t)
	if isWindows {
		s.write(filepath.Join(s.bin, "claude-old.cmd"), "@echo off\r\nrem claude-instance-managed\r\nclaude %*\r\n")
	} else {
		s.write(filepath.Join(s.bin, "claude-old"), "#!/bin/sh\n# claude-instance-managed\nexec claude \"$@\"\n")
	}
	if got := s.cli("ls", "-q").ok(t).out; strings.TrimSpace(got) != "old" {
		t.Fatalf("ls -q = %q", got)
	}
	s.cli("rm", "old").ok(t)
	mustNotExist(t, s.launcher("old"))
}

// ---- self install ------------------------------------------------------------------------

func TestSelfInstall(t *testing.T) {
	s := newSandbox(t)
	target := filepath.Join(s.bin, exe("claude-instances"))

	var st struct {
		Installed *struct{ Path, Kind string } `json:"installed"`
		Outdated  bool                         `json:"outdated"`
	}
	if err := json.Unmarshal([]byte(s.cli("self", "status", "--json").ok(t).out), &st); err != nil || st.Installed != nil {
		t.Fatalf("status before install: %+v %v", st, err)
	}

	contains(t, s.cli("self", "install").ok(t).out, "Installed claude-instances")
	mustExist(t, target)
	mustExist(t, filepath.Join(s.bin, "claude-instance"))
	contains(t, s.runProgram("", target, "version").ok(t).out, "claude-instances ")

	// The same version again: nothing to do.
	contains(t, s.cli("self", "install").ok(t).out, "already installed")
	// The installed one knows it is installed.
	contains(t, s.runProgram("", target, "self", "install").ok(t).out, "already installed")

	var res struct{ Action string }
	if err := json.Unmarshal([]byte(s.cli("self", "install", "--force", "--json").ok(t).out), &res); err != nil || res.Action != "updated" {
		t.Fatalf("install --force: %+v %v", res, err)
	}

	// Instances are not part of the command: uninstall keeps them.
	s.cli("create", "work").ok(t)
	s.cli("self", "uninstall").ok(t)
	mustNotExist(t, target)
	mustNotExist(t, filepath.Join(s.bin, "claude-instance"))
	mustExist(t, s.launcher("work"))
}

func TestSelfInstallReplacesScript(t *testing.T) {
	s := newSandbox(t)
	if isWindows {
		share := filepath.Join(s.home, ".local", "share", "claude-instances")
		s.write(filepath.Join(share, "claude-instances.ps1"), "$Version   = '1.3.0'\r\n")
		s.write(filepath.Join(s.bin, "claude-instances.cmd"), "@echo off\r\npowershell.exe -File \"%USERPROFILE%\\.local\\share\\claude-instances\\claude-instances.ps1\" %*\r\n")
		s.write(filepath.Join(s.bin, "claude-instances"), "#!/bin/sh\nexec powershell.exe -File \"claude-instances.ps1\" \"$@\"\n")
	} else {
		s.write(filepath.Join(s.bin, "claude-instances"), "#!/bin/sh\nVERSION=1.3.0\n")
	}
	var st struct {
		Installed *struct{ Version, Kind string } `json:"installed"`
		Outdated  bool                            `json:"outdated"`
	}
	if err := json.Unmarshal([]byte(s.cli("self", "status", "--json").ok(t).out), &st); err != nil {
		t.Fatal(err)
	}
	if st.Installed == nil || st.Installed.Version != "1.3.0" || st.Installed.Kind != "script" || !st.Outdated {
		t.Fatalf("status = %+v", st)
	}
	contains(t, s.cli("self", "install").ok(t).out, "Updated")
	target := filepath.Join(s.bin, exe("claude-instances"))
	contains(t, s.runProgram("", target, "version").ok(t).out, "claude-instances ")
	if isWindows {
		mustNotExist(t, filepath.Join(s.bin, "claude-instances.cmd"))
		mustNotExist(t, filepath.Join(s.bin, "claude-instances"))
		mustNotExist(t, filepath.Join(s.home, ".local", "share", "claude-instances"))
	}
}

// ---- doctor ------------------------------------------------------------------------------

type doctorReport struct {
	OK     bool          `json:"ok"`
	Checks []doctorCheck `json:"checks"`
}

type doctorCheck struct {
	Status  string   `json:"status"`
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Fix     string   `json:"fix"`
	FixArgs []string `json:"fixArgs"`
}

func (s *sandbox) doctor() doctorReport {
	s.t.Helper()
	r := s.cli("doctor", "--json")
	var rep doctorReport
	if err := json.Unmarshal([]byte(r.out), &rep); err != nil {
		s.t.Fatalf("doctor --json: %v\n%s\n%s", err, r.out, r.err)
	}
	if rep.OK != (r.code == 0) {
		s.t.Fatalf("doctor: ok=%v but exit code %d", rep.OK, r.code)
	}
	for _, c := range rep.Checks {
		if c.ID == "" {
			s.t.Fatalf("doctor: check without an id: %+v", c)
		}
	}
	return rep
}

// byID returns the first check with id, or fails.
func (r doctorReport) byID(t *testing.T, id string) doctorCheck {
	t.Helper()
	for _, c := range r.Checks {
		if c.ID == id {
			return c
		}
	}
	t.Fatalf("no check %q in %+v", id, r.Checks)
	return doctorCheck{}
}

// find returns the first check of a status whose title contains text, or fails.
func (r doctorReport) find(t *testing.T, status, text string) string {
	t.Helper()
	for _, c := range r.Checks {
		if c.Status == status && strings.Contains(c.Title, text) {
			return c.Title + "\n" + c.Fix
		}
	}
	t.Fatalf("no %s check containing %q in %+v", status, text, r.Checks)
	return ""
}

func (r doctorReport) count(status string) int {
	n := 0
	for _, c := range r.Checks {
		if c.Status == status {
			n++
		}
	}
	return n
}

func TestDoctorHealthy(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	rep := s.doctor()
	if !rep.OK || rep.count("warn") != 0 || rep.count("fail") != 0 {
		t.Fatalf("doctor on a fresh setup: %+v", rep.Checks)
	}
	rep.find(t, "ok", "1 instance(s)")
	contains(t, s.cli("doctor").ok(t).out, "Everything looks good.")
}

func TestDoctorWithoutClaude(t *testing.T) {
	s := newSandbox(t)
	s.path = s.path[1:] // drop the fake claude
	rep := s.doctor()
	if rep.OK {
		t.Fatal("doctor passed without claude on PATH")
	}
	rep.find(t, "fail", "not on PATH")
	contains(t, s.cli("doctor").fails(t).out, "FAIL")
}

func TestDoctorSameAccount(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.cli("create", "personal").ok(t)
	s.write(filepath.Join(s.idir, "work", ".claude.json"), `{"oauthAccount":{"emailAddress":"me@example.com"}}`)
	s.write(filepath.Join(s.idir, "personal", ".claude.json"), `{"oauthAccount":{"emailAddress":"Me@Example.com"}}`)
	rep := s.doctor()
	if !rep.OK {
		t.Fatal("a shared account is a warning, not a failure")
	}
	got := rep.find(t, "warn", "same account")
	contains(t, got, "personal and work")
	if got := rep.byID(t, "same-account").FixArgs; strings.Join(got, " ") != "run work" {
		t.Fatalf("fixArgs = %q", got)
	}
}

func TestDoctorMisdirectedLauncher(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.env["CLAUDE_INSTANCES_DIR"] = filepath.Join(s.home, "elsewhere")
	rep := s.doctor()
	contains(t, rep.find(t, "warn", "does not use the config folder"), "create work --force")
	rep.find(t, "warn", "config folder of 'work' is missing")
	for _, id := range []string{"launcher", "config-missing"} {
		if got := rep.byID(t, id).FixArgs; strings.Join(got, " ") != "create work --force" {
			t.Fatalf("%s: fixArgs = %q", id, got)
		}
	}

	s.cli("create", "work", "--force").ok(t)
	if rep := s.doctor(); rep.count("warn") != 0 {
		t.Fatalf("still warns after create --force: %+v", rep.Checks)
	}
}

func TestDoctorShellAndRemoved(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.cli("create", "old").ok(t)
	s.cli("rm", "old").ok(t)
	s.env["CLAUDE_CONFIG_DIR"] = filepath.Join(s.idir, "work")
	s.env["CLAUDE_INSTANCE"] = "work"
	rep := s.doctor()
	rep.find(t, "info", "plain 'claude' uses instance 'work'")
	contains(t, rep.find(t, "info", "kept by 'rm': old"), "prune")
	if got := rep.byID(t, "removed").FixArgs; strings.Join(got, " ") != "prune --yes" {
		t.Fatalf("fixArgs = %q", got)
	}
	if got := rep.byID(t, "shell").FixArgs; got != nil {
		t.Fatalf("shell: fixArgs = %q", got)
	}
}

// ---- completion ----------------------------------------------------------------------------

func completions(t *testing.T, s *sandbox, args ...string) []string {
	t.Helper()
	out := s.cli(append([]string{"__complete"}, args...)...).ok(t).out
	var names []string
	for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
		if line == "" || strings.HasPrefix(line, ":") {
			continue
		}
		name, _, _ := strings.Cut(line, "\t")
		names = append(names, name)
	}
	return names
}

func TestCompletion(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.cli("create", "personal").ok(t)
	s.cli("create", "gone").ok(t)
	s.cli("rm", "gone").ok(t)

	if got := strings.Join(completions(t, s, "run", ""), " "); got != "main personal work" {
		t.Fatalf("run completes %q", got)
	}
	if got := strings.Join(completions(t, s, "rm", "work", ""), " "); got != "personal" {
		t.Fatalf("rm work <tab> completes %q", got)
	}
	if got := strings.Join(completions(t, s, "inspect", ""), " "); got != "main personal work gone" {
		t.Fatalf("inspect completes %q", got)
	}
	if got := completions(t, s, "rename", "work", ""); len(got) != 0 {
		t.Fatalf("the new name of rename should not complete: %q", got)
	}
	if got := strings.Join(completions(t, s, "create", "x", "--from", ""), " "); got != "main personal work" {
		t.Fatalf("create --from completes %q", got)
	}
	for _, sh := range []string{"bash", "zsh", "fish", "powershell"} {
		contains(t, s.cli("completion", sh).ok(t).out, "claude-instances")
	}
}

// ---- sessions ---------------------------------------------------------------------

const (
	sessionA = "aaaa1111-0000-4000-8000-000000000001"
	sessionB = "aaaa2222-0000-4000-8000-000000000002"
)

// writeSession writes a transcript, as Claude Code would, into configDir for a
// session that ran in cwd.
func (s *sandbox) writeSession(configDir, id, cwd, prompt, reply, title string) string {
	s.t.Helper()
	q := func(v string) string { b, _ := json.Marshal(v); return string(b) }
	lines := []string{
		`{"type":"user","isSidechain":false,"message":{"role":"user","content":` + q(prompt) + `},"timestamp":"2026-12-15T10:00:00.000Z","cwd":` + q(cwd) + `,"sessionId":"` + id + `"}`,
		`{"type":"assistant","isSidechain":false,"message":{"id":"m1","role":"assistant","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]},"timestamp":"2026-12-15T10:00:01.000Z"}`,
		`{"type":"user","isSidechain":false,"message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"file.txt"}]},"timestamp":"2026-12-15T10:00:02.000Z"}`,
		`{"type":"assistant","isSidechain":false,"message":{"id":"m2","role":"assistant","content":[{"type":"text","text":` + q(reply) + `}]},"timestamp":"2026-12-15T10:00:03.000Z"}`,
	}
	if title != "" {
		lines = append(lines, `{"type":"ai-title","aiTitle":`+q(title)+`,"sessionId":"`+id+`"}`)
	}
	p := filepath.Join(configDir, "projects", "folder-"+id[:8], id+".jsonl")
	s.write(p, strings.Join(lines, "\n")+"\n")
	return p
}

func TestSessionsList(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	project := filepath.Join(s.home, "project")
	s.write(filepath.Join(project, "README"), "x")
	s.writeSession(filepath.Join(s.idir, "work"), sessionA, project, "Set up docker", "Docker is ready.", "Docker setup")
	s.writeSession(filepath.Join(s.home, ".claude"), sessionB, s.home, "Plan the trip", "Here is a plan.", "")

	out := s.cli("sessions").ok(t).out
	contains(t, out, "aaaa1111")
	contains(t, out, "Docker setup")
	contains(t, out, "aaaa2222")
	contains(t, out, "Plan the trip") // no title: the first prompt
	contains(t, out, "~"+string(filepath.Separator)+"project")

	out = s.cli("sessions", "ls", "work").ok(t).out
	contains(t, out, "Docker setup")
	notContains(t, out, "Plan the trip")

	out = s.cli("sessions", "-s", "DOCKER").ok(t).out
	contains(t, out, "Docker setup")
	contains(t, out, "2 matches")
	notContains(t, out, "Plan the trip")
	contains(t, s.cli("sessions", "-s", "file.txt").ok(t).out, "No sessions found") // tool output is not searched

	contains(t, s.cli("sessions", "--project", project).ok(t).out, "Docker setup")
	notContains(t, s.cli("sessions", "--project", project).ok(t).out, "Plan the trip")

	var list []map[string]any
	if err := json.Unmarshal([]byte(s.cli("sessions", "--json", "-n", "1").ok(t).out), &list); err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 {
		t.Fatalf("sessions --json -n 1 = %v", list)
	}
	if err := json.Unmarshal([]byte(s.cli("sessions", "work", "--json").ok(t).out), &list); err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0]["id"] != sessionA || list[0]["instance"] != "work" || list[0]["cwd"] != project || list[0]["live"] != false {
		t.Fatalf("sessions work --json = %v", list)
	}

	s.cli("sessions", "nope").fails(t)
	contains(t, s.cli("sessions", "--json").ok(t).out, sessionB)
}

func TestSessionsOfRemovedInstance(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "old").ok(t)
	s.writeSession(filepath.Join(s.idir, "old"), sessionA, s.home, "Old work", "Done.", "")
	s.cli("rm", "old").ok(t)
	notContains(t, s.cli("sessions").ok(t).out, "Old work")
	contains(t, s.cli("sessions", "-a").ok(t).out, "Old work")
	contains(t, s.cli("sessions", "old").ok(t).out, "Old work")
	contains(t, s.cli("sessions", "resume", "old", "aaaa1111").fails(t).err, "was removed")
}

func TestSessionsShow(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.writeSession(filepath.Join(s.idir, "work"), sessionA, s.home, "Set up docker", "Docker is ready.", "Docker setup")
	s.writeSession(filepath.Join(s.idir, "work"), sessionB, s.home, "Other", "Other reply.", "")

	out := s.cli("sessions", "show", "work", "aaaa1111").ok(t).out
	contains(t, out, "Session:   "+sessionA)
	contains(t, out, "Title:     Docker setup")
	contains(t, out, "Set up docker")
	contains(t, out, "Docker is ready.")
	notContains(t, out, "> Bash")
	contains(t, s.cli("sessions", "show", "work", sessionA, "--tools").ok(t).out, "> Bash: ls")

	var j struct {
		Session map[string]any `json:"session"`
		Entries []struct {
			Kind string `json:"kind"`
			Text string `json:"text"`
			Tool string `json:"tool"`
		} `json:"entries"`
	}
	if err := json.Unmarshal([]byte(s.cli("sessions", "show", "work", "AAAA1111", "--json").ok(t).out), &j); err != nil {
		t.Fatal(err)
	}
	if j.Session["id"] != sessionA || len(j.Entries) != 4 || j.Entries[0].Kind != "prompt" || j.Entries[1].Tool != "Bash" || j.Entries[3].Kind != "reply" {
		t.Fatalf("show --json = %+v", j)
	}

	contains(t, s.cli("sessions", "show", "work", "aaaa").fails(t).err, "matches 2 sessions")
	contains(t, s.cli("sessions", "show", "work", "bbbb").fails(t).err, "no session 'bbbb'")
	contains(t, s.cli("sessions", "show", "work", "../x").fails(t).err, "invalid session id")
	s.cli("sessions", "show", "work").fails(t)
}

func TestSessionsResume(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	project := filepath.Join(s.home, "project")
	s.write(filepath.Join(project, "README"), "x")
	s.writeSession(filepath.Join(s.idir, "work"), sessionA, project, "Set up docker", "Ready.", "")

	out := s.cli("sessions", "resume", "work", "aaaa1111").ok(t).out
	contains(t, out, "CLAUDE_CONFIG_DIR="+filepath.Join(s.idir, "work"))
	contains(t, out, "CLAUDE_INSTANCE=work")
	contains(t, out, "ARGS=--resume "+sessionA+"\n")
	contains(t, out, "PWD="+project)

	out = s.cli("sessions", "resume", "work", "aaaa1111", "--fork", "--", "--model", "opus").ok(t).out
	contains(t, out, "ARGS=--resume "+sessionA+" --fork-session --model opus")

	s.writeSession(filepath.Join(s.home, ".claude"), sessionB, project, "Main work", "Ok.", "")
	out = s.cli("sessions", "resume", "main", "aaaa2222").ok(t).out
	contains(t, out, "CLAUDE_CONFIG_DIR=<unset>")
	contains(t, out, "ARGS=--resume "+sessionB)

	s.env["FAKE_CLAUDE_EXIT"] = "4"
	if r := s.cli("sessions", "resume", "work", "aaaa1111"); r.code != 4 {
		t.Fatalf("exit code %d, want 4", r.code)
	}
	delete(s.env, "FAKE_CLAUDE_EXIT")

	if err := os.RemoveAll(project); err != nil {
		t.Fatal(err)
	}
	contains(t, s.cli("sessions", "resume", "work", "aaaa1111").fails(t).err, "no longer exists")
}

func TestSessionsRemove(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	cfg := filepath.Join(s.idir, "work")
	a := s.writeSession(cfg, sessionA, s.home, "First", "Ok.", "")
	b := s.writeSession(cfg, sessionB, s.home, "Second", "Ok.", "")
	history := filepath.Join(cfg, "file-history", sessionA, "x@v1")
	s.write(history, "x")

	r := s.cliInput("no\n", "sessions", "rm", "work", "aaaa1111")
	r.fails(t)
	contains(t, r.out, "Type yes to confirm")
	mustExist(t, a)

	out := s.cliInput("yes\n", "sessions", "rm", "work", "aaaa1111").ok(t).out
	contains(t, out, "Deleted session aaaa1111")
	mustNotExist(t, a)
	mustNotExist(t, filepath.Dir(history))
	mustExist(t, b)

	contains(t, s.cli("sessions", "rm", "work", sessionB, "-y").ok(t).out, "Deleted session aaaa2222")
	mustNotExist(t, b)
	s.cli("sessions", "rm", "work").fails(t)
}

func TestSessionsRemoveRefusesOpenSession(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	cfg := filepath.Join(s.idir, "work")
	a := s.writeSession(cfg, sessionA, s.home, "First", "Ok.", "")
	// This test process stands in for the Claude Code that has it open.
	s.write(filepath.Join(cfg, "sessions", "1.json"), fmt.Sprintf(`{"pid":%d,"sessionId":"%s"}`, os.Getpid(), sessionA))
	contains(t, s.cli("sessions", "work").ok(t).out, "(open)")
	contains(t, s.cli("sessions", "rm", "work", "aaaa1111", "-y").fails(t).err, "open in a running Claude Code")
	mustExist(t, a)
}

// ---- hi -------------------------------------------------------------------------

func TestHi(t *testing.T) {
	const plan = `{"loggedIn": true, "authMethod": "claude.ai"}`
	usage := func(limit string) string {
		return `{"type":"assistant","usage_report":{"rate_limits":{"limits":[` + limit + `]}}}`
	}
	tomorrow := time.Now().Add(24 * time.Hour).Format(time.RFC3339)
	running := usage(`{"kind":"session","percent":40,"resets_at":"` + tomorrow + `"}`)
	idle := usage(`{"kind":"session","percent":0,"resets_at":null}`)
	weekOnly := usage(`{"kind":"weekly_all","percent":0,"resets_at":null}`)

	for name, c := range map[string]struct {
		login, usage, exit string
		args               []string
		want               string
		sent               string
		code               int
	}{
		"idle":            {login: plan, usage: idle, want: "started", sent: "hi"},
		"over":            {login: plan, usage: usage(`{"kind":"session","percent":90,"resets_at":"2020-01-01T00:00:00Z"}`), want: "started", sent: "hi"},
		"own message":     {login: plan, usage: idle, args: []string{"-m", "good & %PATH%  day"}, want: "started", sent: "good & %PATH% day"},
		"running":         {login: plan, usage: running, want: "already running, resets at"},
		"running, forced": {login: plan, usage: running, args: []string{"--force"}, want: "already running"},
		"unknown":         {login: plan, usage: weekOnly, want: "not sent", code: 1},
		"no answer":       {login: plan, usage: "Error: offline", want: "not sent", code: 1},
		"unknown, forced": {login: plan, usage: weekOnly, args: []string{"--force"}, want: "started", sent: "hi"},
		"API key":         {login: `{"loggedIn": true, "authMethod": "api_key"}`, usage: idle, args: []string{"--force"}, want: "skipped: uses another login (api_key)", code: 1},
		"logged out":      {login: `{"loggedIn": false}`, usage: idle, want: "skipped: not logged in", code: 1},
		"refused":         {login: plan, usage: idle, exit: "1", want: "failed: the answer", sent: "hi", code: 1},
	} {
		t.Run(name, func(t *testing.T) {
			s := newSandbox(t)
			s.cli("create", "work").ok(t)
			s.write(filepath.Join(s.idir, "work", ".claude.json"), "{}")
			log := filepath.Join(s.home, "hi.log")
			s.env["FAKE_HI_LOG"], s.env["FAKE_LOGIN"], s.env["FAKE_USAGE"], s.env["FAKE_HI_EXIT"] = log, c.login, c.usage, c.exit

			r := s.cli(append([]string{"hi", "work"}, c.args...)...)
			if r.code != c.code {
				t.Fatalf("exit code %d, want %d\n%s%s", r.code, c.code, r.out, r.err)
			}
			contains(t, r.out, c.want)
			calls := s.read(log)
			contains(t, calls, filepath.Join(s.idir, "work")+"|auth status --json|")
			if c.sent == "" {
				notContains(t, calls, "haiku")
			} else {
				// Through stdin only, so no shell or cmd.exe can change it.
				contains(t, calls, "--model haiku --effort low")
				contains(t, calls, "|"+c.sent+"\n")
			}
		})
	}
}

func TestHiNames(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.env["FAKE_HI_LOG"] = filepath.Join(s.home, "hi.log")
	s.env["FAKE_LOGIN"] = `{"loggedIn": true, "authMethod": "claude.ai"}`
	s.env["FAKE_USAGE"] = `{"usage_report":{"rate_limits":{"limits":[{"kind":"session","percent":0}]}}}`

	// Never used: claude is not even run, so the instance does not look used.
	out := s.cli("hi", "--all").ok(t).out
	contains(t, out, "skipped: never used")
	mustNotExist(t, s.env["FAKE_HI_LOG"])

	s.write(filepath.Join(s.home, ".claude.json"), "{}")
	out = s.cli("hi", "--all").ok(t).out
	contains(t, out, "started")
	contains(t, out, "skipped: never used")

	contains(t, s.cli("hi").fails(t).err, "missing instance name")
	contains(t, s.cli("hi", "work", "--all").fails(t).err, "not both")
	contains(t, s.cli("hi", "nope").fails(t).err, "no instance named")
	contains(t, s.cli("hi", "main", "-m", "/usage").fails(t).err, "cannot start with '/'")
	contains(t, s.cli("hi", "main", "-m", " ").fails(t).err, "empty")
}

// ---- sync ------------------------------------------------------------------------------------

type syncReport struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Items []struct {
		Path  string `json:"path"`
		State string `json:"state"`
	} `json:"items"`
}

func (s *sandbox) syncPlan(from, to string) map[string]string {
	s.t.Helper()
	r := s.cli("sync", from, to, "--json").ok(s.t)
	var rep syncReport
	if err := json.Unmarshal([]byte(r.out), &rep); err != nil {
		s.t.Fatalf("sync --json: %v\n%s", err, r.out)
	}
	out := map[string]string{}
	for _, i := range rep.Items {
		out[i.Path] = i.State
	}
	return out
}

func TestSyncComparesAndCopies(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work", "--no-share").ok(t)
	s.cli("create", "home", "--no-share").ok(t)
	w, h := filepath.Join(s.idir, "work"), filepath.Join(s.idir, "home")
	s.write(filepath.Join(w, "skills", "review", "SKILL.md"), "review")
	s.write(filepath.Join(w, "agents", "a.md"), "agent a")
	s.write(filepath.Join(h, "agents", "a.md"), "agent a, older")
	s.write(filepath.Join(h, "agents", "mine.md"), "only at home")
	s.write(filepath.Join(w, ".credentials.json"), "secret")
	s.write(filepath.Join(w, "history.jsonl"), "history")

	// Each has its own badge: their settings are still the same.
	got := s.syncPlan("work", "home")
	want := map[string]string{"settings.json": "same", "skills/review": "missing", "agents/a.md": "different", "agents/mine.md": "extra"}
	if len(got) != len(want) {
		t.Fatalf("plan = %v, want %v", got, want)
	}
	for k, v := range want {
		if got[k] != v {
			t.Fatalf("plan = %v, want %v", got, want)
		}
	}
	out := s.cli("sync", "work", "home").ok(t).out
	contains(t, out, "missing    skills/review")
	contains(t, out, "claude-instances sync work home agents/a.md skills/review")

	contains(t, s.cli("sync", "work", "home", "skills/review").ok(t).out, "Copied from work to home: skills/review")
	if s.read(filepath.Join(h, "skills", "review", "SKILL.md")) != "review" {
		t.Fatal("skill not copied")
	}
	if s.read(filepath.Join(h, "agents", "a.md")) != "agent a, older" {
		t.Fatal("copied what was not asked for")
	}

	s.cli("sync", "work", "home", "--all").ok(t)
	if s.read(filepath.Join(h, "agents", "a.md")) != "agent a" {
		t.Fatal("--all did not copy agents/a.md")
	}
	mustExist(t, filepath.Join(h, "agents", "mine.md")) // extra: left alone
	mustNotExist(t, filepath.Join(h, ".credentials.json"))
	mustNotExist(t, filepath.Join(h, "history.jsonl"))
	contains(t, s.cli("sync", "work", "home", "--all").ok(t).out, "Nothing to copy")

	// A copied folder replaces the old one, it does not merge into it.
	s.write(filepath.Join(h, "skills", "review", "old.md"), "old")
	s.write(filepath.Join(w, "skills", "review", "SKILL.md"), "review v2")
	s.cli("sync", "work", "home", "skills/review").ok(t)
	mustNotExist(t, filepath.Join(h, "skills", "review", "old.md"))
}

func TestSyncKeepsBadgeAndShare(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	s.cli("create", "home", "--no-share").ok(t)
	w, h := filepath.Join(s.idir, "work"), filepath.Join(s.idir, "home")
	s.write(filepath.Join(w, "settings.json"), "{\n  \"statusLine\": { \"type\": \"command\", \"command\": \"echo claude-work\" },\n  \"model\": \"opus\"\n}\n")
	s.write(filepath.Join(w, "CLAUDE.md"), "@~/.claude/CLAUDE.md\n\n# Rules\n")

	s.cli("sync", "work", "home", "--all").ok(t)
	settings := s.read(filepath.Join(h, "settings.json"))
	contains(t, settings, `"model": "opus"`)
	contains(t, settings, `"echo claude-home"`)
	notContains(t, settings, `"echo claude-work"`)
	// home did not load main's instructions, and still does not.
	if got := s.read(filepath.Join(h, "CLAUDE.md")); got != "# Rules\n" {
		t.Fatalf("CLAUDE.md = %q", got)
	}
	if got := s.syncPlan("work", "home"); got["CLAUDE.md"] != "same" || got["settings.json"] != "same" {
		t.Fatalf("plan after sync = %v", got)
	}

	// From main, into an instance that loads it: CLAUDE.md is left out.
	s.write(filepath.Join(s.home, ".claude", "CLAUDE.md"), "be brief")
	if _, ok := s.syncPlan("main", "work")["CLAUDE.md"]; ok {
		t.Fatal("offers to copy the CLAUDE.md that work loads already")
	}
	contains(t, s.syncPlan("main", "home")["CLAUDE.md"], "different")
}

func TestSyncRefuses(t *testing.T) {
	s := newSandbox(t)
	s.write(filepath.Join(s.home, ".claude", "CLAUDE.md"), "be brief")
	s.cli("create", "work").ok(t)
	contains(t, s.cli("sync", "work", "main").fails(t).err, "your main Claude Code")
	contains(t, s.cli("sync", "work", "work").fails(t).err, "both the source and the target")
	contains(t, s.cli("sync", "work", "nope").fails(t).err, "no instance named")
	contains(t, s.cli("sync", "main", "work", ".credentials.json").fails(t).err, "not something sync can copy")
	contains(t, s.cli("sync", "main", "work", "../x").fails(t).err, "not something sync can copy")
	contains(t, s.cli("sync", "main", "work", "skills/a", "--all").fails(t).err, "not both")
	s.cli("sync", "work").fails(t)
}

func TestSyncDoesNotWriteThroughLinks(t *testing.T) {
	s := newSandbox(t)
	s.cli("create", "work").ok(t)
	shared := filepath.Join(s.home, ".claude", "skills")
	s.write(filepath.Join(shared, "kept", "SKILL.md"), "the main one")
	if err := os.Symlink(shared, filepath.Join(s.idir, "work", "skills")); err != nil {
		t.Skip("no symlinks here:", err)
	}
	s.cli("create", "src").ok(t)
	s.write(filepath.Join(s.idir, "src", "skills", "kept", "SKILL.md"), "other")
	contains(t, s.cli("sync", "src", "work", "skills/kept").fails(t).err, "sync does not write there")
	if s.read(filepath.Join(shared, "kept", "SKILL.md")) != "the main one" {
		t.Fatal("sync wrote into main's skills")
	}
}
