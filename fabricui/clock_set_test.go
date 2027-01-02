// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"
	"unsafe"
)

// beforeTheClockWasSet is a time taken now while the system's clock was behind
// by d: its wall time is off, its monotonic reading is not. No public API makes
// one; the layout is time.Time's (src/time/time.go at go1.27.5).
func beforeTheClockWasSet(t *testing.T, d time.Duration) time.Time {
	t.Helper()
	at := time.Now()
	// The seconds of the wall time begin at bit 30.
	(*struct {
		wall uint64
		ext  int64
		loc  *time.Location
	})(unsafe.Pointer(&at)).wall -= uint64(d/time.Second) << 30
	if off := time.Now().Round(0).Sub(at.Round(0)); off < d || off > d+time.Minute {
		t.Fatalf("the wall time is off by %v, want %v", off, d)
	}
	if past := time.Since(at); past < 0 || past > time.Minute {
		t.Fatalf("the monotonic reading says %v ago", past)
	}
	return at
}

// A start noted before the system's clock was set is named by the clock as it
// is now: a small host boots with a clock of the past.
func TestStatus_NamesAStartByTheClockAsItIs(t *testing.T) {
	const behind = 400 * 24 * time.Hour
	at := beforeTheClockWasSet(t, behind)
	_, pending := pendingHandler(t, NewPendingNodeSwitch(NodePending{Reason: "starting", Since: at}), nil)
	_, warned := newTestHandler(t, testOptions{warnings: func(context.Context) []Warning { return []Warning{{Code: "late", Since: at}} }})
	_, daemon := newTestHandler(t, testOptions{operations: NewMemoryOperations(3, OperationInfo{StartedAt: at})})
	for _, c := range []struct {
		what, path string
		mux        http.Handler
		since      func(body []byte) (string, error)
	}{
		{"pending_since", "/node/status", pending, func(b []byte) (string, error) {
			var st struct {
				Since string `json:"pending_since"`
			}
			err := json.Unmarshal(b, &st)
			return st.Since, err
		}},
		{"a warning's since", "/node/status", warned, func(b []byte) (string, error) {
			var st struct {
				Warnings []struct {
					Since string `json:"since"`
				} `json:"warnings"`
			}
			if err := json.Unmarshal(b, &st); err != nil || len(st.Warnings) != 1 {
				return "", err
			}
			return st.Warnings[0].Since, nil
		}},
		{"started_at", "/operation/info", daemon, func(b []byte) (string, error) {
			var st struct {
				Since string `json:"started_at"`
			}
			err := json.Unmarshal(b, &st)
			return st.Since, err
		}},
	} {
		body := do(t, c.mux, http.MethodGet, c.path, "").Body.Bytes()
		s, err := c.since(body)
		if err != nil {
			t.Fatal(err)
		}
		got, err := time.Parse(time.RFC3339, s)
		if err != nil || time.Since(got).Abs() > time.Minute {
			t.Errorf("%s is %q, want now (%v): %s", c.what, s, err, body)
		}
	}
}
