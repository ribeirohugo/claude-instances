package filesystem

import (
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
)

const testID = "6f2184d9-5015-40b7-8070-1e0a183c98f4"

// transcript is a small session in the format Claude Code writes.
var transcript = strings.Join([]string{
	`{"type":"mode","mode":"normal","sessionId":"` + testID + `"}`,
	`{"type":"api-request-blob","sessionId":"x","message":{"role":"user","content":"` + strings.Repeat("big ", 100000) + `"}}`,
	`{"parentUuid":null,"isSidechain":false,"type":"user","message":{"role":"user","content":"<command-name>/effort</command-name>\n<command-message>effort</command-message>\n<command-args>max</command-args>"},"timestamp":"2026-12-15T10:50:00.000Z","cwd":"/work/app","gitBranch":"main"}`,
	`{"parentUuid":"a","isSidechain":false,"type":"user","message":{"role":"user","content":"<local-command-caveat>Caveat</local-command-caveat>"},"isMeta":true,"timestamp":"2026-12-15T10:50:00.000Z","cwd":"/work/app"}`,
	`{"parentUuid":"a","isSidechain":false,"type":"user","message":{"role":"user","content":"<local-command-stdout>Set effort level to max</local-command-stdout>"},"timestamp":"2026-12-15T10:50:01.000Z","cwd":"/work/app"}`,
	`{"parentUuid":"b","isSidechain":false,"type":"user","message":{"role":"user","content":"Why is the VPN gone?"},"timestamp":"2026-12-15T10:52:41.590Z","cwd":"/work/app","gitBranch":"main"}`,
	`{"type":"attachment","isSidechain":false,"attachment":{"type":"environment"},"timestamp":"2026-12-15T10:52:41.600Z"}`,
	`{"parentUuid":"c","isSidechain":false,"type":"assistant","message":{"id":"msg_1","role":"assistant","content":[{"type":"thinking","thinking":"Let me look."}]},"timestamp":"2026-12-15T10:52:45.000Z"}`,
	`{"parentUuid":"c","isSidechain":false,"type":"assistant","message":{"id":"msg_1","role":"assistant","content":[{"type":"text","text":"I'll check."}]},"timestamp":"2026-12-15T10:52:45.000Z"}`,
	`{"parentUuid":"c","isSidechain":false,"type":"assistant","message":{"id":"msg_1","role":"assistant","content":[{"type":"text","text":"One moment."}]},"timestamp":"2026-12-15T10:52:45.000Z"}`,
	`{"parentUuid":"c","isSidechain":false,"type":"assistant","message":{"id":"msg_1","role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"Bash","input":{"command":"Get-VpnConnection","description":"list"}}]},"timestamp":"2026-12-15T10:52:46.000Z"}`,
	`{"parentUuid":"d","isSidechain":false,"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"Isep  Disconnected","is_error":false}]},"timestamp":"2026-12-15T10:52:47.000Z"}`,
	`{"parentUuid":"d","isSidechain":true,"type":"user","message":{"role":"user","content":"subagent prompt about vpn"},"timestamp":"2026-12-15T10:52:48.000Z"}`,
	`{"parentUuid":"e","isSidechain":false,"type":"assistant","message":{"id":"msg_2","role":"assistant","content":[{"type":"text","text":"The VPN is still saved."}]},"timestamp":"2026-12-15T10:53:00.000Z"}`,
	`{"parentUuid":"f","isSidechain":false,"type":"user","message":{"role":"user","content":[{"type":"text","text":"[Request interrupted by user]"}]},"timestamp":"2026-12-15T10:53:01.000Z"}`,
	`not json`,
	`{"type":"ai-title","aiTitle":"Old title","sessionId":"` + testID + `"}`,
	`{"type":"last-prompt","lastPrompt":"Why is the\nVPN gone?","sessionId":"` + testID + `"}`,
	`{"type":"ai-title","aiTitle":"Missing VPN connection","sessionId":"` + testID + `"}`,
}, "\n") + "\n"

func writeTranscript(t *testing.T, configDir, folder, id, text string) string {
	t.Helper()
	p := filepath.Join(configDir, "projects", folder, id+".jsonl")
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestSessionsList(t *testing.T) {
	dir := t.TempDir()
	file := writeTranscript(t, dir, "-work-app", testID, transcript)
	// Not sessions: a file that is not named by an id, and a session in which nothing was said.
	writeTranscript(t, dir, "-work-app", "notes", transcript)
	writeTranscript(t, dir, "-work-app", "11111111-2222-3333-4444-555555555555", `{"type":"mode","mode":"normal"}`+"\n")

	list, err := Sessions{}.List(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 {
		t.Fatalf("got %d sessions, want 1: %+v", len(list), list)
	}
	s := list[0]
	if s.ID != testID || s.File != file || s.Cwd != "/work/app" || s.GitBranch != "main" {
		t.Fatalf("session = %+v", s)
	}
	if s.Title != "Missing VPN connection" || s.FirstPrompt != "Why is the VPN gone?" || s.LastPrompt != "Why is the VPN gone?" {
		t.Fatalf("title %q, first %q, last %q", s.Title, s.FirstPrompt, s.LastPrompt)
	}
	if s.Started.IsZero() || s.SizeBytes == 0 || s.Live {
		t.Fatalf("session = %+v", s)
	}

	empty, err := Sessions{}.List(filepath.Join(dir, "missing"))
	if err != nil || len(empty) != 0 {
		t.Fatalf("missing folder: %v %v", empty, err)
	}
}

func TestSessionsListTitleFallsBackToPrompt(t *testing.T) {
	dir := t.TempDir()
	writeTranscript(t, dir, "p", testID,
		`{"type":"user","isSidechain":false,"message":{"role":"user","content":"Fix the build"},"cwd":"/p","timestamp":"2026-12-15T10:00:00Z"}`+"\n")
	list, _ := Sessions{}.List(dir)
	if len(list) != 1 || list[0].Title != "Fix the build" {
		t.Fatalf("list = %+v", list)
	}
}

func TestSessionsRead(t *testing.T) {
	dir := t.TempDir()
	file := writeTranscript(t, dir, "-work-app", testID, transcript)
	entries, err := Sessions{}.Read(file, 5)
	if err != nil {
		t.Fatal(err)
	}
	type want struct {
		kind domain.EntryKind
		text string
	}
	expected := []want{
		{domain.EntryCommand, "/effort max"},
		{domain.EntryCommandOutput, "Set effort level to max"},
		{domain.EntryPrompt, "Why is the VPN gone?"},
		{domain.EntryThinking, "Let me look."},
		{domain.EntryReply, "I'll check.\n\nOne moment."},
		{domain.EntryToolCall, "Get-V"},
		{domain.EntryToolResult, "Isep "},
		{domain.EntryReply, "The VPN is still saved."},
		{domain.EntryNotice, "Request interrupted by user"},
	}
	if len(entries) != len(expected) {
		t.Fatalf("got %d entries, want %d: %+v", len(entries), len(expected), entries)
	}
	for i, w := range expected {
		if entries[i].Kind != w.kind || entries[i].Text != w.text {
			t.Errorf("entry %d = %s %q, want %s %q", i, entries[i].Kind, entries[i].Text, w.kind, w.text)
		}
	}
	if call := entries[5]; call.Tool != "Bash" || !call.Truncated {
		t.Errorf("tool call = %+v", call)
	}
	if res := entries[6]; res.Tool != "Bash" || !res.Truncated || res.IsError {
		t.Errorf("tool result = %+v", res)
	}
	if entries[2].Time.IsZero() {
		t.Error("prompt has no time")
	}

	all, _ := Sessions{}.Read(file, 0)
	if all[5].Text != "Get-VpnConnection" || all[5].Truncated {
		t.Errorf("uncut tool call = %+v", all[5])
	}
}

func TestSessionsSearch(t *testing.T) {
	dir := t.TempDir()
	file := writeTranscript(t, dir, "-work-app", testID, transcript)
	hit, err := Sessions{}.Search(file, "vpn")
	if err != nil {
		t.Fatal(err)
	}
	// The prompt and the last reply; not the tool output, the subagent or the title.
	if hit.Matches != 2 || hit.Snippet != "Why is the VPN gone?" {
		t.Fatalf("hit = %+v", hit)
	}
	if hit, _ := (Sessions{}).Search(file, "Disconnected"); hit.Matches != 0 {
		t.Fatalf("tool output should not match: %+v", hit)
	}
}

func TestSnippet(t *testing.T) {
	text := strings.Repeat("a", 100) + " needle " + strings.Repeat("b", 100)
	got := snippet(text, strings.ToLower(text), "needle")
	if !strings.HasPrefix(got, "…") || !strings.HasSuffix(got, "…") || !strings.Contains(got, "needle") {
		t.Fatalf("snippet = %q", got)
	}
}

func TestSessionsDelete(t *testing.T) {
	dir := t.TempDir()
	file := writeTranscript(t, dir, "-work-app", testID, transcript)
	other := writeTranscript(t, dir, "-work-app", "11111111-2222-3333-4444-555555555555", transcript)
	related := []string{
		filepath.Join(dir, "projects", "-work-app", testID, "subagents", "a.jsonl"),
		filepath.Join(dir, "file-history", testID, "f@v1"),
		filepath.Join(dir, "session-env", testID, "env"),
		filepath.Join(dir, "todos", testID+"-agent-"+testID+".json"),
	}
	for _, p := range related {
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	keep := filepath.Join(dir, "todos", "11111111-2222-3333-4444-555555555555-agent-x.json")
	if err := os.WriteFile(keep, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}

	deleted, err := Sessions{}.Delete(dir, domain.Session{ID: testID, File: file})
	if err != nil {
		t.Fatal(err)
	}
	if len(deleted) != 5 {
		t.Fatalf("deleted %v", deleted)
	}
	for _, p := range append(related, file) {
		if _, err := os.Stat(p); err == nil {
			t.Errorf("still there: %s", p)
		}
	}
	for _, p := range []string{other, keep} {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("deleted another session's file: %s", p)
		}
	}

	// Only transcripts in the config folder, named by their id.
	outside := filepath.Join(t.TempDir(), testID+".jsonl")
	if _, err := (Sessions{}).Delete(dir, domain.Session{ID: testID, File: outside}); err == nil {
		t.Fatal("deleted a file outside the config folder")
	}
	if _, err := (Sessions{}).Delete(dir, domain.Session{ID: "../x", File: other}); err == nil {
		t.Fatal("accepted a bad id")
	}
}

func TestLiveSessions(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "sessions"), 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(name, text string) {
		if err := os.WriteFile(filepath.Join(dir, "sessions", name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("1.json", `{"pid":`+strconv.Itoa(os.Getpid())+`,"sessionId":"`+testID+`"}`)
	write("2.json", `{"pid":999999999,"sessionId":"gone"}`)
	write("3.json", `not json`)
	if runtime.GOOS == "windows" {
		// The same id, but a process started at another time.
		write("4.json", `{"pid":`+strconv.Itoa(os.Getpid())+`,"sessionId":"reused","procStart":"1"}`)
	}
	live := liveSessions(dir)
	if !live[testID] || live["gone"] || len(live) != 1 {
		t.Fatalf("live = %v", live)
	}
}
