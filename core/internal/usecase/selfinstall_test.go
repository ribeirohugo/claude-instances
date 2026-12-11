package usecase

import "testing"

type fakeInstaller struct {
	found     *Installation
	same      bool
	installed int
}

func (f *fakeInstaller) Find() (Installation, bool) {
	if f.found == nil {
		return Installation{}, false
	}
	return *f.found, true
}

func (f *fakeInstaller) Install(string) (string, error) {
	f.installed++
	return "/bin/claude-instances", nil
}

func (f *fakeInstaller) Uninstall() ([]string, error) { return nil, nil }
func (f *fakeInstaller) SameFile(_, _ string) bool    { return f.same }

func TestInstallDecisions(t *testing.T) {
	tests := []struct {
		name    string
		found   *Installation
		same    bool
		force   bool
		want    InstallAction
		install bool
	}{
		{"nothing installed", nil, false, false, Installed, true},
		{"older binary", &Installation{Version: "0.1.0", Kind: KindBinary}, false, false, Updated, true},
		{"same version", &Installation{Version: "0.2.0", Kind: KindBinary}, false, false, Skipped, false},
		{"newer binary is kept", &Installation{Version: "0.3.0", Kind: KindBinary}, false, false, Skipped, false},
		{"newer binary, forced", &Installation{Version: "0.3.0", Kind: KindBinary}, false, true, Updated, true},
		{"unknown version", &Installation{Kind: KindBinary}, false, false, Updated, true},
		// A 1.x script is replaced by 0.x core: scripts always count as older.
		{"script", &Installation{Version: "1.3.0", Kind: KindScript}, false, false, Updated, true},
		{"itself, even forced", &Installation{Version: "0.2.0", Kind: KindBinary}, true, true, Skipped, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := &fakeInstaller{found: tt.found, same: tt.same}
			s := &SelfInstall{Installer: f, Executable: "/tmp/claude-instances", Version: "0.2.0"}
			res, err := s.Install(tt.force)
			if err != nil {
				t.Fatal(err)
			}
			if res.Action != tt.want || (f.installed > 0) != tt.install {
				t.Fatalf("action %s (installed %d), want %s (install %v)", res.Action, f.installed, tt.want, tt.install)
			}
		})
	}
}
