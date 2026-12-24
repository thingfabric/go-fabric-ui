// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

// Options.HostSecrets (issue 100, contract 0.17.0): the host's secrets
// reach an admin's status only, and nothing else of the handler.

const sampleSecretValue = "ws://localhost:5580/ws?token=example-token"

// sampleHostSecrets are the secrets of the node-status.200-secrets
// fixture: one with a hint, one without.
func sampleHostSecrets(context.Context) []HostSecret {
	return []HostSecret{
		{Label: "API URL", Value: sampleSecretValue, Hint: "Paste it into the Matter integration."},
		{Label: "API token", Value: "example-token"},
	}
}

// statusAs sends GET path with hdr and decodes host_secrets; present
// reports whether the field was in the body at all.
func statusAs(t *testing.T, mux http.Handler, path string, hdr map[string]string) (secrets []HostSecret, present bool, rec *httptest.ResponseRecorder) {
	t.Helper()
	req := httptest.NewRequestWithContext(context.Background(), http.MethodGet, DefaultPrefix+path, nil)
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d; body %s", rec.Code, rec.Body)
	}
	var body map[string]json.RawMessage
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	raw, present := body["host_secrets"]
	if present {
		if err := json.Unmarshal(raw, &secrets); err != nil {
			t.Fatal(err)
		}
	}
	return secrets, present, rec
}

func TestHostSecrets_AdminStatusFixture(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{admin: func(*http.Request) bool { return true }, hostSecrets: sampleHostSecrets})
	rec := runFixture(t, mux, "node-status.200-secrets")
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control %q, want no-store", got)
	}
}

func TestHostSecrets_AdminOnly(t *testing.T) {
	var calls atomic.Int32
	hook := func(ctx context.Context) []HostSecret { calls.Add(1); return sampleHostSecrets(ctx) }
	var logged bytes.Buffer
	_, mux := newTestHandler(t, testOptions{hostSecrets: hook, log: &logged, admin: func(*http.Request) bool { return true }})

	admin := map[string]string{RequestHeader: "1"}
	if s, ok, _ := statusAs(t, mux, "/node/status", admin); !ok || len(s) != 2 || s[0].Value != sampleSecretValue {
		t.Fatalf("admin: host_secrets %v (present %v)", s, ok)
	}
	if calls.Load() != 1 {
		t.Fatalf("hook asked %d times for one admin request", calls.Load())
	}

	refused := map[string]map[string]string{
		"no request header": {},
		"foreign origin":    {RequestHeader: "1", "Origin": "https://evil.example"},
		"origin null":       {RequestHeader: "1", "Origin": "null"},
	}
	for name, hdr := range refused {
		s, ok, rec := statusAs(t, mux, "/node/status", hdr)
		if ok || strings.Contains(rec.Body.String(), "example-token") {
			t.Fatalf("%s: host_secrets %v served to a request without admin rights", name, s)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("hook asked %d times; a request without admin rights must not ask it", calls.Load())
	}
	if strings.Contains(logged.String(), "example-token") {
		t.Fatalf("a secret reached the log: %s", logged.String())
	}
}

// In host mode the host's Admin decides; a read-only operator gets none.
func TestHostSecrets_HostModeReadOnly(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{admin: func(*http.Request) bool { return false }, hostSecrets: sampleHostSecrets})
	if s, ok, _ := statusAs(t, mux, "/node/status", map[string]string{RequestHeader: "1"}); ok {
		t.Fatalf("read-only: host_secrets %v", s)
	}
}

// In token mode the status hands the token to every reader, so the token
// gates no long-lived secret: the hook is never asked, as the onboarding
// codes are served in host mode only.
func TestHostSecrets_TokenModeNeverServes(t *testing.T) {
	var calls atomic.Int32
	hook := func(ctx context.Context) []HostSecret { calls.Add(1); return sampleHostSecrets(ctx) }
	_, mux := newTestHandler(t, testOptions{hostSecrets: hook})
	if s, ok, _ := statusAs(t, mux, "/node/status", map[string]string{TokenHeader: testToken, RequestHeader: "1"}); ok {
		t.Fatalf("token mode: host_secrets %v", s)
	}
	if calls.Load() != 0 {
		t.Fatalf("token mode asked the hook %d times", calls.Load())
	}
}

func TestHostSecrets_AbsentWithoutHookEmptyWithNone(t *testing.T) {
	admin := map[string]string{RequestHeader: "1"}
	yes := func(*http.Request) bool { return true }
	_, mux := newTestHandler(t, testOptions{admin: yes})
	if _, ok, _ := statusAs(t, mux, "/node/status", admin); ok {
		t.Fatal("host_secrets present without Options.HostSecrets")
	}
	_, mux = newTestHandler(t, testOptions{admin: yes, hostSecrets: func(context.Context) []HostSecret { return nil }})
	if s, ok, _ := statusAs(t, mux, "/node/status", admin); !ok || s == nil || len(s) != 0 {
		t.Fatalf("host_secrets %v (present %v), want []", s, ok)
	}
}

// Host-wide, as the counters: a node's own status and a host without a
// node carry them too.
func TestHostSecrets_PerNodeAndWithoutNode(t *testing.T) {
	admin := map[string]string{RequestHeader: "1"}
	yes := func(*http.Request) bool { return true }
	_, mux := newTestHandler(t, testOptions{admin: yes, second: secondNode(), hostSecrets: sampleHostSecrets})
	if s, ok, _ := statusAs(t, mux, "/nodes/second/status", admin); !ok || len(s) != 2 {
		t.Fatalf("per node: host_secrets %v (present %v)", s, ok)
	}
	_, mux = newTestHandler(t, testOptions{admin: yes, noNode: true, hostSecrets: sampleHostSecrets})
	if s, ok, _ := statusAs(t, mux, "/node/status", admin); !ok || len(s) != 2 {
		t.Fatalf("without node: host_secrets %v (present %v)", s, ok)
	}
}
