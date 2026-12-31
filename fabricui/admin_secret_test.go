// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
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
// The throttle of wrong secrets is emptied before each request (h's), so
// the walk sees the admin test alone.
func walkContract(t *testing.T, h *handler, mux http.Handler, hdr map[string]string, check func(op contractOperation, admin bool, rec *httptest.ResponseRecorder)) {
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
		if h.attempts != nil {
			h.attempts.forget()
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
	h, mux := newTestHandler(t, secretOptions(&logged))
	admins := 0
	for name, hdr := range map[string]map[string]string{
		"no header":      {},
		"request header": {RequestHeader: "1"},
		"wrong secret":   {RequestHeader: "1", TokenHeader: "wrong"},
		"secret prefix":  {RequestHeader: "1", TokenHeader: sampleAdminSecret[:len(sampleAdminSecret)-1]},
		"secret, longer": {RequestHeader: "1", TokenHeader: sampleAdminSecret + "x"},
	} {
		walkContract(t, h, mux, hdr, func(op contractOperation, admin bool, rec *httptest.ResponseRecorder) {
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
	walkContract(t, h, mux, map[string]string{RequestHeader: "1", TokenHeader: sampleAdminSecret}, func(op contractOperation, admin bool, rec *httptest.ResponseRecorder) {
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
		"15 bytes":     {AdminSecret: sampleAdminSecret[:15]},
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
	for _, ok := range []string{"!~" + sampleAdminSecret, sampleAdminSecret[:16]} {
		if _, err := NewHandler(Options{AdminSecret: ok}); err != nil {
			t.Fatalf("a valid secret refused: %v", err)
		}
	}
}

// forget empties the table (tests).
func (l *attemptLimiter) forget() {
	l.mu.Lock()
	defer l.mu.Unlock()
	clear(l.sources)
	l.order.Init()
}

// The secret opens the host secrets and the onboarding codes, as host mode's
// admin check does (issue 102); without it, or with a wrong one, they stay
// closed, and neither the secret nor a host secret reaches a log line or an
// open answer.
func TestAdminSecret_OpensHostSecretsAndOnboarding(t *testing.T) {
	asked := 0
	var logged bytes.Buffer
	o := secretOptions(&logged)
	o.hostSecrets = func(ctx context.Context) []HostSecret { asked++; return sampleHostSecrets(ctx) }
	h, mux := newTestHandler(t, o)
	right := map[string]string{TokenHeader: sampleAdminSecret}
	if b := statusBody(t, mux, "/node/status", right); b["host_secrets"] == nil || asked != 1 {
		t.Fatalf("with the secret: host_secrets %s, hook asked %d times", b["host_secrets"], asked)
	}
	b := statusBody(t, mux, "/controller/status", right)
	var caps struct {
		OnboardingCodes bool `json:"onboarding_codes"`
	}
	if err := json.Unmarshal(b["capabilities"], &caps); err != nil || !caps.OnboardingCodes {
		t.Fatalf("capabilities %s (%v): onboarding_codes not served with the secret", b["capabilities"], err)
	}
	if rec := reqWith(t, mux, http.MethodGet, DefaultPrefix+"/controller/inventory", "", right); rec.Code != http.StatusOK {
		t.Fatalf("GET /controller/inventory with the secret: %d %s", rec.Code, rec.Body)
	}
	for name, hdr := range map[string]map[string]string{"none": nil, "wrong": {TokenHeader: "wrong"}} {
		h.attempts.forget()
		if b := statusBody(t, mux, "/node/status", hdr); b["host_secrets"] != nil {
			t.Errorf("%s: host_secrets %s", name, b["host_secrets"])
		}
		if rec := reqWith(t, mux, http.MethodGet, DefaultPrefix+"/controller/inventory", "", hdr); rec.Code != http.StatusForbidden {
			t.Errorf("%s: GET /controller/inventory %d, want 403", name, rec.Code)
		}
	}
	if asked != 1 {
		t.Fatalf("hook asked %d times; only the request with the secret may ask it", asked)
	}
	for _, v := range []string{sampleAdminSecret, sampleSecretValue, "example-token"} {
		if strings.Contains(logged.String(), v) {
			t.Fatalf("the log carries %q", v)
		}
	}
}

// fakeClock is the throttle's clock in tests.
type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time { return c.t }

// fromSource sends GET path from remote with hdr.
func fromSource(mux http.Handler, path, remote string, hdr map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(context.Background(), http.MethodGet, DefaultPrefix+path, http.NoBody)
	req.RemoteAddr = remote
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

// Wrong secrets are throttled per source: after attemptLimit within the
// window every request of that source that carries a secret, the right
// one too, answers 429 too_many_attempts with Retry-After; one without
// the header and other sources pass; the window's end lifts it.
func TestAdminSecret_Throttle(t *testing.T) {
	h, mux := newTestHandler(t, secretOptions(nil))
	clk := &fakeClock{t: time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)}
	h.attempts.now = clk.now
	wrong := map[string]string{TokenHeader: "wrong"}
	right := map[string]string{TokenHeader: sampleAdminSecret}
	const a, b = "192.0.2.1:40000", "192.0.2.2:40000"
	for i := range attemptLimit {
		if rec := fromSource(mux, "/node/fabrics", a, wrong); rec.Code != http.StatusForbidden {
			t.Fatalf("wrong attempt %d: %d", i+1, rec.Code)
		}
		clk.t = clk.t.Add(time.Second)
	}
	// Another port of the same address is the same source.
	rec := fromSource(mux, "/node/fabrics", "192.0.2.1:40001", right)
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("X-Problem-Code") != codeTooManyAttempts || rec.Header().Get("Retry-After") != "55" {
		t.Fatalf("the right secret, throttled: %d %s Retry-After %q", rec.Code, rec.Header().Get("X-Problem-Code"), rec.Header().Get("Retry-After"))
	}
	noSecretIn(t, "429", rec)
	if rec := fromSource(mux, "/node/status", a, nil); rec.Code != http.StatusOK {
		t.Fatalf("no header from the throttled source: %d", rec.Code)
	}
	if rec := fromSource(mux, "/node/status", a, right); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("the status with the secret from the throttled source: %d", rec.Code)
	}
	if rec := fromSource(mux, "/node/fabrics", b, right); rec.Code != http.StatusOK {
		t.Fatalf("another source: %d", rec.Code)
	}
	clk.t = clk.t.Add(55 * time.Second)
	if rec := fromSource(mux, "/node/fabrics", a, right); rec.Code != http.StatusOK {
		t.Fatalf("after the window: %d", rec.Code)
	}
	// Four wrong ones stay below the limit.
	for range attemptLimit - 1 {
		fromSource(mux, "/node/fabrics", b, wrong)
	}
	if rec := fromSource(mux, "/node/fabrics", b, right); rec.Code != http.StatusOK {
		t.Fatalf("below the limit: %d", rec.Code)
	}
}

// The right secret from an address that sent no wrong one passes, however many
// other addresses sent wrong ones.
func TestAdminSecret_OtherSourcesDoNotLockOut(t *testing.T) {
	_, mux := newTestHandler(t, secretOptions(nil))
	wrong := map[string]string{TokenHeader: "wrong"}
	for i := range attemptSources + 2*attemptLimit {
		fromSource(mux, "/node/fabrics", fmt.Sprintf("[2001:db8::%x]:40000", i+1), wrong)
	}
	if rec := fromSource(mux, "/node/fabrics", "192.0.2.1:40000", map[string]string{TokenHeader: sampleAdminSecret}); rec.Code != http.StatusOK {
		t.Fatalf("the right secret from an address of its own: %d %s", rec.Code, rec.Header().Get("X-Problem-Code"))
	}
}

// Requests sent at once are compared no more often than requests sent one
// after another: attemptLimit times, whatever the number in flight.
func TestAdminSecret_ParallelAttemptsAreCounted(t *testing.T) {
	clk := &fakeClock{t: time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)}
	l := newAttemptLimiter(clk.now)
	var compared, refused atomic.Int32
	var wg sync.WaitGroup
	for range 20 * attemptLimit {
		wg.Go(func() {
			if l.attempt("192.0.2.1", func() bool {
				compared.Add(1)
				// The others run while this comparison is under way.
				for range 100 {
					runtime.Gosched()
				}
				return false
			}) > 0 {
				refused.Add(1)
			}
		})
	}
	wg.Wait()
	if compared.Load() != attemptLimit || refused.Load() != 19*attemptLimit {
		t.Fatalf("%d compared and %d refused, want %d and %d", compared.Load(), refused.Load(), attemptLimit, 19*attemptLimit)
	}
}

// The right secret sent many times at once, as a page's first reads do, is
// never refused, and counts nothing.
func TestAdminSecret_ParallelRightSecretsPass(t *testing.T) {
	h, mux := newTestHandler(t, secretOptions(nil))
	var wg sync.WaitGroup
	for range 10 * attemptLimit {
		wg.Go(func() {
			if rec := fromSource(mux, "/node/fabrics", "192.0.2.1:40000", map[string]string{TokenHeader: sampleAdminSecret}); rec.Code != http.StatusOK {
				t.Errorf("the right secret: %d", rec.Code)
			}
		})
	}
	wg.Wait()
	if n := h.attempts.size(); n != 0 {
		t.Fatalf("%d entries after right secrets only", n)
	}
}

// The table is bounded: in a full one the oldest entry gives way to a new
// source, and expired entries go.
func TestAdminSecret_ThrottleTableBounded(t *testing.T) {
	clk := &fakeClock{t: time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)}
	l := newAttemptLimiter(clk.now)
	src := func(i int) string { return fmt.Sprintf("10.%d.%d.%d", i>>16&255, i>>8&255, i&255) }
	wrong := func() bool { return false }
	for i := range attemptSources {
		for range attemptLimit {
			l.attempt(src(i), wrong)
		}
		clk.t = clk.t.Add(time.Millisecond)
	}
	if l.size() != attemptSources {
		t.Fatalf("size %d, want %d", l.size(), attemptSources)
	}
	l.attempt(src(attemptSources), wrong)
	if l.size() != attemptSources || l.order.Len() != attemptSources {
		t.Fatalf("size %d, order %d beyond the bound", l.size(), l.order.Len())
	}
	right := func() bool { return true }
	if l.attempt(src(1), right) == 0 || l.attempt(src(attemptSources-1), right) == 0 {
		t.Fatal("a source at its limit no longer waits because another one came")
	}
	if l.attempt(src(0), right) != 0 {
		t.Fatal("the oldest source did not give way")
	}
	clk.t = clk.t.Add(attemptWindow)
	l.attempt("192.0.2.9", wrong)
	if l.size() != 1 || l.order.Len() != 1 {
		t.Fatalf("after the window: size %d, order %d", l.size(), l.order.Len())
	}
}
