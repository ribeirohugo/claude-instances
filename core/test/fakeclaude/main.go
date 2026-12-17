// Command fakeclaude stands in for Claude Code in tests: it prints the
// environment it was started with, its arguments and its folder, and exits with the
// code in FAKE_CLAUDE_EXIT.
package main

import (
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
)

// answerHi plays Claude Code for 'hi' when FAKE_HI_LOG names a file: it logs
// its arguments and input there, and reports the login and the plan usage
// given in FAKE_LOGIN and FAKE_USAGE. A prompt ends with the code in FAKE_HI_EXIT.
func answerHi() bool {
	log := os.Getenv("FAKE_HI_LOG")
	if log == "" {
		return false
	}
	input, _ := io.ReadAll(os.Stdin)
	f, err := os.OpenFile(log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600) //nolint:gosec // a path of the test.
	if err != nil {
		panic(err)
	}
	_, _ = fmt.Fprintf(f, "%s|%s|%s\n", os.Getenv("CLAUDE_CONFIG_DIR"), strings.Join(os.Args[1:], " "), input)
	_ = f.Close()
	switch {
	case len(os.Args) > 1 && os.Args[1] == "auth":
		fmt.Println(os.Getenv("FAKE_LOGIN"))
	case string(input) == "/usage":
		fmt.Println(`{"type":"system","subtype":"init"}`)
		fmt.Println(os.Getenv("FAKE_USAGE"))
	default:
		fmt.Println("the answer")
		code, _ := strconv.Atoi(os.Getenv("FAKE_HI_EXIT"))
		os.Exit(code)
	}
	return true
}

func main() {
	if answerHi() {
		return
	}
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
