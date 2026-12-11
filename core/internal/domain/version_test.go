package domain

import "testing"

func TestCompareVersions(t *testing.T) {
	tests := []struct {
		a, b string
		want int // sign only
	}{
		{"1.3.0", "2.0.0", -1},
		{"2.0.0", "1.3.0", 1},
		{"2.0.0", "2.0.0", 0},
		{"v2.0.0", "2.0.0", 0},
		{"2.0", "2.0.0", 0},
		{"2.0.1", "2.0.0-dev", 1},
		{"", "1.0.0", -1},
		{"1.0.0", "", 1},
		{"1.10.0", "1.9.0", 1},
	}
	for _, tt := range tests {
		got := CompareVersions(tt.a, tt.b)
		if (got < 0) != (tt.want < 0) || (got > 0) != (tt.want > 0) {
			t.Errorf("CompareVersions(%q, %q) = %d, want sign %d", tt.a, tt.b, got, tt.want)
		}
	}
}
