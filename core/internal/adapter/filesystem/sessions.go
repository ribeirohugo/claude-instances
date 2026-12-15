package filesystem

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
	"github.com/ribeirohugo/claude-instances/core/internal/usecase"
)

// Sessions reads the conversations Claude Code keeps in a config folder:
// projects/<folder>/<session id>.jsonl, one JSON record per line. The format
// is Claude Code's own and changes between versions, so every field is
// optional and unknown records are skipped.
type Sessions struct{}

const (
	// headBytes and tailBytes bound how much of a transcript List reads.
	// Transcripts can be hundreds of megabytes; what a list needs (the folder,
	// the first prompt and the title) sits at the start and at the end.
	headBytes = 4 << 20
	tailBytes = 512 << 10
	// readBuffer is the line reader's buffer; longer lines are put together
	// from several reads.
	readBuffer = 256 << 10
)

// record is one line of a transcript, with only the fields read here.
type record struct {
	Type             string `json:"type"`
	Subtype          string `json:"subtype"`
	Timestamp        string `json:"timestamp"`
	Cwd              string `json:"cwd"`
	GitBranch        string `json:"gitBranch"`
	IsSidechain      bool   `json:"isSidechain"`
	IsMeta           bool   `json:"isMeta"`
	IsCompactSummary bool   `json:"isCompactSummary"`
	Message          *struct {
		ID      string          `json:"id"`
		Content json.RawMessage `json:"content"`
	} `json:"message"`
	Content     json.RawMessage `json:"content"`
	AITitle     string          `json:"aiTitle"`
	CustomTitle string          `json:"customTitle"`
	LastPrompt  string          `json:"lastPrompt"`
	Summary     string          `json:"summary"`
}

// block is one part of a message's content.
type block struct {
	Type      string          `json:"type"`
	Text      string          `json:"text"`
	Thinking  string          `json:"thinking"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"`
	ToolUseID string          `json:"tool_use_id"`
	Content   json.RawMessage `json:"content"`
	IsError   bool            `json:"is_error"`
}

func (r *record) time() time.Time {
	t, _ := time.Parse(time.RFC3339Nano, r.Timestamp)
	return t
}

// ---- reading lines ------------------------------------------------------------

var typePrefix = []byte(`{"type":"`)

// recordType reads the type of a record that starts with it, as Claude Code's
// bookkeeping records do; "" when the line starts with something else.
func recordType(start []byte) string {
	if !bytes.HasPrefix(start, typePrefix) {
		return ""
	}
	rest := start[len(typePrefix):]
	if end := bytes.IndexByte(rest, '"'); end > 0 {
		return string(rest[:end])
	}
	return ""
}

// eachRecord calls fn with every record in r whose type is in want. Records
// that start with another type are skipped without being decoded (the large
// ones, such as API request copies, do). Lines that are not JSON are
// skipped. fn returns false to stop.
func eachRecord(r io.Reader, want map[string]bool, fn func(rec *record) bool) error {
	br := bufio.NewReaderSize(r, readBuffer)
	var line []byte
	for {
		chunk, err := br.ReadSlice('\n')
		skip := false
		if t := recordType(chunk); t != "" && !want[t] {
			skip = true
		}
		if skip {
			for errors.Is(err, bufio.ErrBufferFull) {
				_, err = br.ReadSlice('\n')
			}
		} else {
			line = append(line[:0], chunk...)
			for errors.Is(err, bufio.ErrBufferFull) {
				chunk, err = br.ReadSlice('\n')
				line = append(line, chunk...)
			}
			if len(bytes.TrimSpace(line)) > 0 {
				var rec record
				if json.Unmarshal(line, &rec) == nil && want[rec.Type] && !fn(&rec) {
					return nil
				}
			}
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

// ---- list --------------------------------------------------------------------

// List returns the sessions of the config folder, newest first. Only the start
// and the end of each transcript are read.
func (Sessions) List(configDir string) ([]domain.Session, error) {
	root := filepath.Join(configDir, "projects")
	folders, err := os.ReadDir(root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	live := liveSessions(configDir)
	var out []domain.Session
	for _, folder := range folders {
		if !folder.IsDir() {
			continue
		}
		files, err := os.ReadDir(filepath.Join(root, folder.Name()))
		if err != nil {
			continue
		}
		for _, f := range files {
			id, ok := strings.CutSuffix(f.Name(), ".jsonl")
			if !ok || !domain.IsSessionID(id) || !f.Type().IsRegular() {
				continue
			}
			s, err := summarize(filepath.Join(root, folder.Name(), f.Name()), id)
			if err != nil || (s.FirstPrompt == "" && s.Title == "") {
				// Unreadable, or nothing was ever said (Claude Code started and closed).
				continue
			}
			s.Live = live[id]
			out = append(out, s)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Updated.After(out[j].Updated) })
	return out, nil
}

var headTypes = map[string]bool{"user": true, "ai-title": true, "custom-title": true, "summary": true}
var tailTypes = map[string]bool{"ai-title": true, "custom-title": true, "last-prompt": true, "summary": true}

// summarize reads what a list shows about one transcript.
func summarize(path, id string) (domain.Session, error) {
	f, err := os.Open(path) //nolint:gosec // a transcript in a config folder.
	if err != nil {
		return domain.Session{}, err
	}
	defer func() { _ = f.Close() }()
	st, err := f.Stat()
	if err != nil {
		return domain.Session{}, err
	}
	s := domain.Session{ID: id, File: path, SizeBytes: st.Size(), Updated: st.ModTime()}
	var aiTitle, customTitle, summary string

	err = eachRecord(io.LimitReader(f, headBytes), headTypes, func(r *record) bool {
		switch r.Type {
		case "ai-title":
			aiTitle = firstNonEmpty(r.AITitle, aiTitle)
		case "custom-title":
			customTitle = firstNonEmpty(r.CustomTitle, customTitle)
		case "summary":
			summary = firstNonEmpty(r.Summary, summary)
		case "user":
			if r.IsSidechain {
				return true
			}
			if s.Cwd == "" {
				s.Cwd, s.GitBranch = r.Cwd, r.GitBranch
			}
			if s.Started.IsZero() {
				s.Started = r.time()
			}
			if s.FirstPrompt == "" && !r.IsMeta && !r.IsCompactSummary && r.Message != nil {
				s.FirstPrompt = promptText(r.Message.Content)
			}
		}
		return s.FirstPrompt == "" || s.Cwd == ""
	})
	if err != nil {
		return s, err
	}

	if st.Size() > headBytes {
		start := st.Size() - tailBytes
		if start < headBytes {
			start = headBytes
		}
		if _, err := f.Seek(start, io.SeekStart); err != nil {
			return s, err
		}
		// The first line read from the middle of the file is cut; it is not
		// JSON and is skipped.
		err = eachRecord(f, tailTypes, func(r *record) bool {
			switch r.Type {
			case "ai-title":
				aiTitle = firstNonEmpty(r.AITitle, aiTitle)
			case "custom-title":
				customTitle = firstNonEmpty(r.CustomTitle, customTitle)
			case "summary":
				summary = firstNonEmpty(r.Summary, summary)
			case "last-prompt":
				s.LastPrompt = firstNonEmpty(oneLine(r.LastPrompt), s.LastPrompt)
			}
			return true
		})
		if err != nil {
			return s, err
		}
	} else if _, err := f.Seek(0, io.SeekStart); err == nil {
		// Small file: the end was read already, but not the records only the tail looks at.
		_ = eachRecord(f, map[string]bool{"last-prompt": true, "ai-title": true, "custom-title": true}, func(r *record) bool {
			switch r.Type {
			case "ai-title":
				aiTitle = firstNonEmpty(r.AITitle, aiTitle)
			case "custom-title":
				customTitle = firstNonEmpty(r.CustomTitle, customTitle)
			case "last-prompt":
				s.LastPrompt = firstNonEmpty(oneLine(r.LastPrompt), s.LastPrompt)
			}
			return true
		})
	}
	s.Title = firstNonEmpty(customTitle, aiTitle, summary, clip(s.FirstPrompt, 100))
	return s, nil
}

// firstNonEmpty returns the first argument that is not empty. Callers pass the
// newest value first, so later records win.
func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v = strings.TrimSpace(v); v != "" {
			return v
		}
	}
	return ""
}

// promptText is what the user typed in a user message, or "" when it is not
// a typed prompt (a tool result, a slash command's output, a note).
func promptText(content json.RawMessage) string {
	if e, ok := classifyUserText(plainText(content)); ok && e.Kind == domain.EntryPrompt {
		return oneLine(e.Text)
	}
	return ""
}

// ---- transcript ----------------------------------------------------------------

var transcriptTypes = map[string]bool{"user": true, "assistant": true, "system": true}

// Read returns the entries of a transcript, in order. Tool inputs and results
// longer than maxText characters are cut (0: never).
func (Sessions) Read(path string, maxText int) ([]domain.Entry, error) {
	f, err := os.Open(path) //nolint:gosec // a transcript in a config folder.
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	var out []domain.Entry
	toolNames := map[string]string{}
	lastReply := ""
	err = eachRecord(f, transcriptTypes, func(r *record) bool {
		if r.IsSidechain {
			return true
		}
		for _, e := range entriesOf(r, toolNames, maxText) {
			// Claude Code writes each part of a reply as its own record; text
			// parts of one reply are shown as one.
			if e.Kind == domain.EntryReply && r.Message != nil && r.Message.ID != "" &&
				r.Message.ID == lastReply && len(out) > 0 && out[len(out)-1].Kind == domain.EntryReply {
				out[len(out)-1].Text += "\n\n" + e.Text
				continue
			}
			out = append(out, e)
		}
		if r.Type == "assistant" && r.Message != nil {
			lastReply = r.Message.ID
		} else {
			lastReply = ""
		}
		return true
	})
	return out, err
}

func entriesOf(r *record, toolNames map[string]string, maxText int) []domain.Entry {
	at := r.time()
	switch r.Type {
	case "system":
		if r.Subtype == "compact_boundary" {
			return []domain.Entry{{Kind: domain.EntryNotice, Time: at, Text: "Conversation compacted"}}
		}
		return nil
	case "assistant":
		if r.Message == nil {
			return nil
		}
		return assistantEntries(r.Message.Content, at, toolNames, maxText)
	case "user":
		if r.Message == nil || r.IsMeta {
			return nil
		}
		if r.IsCompactSummary {
			text := plainText(r.Message.Content)
			return []domain.Entry{{Kind: domain.EntrySummary, Time: at, Text: text}}
		}
		return userEntries(r.Message.Content, at, toolNames, maxText)
	}
	return nil
}

func assistantEntries(content json.RawMessage, at time.Time, toolNames map[string]string, maxText int) []domain.Entry {
	var blocks []block
	if json.Unmarshal(content, &blocks) != nil {
		var text string
		if json.Unmarshal(content, &text) == nil && strings.TrimSpace(text) != "" {
			return []domain.Entry{{Kind: domain.EntryReply, Time: at, Text: text}}
		}
		return nil
	}
	var out []domain.Entry
	for _, b := range blocks {
		switch b.Type {
		case "text":
			if strings.TrimSpace(b.Text) != "" {
				out = append(out, domain.Entry{Kind: domain.EntryReply, Time: at, Text: b.Text})
			}
		case "thinking":
			if strings.TrimSpace(b.Thinking) != "" {
				out = append(out, domain.Entry{Kind: domain.EntryThinking, Time: at, Text: b.Thinking})
			}
		case "tool_use", "server_tool_use":
			if b.ID != "" {
				toolNames[b.ID] = b.Name
			}
			text, cut := truncate(toolInput(b.Input), maxText)
			out = append(out, domain.Entry{Kind: domain.EntryToolCall, Time: at, Tool: b.Name, Text: text, Truncated: cut})
		}
	}
	return out
}

func userEntries(content json.RawMessage, at time.Time, toolNames map[string]string, maxText int) []domain.Entry {
	var text string
	if json.Unmarshal(content, &text) == nil {
		if e, ok := classifyUserText(text); ok {
			e.Time = at
			return []domain.Entry{e}
		}
		return nil
	}
	var blocks []block
	if json.Unmarshal(content, &blocks) != nil {
		return nil
	}
	var out []domain.Entry
	var prompt []string
	for _, b := range blocks {
		switch b.Type {
		case "tool_result":
			t, cut := truncate(resultText(b.Content), maxText)
			out = append(out, domain.Entry{Kind: domain.EntryToolResult, Time: at, Tool: toolNames[b.ToolUseID], Text: t, IsError: b.IsError, Truncated: cut})
		case "text":
			prompt = append(prompt, b.Text)
		case "image":
			prompt = append(prompt, "[image]")
		case "document":
			prompt = append(prompt, "[document]")
		}
	}
	if len(prompt) > 0 {
		if e, ok := classifyUserText(strings.Join(prompt, "\n")); ok {
			e.Time = at
			out = append(out, e)
		}
	}
	return out
}

var (
	commandName   = regexp.MustCompile(`(?s)<command-name>(.*?)</command-name>`)
	commandArgs   = regexp.MustCompile(`(?s)<command-args>(.*?)</command-args>`)
	commandOutput = regexp.MustCompile(`(?s)^\s*<local-command-(?:stdout|stderr)>(.*?)</local-command-(?:stdout|stderr)>\s*$`)
	taskSummary   = regexp.MustCompile(`(?s)<summary>(.*?)</summary>`)
	pastedTags    = regexp.MustCompile(`</?pasted_content[^>]*>`)
	ansiCodes     = regexp.MustCompile(`\x1b\[[0-9;]*[A-Za-z]`)
)

// classifyUserText sorts what Claude Code recorded as a user message: a
// typed prompt, a slash command, its output, or a note. It is false for
// text that is not worth showing.
func classifyUserText(text string) (domain.Entry, bool) {
	t := strings.TrimSpace(text)
	switch {
	case t == "":
		return domain.Entry{}, false
	case strings.HasPrefix(t, "<local-command-caveat>"), strings.HasPrefix(t, "<system-reminder>"):
		return domain.Entry{}, false
	case strings.Contains(t, "<command-name>"):
		cmd := ""
		if m := commandName.FindStringSubmatch(t); m != nil {
			cmd = strings.TrimSpace(m[1])
		}
		if m := commandArgs.FindStringSubmatch(t); m != nil && strings.TrimSpace(m[1]) != "" {
			cmd += " " + strings.TrimSpace(m[1])
		}
		return domain.Entry{Kind: domain.EntryCommand, Text: cmd}, cmd != ""
	case commandOutput.MatchString(t):
		out := strings.TrimSpace(ansiCodes.ReplaceAllString(commandOutput.FindStringSubmatch(t)[1], ""))
		return domain.Entry{Kind: domain.EntryCommandOutput, Text: out}, out != ""
	case strings.HasPrefix(t, "<task-notification>"):
		note := "Background task finished"
		if m := taskSummary.FindStringSubmatch(t); m != nil {
			note = strings.TrimSpace(m[1])
		}
		return domain.Entry{Kind: domain.EntryNotice, Text: note}, true
	case strings.HasPrefix(t, "[Request interrupted"):
		return domain.Entry{Kind: domain.EntryNotice, Text: strings.Trim(t, "[]")}, true
	}
	return domain.Entry{Kind: domain.EntryPrompt, Text: strings.TrimSpace(pastedTags.ReplaceAllString(t, ""))}, true
}

// plainText joins the text of a message's content.
func plainText(content json.RawMessage) string {
	var text string
	if json.Unmarshal(content, &text) == nil {
		return text
	}
	var blocks []block
	_ = json.Unmarshal(content, &blocks)
	var parts []string
	for _, b := range blocks {
		if b.Type == "text" {
			parts = append(parts, b.Text)
		}
	}
	return strings.Join(parts, "\n")
}

// resultText is the text of a tool result, which is a string or a list of blocks.
func resultText(content json.RawMessage) string {
	var text string
	if json.Unmarshal(content, &text) == nil {
		return text
	}
	var blocks []block
	if json.Unmarshal(content, &blocks) != nil {
		return ""
	}
	var parts []string
	for _, b := range blocks {
		switch b.Type {
		case "text":
			parts = append(parts, b.Text)
		case "image":
			parts = append(parts, "[image]")
		default:
			parts = append(parts, "["+b.Type+"]")
		}
	}
	return strings.Join(parts, "\n")
}

// toolInputKeys are the inputs that say best what a tool call did.
var toolInputKeys = []string{"command", "file_path", "notebook_path", "path", "pattern", "url", "query", "skill", "description", "prompt"}

// toolInput sums up a tool's input: its most telling field, else the JSON.
func toolInput(input json.RawMessage) string {
	var fields map[string]json.RawMessage
	if json.Unmarshal(input, &fields) == nil {
		for _, k := range toolInputKeys {
			var v string
			if json.Unmarshal(fields[k], &v) == nil && strings.TrimSpace(v) != "" {
				return v
			}
		}
	}
	var compact bytes.Buffer
	if json.Compact(&compact, input) == nil {
		return compact.String()
	}
	return string(input)
}

// truncate cuts text to max characters (0: no limit).
func truncate(text string, maxChars int) (string, bool) {
	if maxChars <= 0 || utf8.RuneCountInString(text) <= maxChars {
		return text, false
	}
	r := []rune(text)
	return string(r[:maxChars]), true
}

// oneLine joins the lines of text with spaces.
func oneLine(text string) string { return strings.Join(strings.Fields(text), " ") }

// clip shortens text to n characters, with an ellipsis.
func clip(text string, n int) string {
	if utf8.RuneCountInString(text) <= n {
		return text
	}
	return string([]rune(text)[:n-1]) + "…"
}

// ---- search --------------------------------------------------------------------

// Search counts the prompts and replies of a transcript that contain query
// (case ignored) and returns a snippet around the first match.
func (Sessions) Search(path, query string) (usecase.SearchHit, error) {
	f, err := os.Open(path) //nolint:gosec // a transcript in a config folder.
	if err != nil {
		return usecase.SearchHit{}, err
	}
	defer func() { _ = f.Close() }()
	q := strings.ToLower(query)
	var hit usecase.SearchHit
	toolNames := map[string]string{}
	err = eachRecord(f, map[string]bool{"user": true, "assistant": true}, func(r *record) bool {
		if r.IsSidechain {
			return true
		}
		for _, e := range entriesOf(r, toolNames, 1) {
			if !e.IsMessage() && e.Kind != domain.EntryCommand {
				continue
			}
			lower := strings.ToLower(e.Text)
			n := strings.Count(lower, q)
			if n == 0 {
				continue
			}
			if hit.Matches == 0 {
				hit.Snippet = snippet(e.Text, lower, q)
			}
			hit.Matches += n
		}
		return true
	})
	return hit, err
}

// snippet is the text around the first match, on one line.
func snippet(text, lower, q string) string {
	const around = 60
	i := strings.Index(lower, q)
	if i < 0 || len(lower) != len(text) {
		// Lowercasing changed the byte length; fall back to the start.
		return clip(oneLine(text), 2*around)
	}
	start, end := i-around, i+len(q)+around
	prefix, suffix := "…", "…"
	if start <= 0 {
		start, prefix = 0, ""
	}
	if end >= len(text) {
		end, suffix = len(text), ""
	}
	for start > 0 && !utf8.RuneStart(text[start]) {
		start--
	}
	for end < len(text) && !utf8.RuneStart(text[end]) {
		end++
	}
	return prefix + oneLine(text[start:end]) + suffix
}

// ---- delete --------------------------------------------------------------------

// Delete removes a session: its transcript, the folder next to it (subagent
// transcripts, large tool results) and what Claude Code keeps about it
// elsewhere in the config folder (file checkpoints, environment, to-dos). It
// returns what it deleted.
func (Sessions) Delete(configDir string, s domain.Session) ([]string, error) {
	if !domain.IsSessionID(s.ID) {
		return nil, fmt.Errorf("invalid session id '%s'", s.ID)
	}
	projects := filepath.Join(configDir, "projects")
	rel, err := filepath.Rel(projects, s.File)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.Base(s.File) != s.ID+".jsonl" {
		return nil, fmt.Errorf("%s is not a transcript in %s", s.File, projects)
	}
	targets := []string{
		s.File,
		strings.TrimSuffix(s.File, ".jsonl"),
		filepath.Join(configDir, "file-history", s.ID),
		filepath.Join(configDir, "session-env", s.ID),
	}
	todos, _ := filepath.Glob(filepath.Join(configDir, "todos", s.ID+"-*.json"))
	targets = append(targets, todos...)

	var deleted []string
	for _, p := range targets {
		if _, err := os.Lstat(p); err != nil {
			continue
		}
		if err := os.RemoveAll(p); err != nil {
			return deleted, err
		}
		deleted = append(deleted, p)
	}
	return deleted, nil
}

// ---- live sessions ---------------------------------------------------------------

// liveSessions returns the IDs of the sessions a running Claude Code has
// open. Claude Code writes sessions/<pid>.json while it runs; files of
// processes that are gone are left behind, so the process is checked too,
// and on Windows its start time, in case its id was given to another process.
func liveSessions(configDir string) map[string]bool {
	out := map[string]bool{}
	files, _ := filepath.Glob(filepath.Join(configDir, "sessions", "*.json"))
	for _, f := range files {
		data, err := os.ReadFile(f) //nolint:gosec // Claude Code's own file.
		if err != nil {
			continue
		}
		var info struct {
			Pid       int    `json:"pid"`
			SessionID string `json:"sessionId"`
			ProcStart string `json:"procStart"`
		}
		if json.Unmarshal(data, &info) != nil || info.Pid <= 0 || info.SessionID == "" {
			continue
		}
		if processAlive(info.Pid, info.ProcStart) {
			out[info.SessionID] = true
		}
	}
	return out
}
