// Command fakeclaude stands in for Claude Code in tests: it prints the
// environment it was started with, its arguments and its folder, and exits with the
// code in FAKE_CLAUDE_EXIT.
package main

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

func main() {
	for _, key := range []string{"CLAUDE_CONFIG_DIR", "CLAUDE_INSTANCE"} {
		v, ok := os.LookupEnv(key)
		if !ok {
			v = "<unset>"
		}
		fmt.Printf("%s=%s\n", key, v)
	}
	fmt.Printf("ARGS=%s\n", strings.Join(os.Args[1:], " "))
	if wd, err := os.Getwd(); err == nil {
		fmt.Printf("PWD=%s\n", wd)
	}
	code, _ := strconv.Atoi(os.Getenv("FAKE_CLAUDE_EXIT"))
	os.Exit(code)
}
