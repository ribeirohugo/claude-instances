package filesystem

import (
	"os"
	"regexp"
	"time"

	"github.com/ribeirohugo/claude-instances/core/internal/domain"
)

// State reads Claude Code's state file (.claude.json).
type State struct{}

var (
	emailField = regexp.MustCompile(`"emailAddress"\s*:\s*"([^"]*)"`)
	orgField   = regexp.MustCompile(`"organizationName"\s*:\s*"([^"]*)"`)
)

// Read returns the account in the state file and when the file last changed.
// The fields are found by pattern rather than by decoding the file: it can
// be large, and only these two values are needed.
func (State) Read(path string) (domain.Account, time.Time) {
	st, err := os.Stat(path)
	if err != nil || !st.Mode().IsRegular() {
		return domain.Account{}, time.Time{}
	}
	data, err := os.ReadFile(path) //nolint:gosec // Claude Code's own state file.
	if err != nil {
		return domain.Account{}, st.ModTime()
	}
	var acct domain.Account
	if m := emailField.FindSubmatch(data); m != nil {
		acct.Email = string(m[1])
	}
	if m := orgField.FindSubmatch(data); m != nil {
		acct.Org = string(m[1])
	}
	return acct, st.ModTime()
}
