// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package fabricui

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// Options.AdminSecret (issue 102, contract 0.18.0): token mode with the
// host's secret instead of a drawn token, which no answer carries.

// sampleAdminSecret is the secret of these tests; no fixture carries it.
const sampleAdminSecret = "s3cret-of-the-host-0123456789abcdef"

// secretOptions are the options every route answers under: the default
// node, a second one, the controller and the operations, with the secret
// and a log that records everything.
func secretOptions(log *bytes.Buffer) testOptions {
	return testOptions{
		adminSecret: sampleAdminSecret, log: log, controller: NewMemoryController(),
		operations: sampleOperations(), second: secondNode(),
	}
}

// walkContract sends every operation of contract/openapi.yaml once with
// hdr, a stream for at most 100 ms, and hands each answer to check with
// whether the contract marks the operation x-admin.
func walkContract(t *testing.T, mux http.Handler, hdr map[string]string, check func(op contractOperation, admin bool, rec *httptest.ResponseRecorder)) {
	t.Helper()
	admin := map[string]bool{}
	for _, r := range contractAdminRoutes(t, func(string) bool { return true }) {
		admin[r] = true
	}
	ops := contractOps(t)
	for _, op := range ops {
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		var req *http.Request
		if op.body {
			req = httptest.NewRequestWithContext(ctx, op.method, DefaultPrefix+samplePath(op.path), strings.NewReader("{}"))
			req.Header.Set("Content-Type", "application/json")
		} else {
			req = httptest.NewRequestWithContext(ctx, op.method, DefaultPrefix+samplePath(op.path), http.NoBody)
		}
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		cancel()
		check(op, admin[op.method+" "+op.path], rec)
	}
}

// noSecretIn fails when rec's body or a header carries the secret or a
// csrf_token.
func noSecretIn(t *testing.T, what string, rec *httptest.ResponseRecorder) {
	t.Helper()
	if strings.Contains(rec.Body.String(), sampleAdminSecret) || strings.Contains(rec.Body.String(), `"csrf_token"`) {
		t.Errorf("%s: the answer carries a credential: %.300s", what, rec.Body)
	}
	for k, vs := range rec.Header() {
		for _, v := range vs {
			if strings.Contains(v, sampleAdminSecret) {
				t.Errorf("%s: header %s carries the secret", what, k)
			}
		}
	}
}

// Without the secret — no header, a wrong one, the host mode's request
// header alone — every admin route of the contract is 403 forbidden and
// no answer carries a credential; with it no admin route is 403, and the
// secret is in no answer and no log line.
func TestAdminSecret_EveryRoute(t *testing.T) {
	var logged bytes.Buffer
	_, mux := newTestHandler(t, secretOptions(&logged))
	admins := 0
	for name, hdr := range map[string]map[string]string{
		"no header":      {},
		"request header": {RequestHeader: "1"},
		"wrong secret":   {RequestHeader: "1", TokenHeader: "wrong"},
		"secret prefix":  {RequestHeader: "1", TokenHeader: sampleAdminSecret[:len(sampleAdminSecret)-1]},
		"secret, longer": {RequestHeader: "1", TokenHeader: sampleAdminSecret + "x"},
	} {
		walkContract(t, mux, hdr, func(op contractOperation, admin bool, rec *httptest.ResponseRecorder) {
			what := name + ": " + op.method + " " + op.path
			if admin {
				admins++
				if rec.Code != http.StatusForbidden || rec.Header().Get("X-Problem-Code") != codeForbidden {
					t.Errorf("%s: %d %s, want 403 forbidden", what, rec.Code, rec.Header().Get("X-Problem-Code"))
				}
			}
			noSecretIn(t, what, rec)
		})
	}
	if admins < 5*60 {
		t.Fatalf("walked %d admin operations over five header sets; the walk is not reading the contract", admins)
	}
	walkContract(t, mux, map[string]string{RequestHeader: "1", TokenHeader: sampleAdminSecret}, func(op contractOperation, admin bool, rec *httptest.ResponseRecorder) {
		if admin && rec.Code == http.StatusForbidden {
			t.Errorf("with the secret: %s %s: 403 %s", op.method, op.path, rec.Body)
		}
		noSecretIn(t, "with the secret: "+op.method+" "+op.path, rec)
	})
	if strings.Contains(logged.String(), sampleAdminSecret) {
		t.Fatal("the log carries the secret")
	}
}

// statusBody decodes the answer of GET path with hdr.
func statusBody(t *testing.T, mux http.Handler, path string, hdr map[string]string) map[string]json.RawMessage {
	t.Helper()
	rec := reqWith(t, mux, http.MethodGet, DefaultPrefix+path, "", hdr)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s: %d %s", path, rec.Code, rec.Body)
	}
	var out map[string]json.RawMessage
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// The statuses with the secret: admin_secret true, no csrf_token, admin
// the request's verdict; the reduced answer without it. Fixtures
// node-status.200-admin-secret and controller-status.200-admin-secret are
// the answers to a request without the secret.
func TestAdminSecret_Statuses(t *testing.T) {
	_, mux := newTestHandler(t, secretOptions(nil))
	runFixture(t, mux, "node-status.200-admin-secret")
	runFixture(t, mux, "controller-status.200-admin-secret")
	for _, path := range []string{"/node/status", "/nodes/second/status", "/controller/status"} {
		for _, c := range []struct {
			hdr   map[string]string
			admin string
		}{
			{map[string]string{}, "false"},
			{map[string]string{TokenHeader: "wrong"}, "false"},
			{map[string]string{TokenHeader: sampleAdminSecret}, "true"},
			// An Origin the handler does not admit makes the request a
			// non-admin's, the secret notwithstanding.
			{map[string]string{TokenHeader: sampleAdminSecret, "Origin": "https://other.example"}, "false"},
		} {
			b := statusBody(t, mux, path, c.hdr)
			if string(b["admin_secret"]) != "true" || string(b["admin"]) != c.admin || b["csrf_token"] != nil {
				t.Errorf("%s %v: admin_secret %s admin %s csrf_token %s, want true %s absent", path, c.hdr, b["admin_secret"], b["admin"], b["csrf_token"], c.admin)
			}
		}
	}
	// The controller's identity only for the secret's bearer.
	if b := statusBody(t, mux, "/controller/status", nil); string(b["label"]) != `""` {
		t.Errorf("without the secret: label %s, want empty", b["label"])
	}
	if b := statusBody(t, mux, "/controller/status", map[string]string{TokenHeader: sampleAdminSecret}); string(b["label"]) == `""` {
		t.Error("with the secret: label empty")
	}
}

// Token mode without the option is as before: csrf_token, no admin, no
// admin_secret, and the drawn token opens the routes.
func TestAdminSecret_TokenModeUnchanged(t *testing.T) {
	h, err := newHandler(Options{Node: stubSource{}, Controller: NewMemoryController()})
	if err != nil {
		t.Fatal(err)
	}
	if h.secret || len(h.token) != 32 {
		t.Fatalf("secret %v, token %q; want a drawn token of 32 hex digits", h.secret, h.token)
	}
	_, mux := newTestHandler(t, testOptions{controller: NewMemoryController()})
	for _, path := range []string{"/node/status", "/controller/status"} {
		b := statusBody(t, mux, path, nil)
		if string(b["csrf_token"]) != `"`+testToken+`"` || b["admin"] != nil || b["admin_secret"] != nil {
			t.Errorf("%s: csrf_token %s admin %s admin_secret %s", path, b["csrf_token"], b["admin"], b["admin_secret"])
		}
	}
	if rec := reqWith(t, mux, http.MethodGet, DefaultPrefix+"/node/fabrics", "", map[string]string{TokenHeader: testToken}); rec.Code != http.StatusOK {
		t.Errorf("token mode, token: %d", rec.Code)
	}
	if rec := reqWith(t, mux, http.MethodGet, DefaultPrefix+"/node/fabrics", "", nil); rec.Code != http.StatusForbidden {
		t.Errorf("token mode, no token: %d", rec.Code)
	}
	// Host mode is untouched: admin, no admin_secret.
	_, host := newTestHandler(t, testOptions{admin: func(*http.Request) bool { return true }})
	if b := statusBody(t, host, "/node/status", map[string]string{RequestHeader: "1"}); string(b["admin"]) != "true" || b["admin_secret"] != nil || b["csrf_token"] != nil {
		t.Errorf("host mode: admin %s admin_secret %s csrf_token %s", b["admin"], b["admin_secret"], b["csrf_token"])
	}
}

// The secret beside Admin, or with a byte a header cannot carry, fails
// the start, and the error never names it.
func TestAdminSecret_StartErrors(t *testing.T) {
	admin := func(*http.Request) bool { return true }
	for name, o := range map[string]Options{
		"beside Admin": {AdminSecret: sampleAdminSecret, Admin: admin},
		"space":        {AdminSecret: "two words-" + sampleAdminSecret},
		"newline":      {AdminSecret: sampleAdminSecret + "\n"},
		"non-ASCII":    {AdminSecret: sampleAdminSecret + "ä"},
		"control":      {AdminSecret: "\x00" + sampleAdminSecret},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := NewHandler(o)
			if err == nil {
				t.Fatal("NewHandler accepted it")
			}
			if strings.Contains(err.Error(), sampleAdminSecret) || strings.Contains(err.Error(), "two words") {
				t.Fatalf("the error names the secret: %v", err)
			}
			if err := Mount(http.NewServeMux(), o); err == nil {
				t.Fatal("Mount accepted it")
			}
		})
	}
	if _, err := NewHandler(Options{AdminSecret: "!~" + sampleAdminSecret}); err != nil {
		t.Fatalf("visible ASCII refused: %v", err)
	}
}

// The host secrets and the onboarding codes stay host mode's: the secret
// does not open them (issue 100, owner decision Q2 of U12).
func TestAdminSecret_HostSecretsAndOnboardingStayHostMode(t *testing.T) {
	asked := 0
	o := secretOptions(nil)
	o.hostSecrets = func(ctx context.Context) []HostSecret { asked++; return sampleHostSecrets(ctx) }
	_, mux := newTestHandler(t, o)
	if b := statusBody(t, mux, "/node/status", map[string]string{TokenHeader: sampleAdminSecret}); b["host_secrets"] != nil || asked != 0 {
		t.Fatalf("host_secrets %s, hook asked %d times", b["host_secrets"], asked)
	}
	b := statusBody(t, mux, "/controller/status", map[string]string{TokenHeader: sampleAdminSecret})
	var caps struct {
		OnboardingCodes bool `json:"onboarding_codes"`
	}
	if err := json.Unmarshal(b["capabilities"], &caps); err != nil || caps.OnboardingCodes {
		t.Fatalf("capabilities %s (%v): onboarding_codes served with the secret", b["capabilities"], err)
	}
	rec := reqWith(t, mux, http.MethodGet, DefaultPrefix+"/controller/inventory", "", map[string]string{TokenHeader: sampleAdminSecret})
	if rec.Code != http.StatusNotImplemented {
		t.Fatalf("GET /controller/inventory with the secret: %d, want 501", rec.Code)
	}
}
