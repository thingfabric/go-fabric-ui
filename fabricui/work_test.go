// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"thingfabric.dev/go-fabric/datatype"
)

// leftRequest sends an admin request whose client is gone already.
func leftRequest(t *testing.T, mux http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	ctx, leave := context.WithCancel(t.Context())
	leave()
	req := httptest.NewRequestWithContext(ctx, method, DefaultPrefix+path, strings.NewReader(body))
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

// ctxController says what the contexts of the writes said.
type ctxController struct {
	*MemoryController
	seen map[string]error
}

func (c *ctxController) SetFabricLabel(ctx context.Context, label string) error {
	c.seen["label"] = ctx.Err()
	return c.MemoryController.SetFabricLabel(ctx, label)
}

func (c *ctxController) Credentials() CredentialStore {
	return ctxCredentials{c.MemoryController.Credentials(), c.seen}
}

func (c *ctxController) SoftwareUpdates() SoftwareUpdateSource {
	return ctxUpdates{c.MemoryController.SoftwareUpdates(), c.seen}
}

type ctxCredentials struct {
	CredentialStore
	seen map[string]error
}

func (c ctxCredentials) SetWiFi(ctx context.Context, id, ssid, pass string) error {
	c.seen["wifi"] = ctx.Err()
	return c.CredentialStore.SetWiFi(ctx, id, ssid, pass)
}

func (c ctxCredentials) SetThread(ctx context.Context, id string, ds []byte) (string, error) {
	c.seen["thread"] = ctx.Err()
	return c.CredentialStore.SetThread(ctx, id, ds)
}

func (c ctxCredentials) Remove(ctx context.Context, k CredentialKind, id string) error {
	c.seen["remove"] = ctx.Err()
	return c.CredentialStore.Remove(ctx, k, id)
}

type ctxUpdates struct {
	SoftwareUpdateSource
	seen map[string]error
}

func (c ctxUpdates) Consent(ctx context.Context, n datatype.NodeID, v datatype.VendorID, p uint16, version uint32) error {
	c.seen["consent"] = ctx.Err()
	return c.SoftwareUpdateSource.Consent(ctx, n, v, p, version)
}

type ctxRegistry struct {
	*memoryRegistry
	seen map[string]error
}

func (r ctxRegistry) Create(ctx context.Context, s NodeSpec) (NodeEntry, error) {
	r.seen["create"] = ctx.Err()
	return r.memoryRegistry.Create(ctx, s)
}

func (r ctxRegistry) Rename(ctx context.Context, key, label string) error {
	r.seen["rename"] = ctx.Err()
	return r.memoryRegistry.Rename(ctx, key, label)
}

// Every write a request starts runs to its end: none ends with the browser
// that asked for it, between the places a host writes to.
func TestWrites_OutliveTheirRequest(t *testing.T) {
	seen := map[string]error{}
	n := sampleNode()
	_, mux := newTestHandler(t, testOptions{node: n, registry: ctxRegistry{newMemoryRegistry(0), seen}, controller: &ctxController{NewMemoryController(), seen}})
	for _, c := range []struct{ name, method, path, body string }{
		{"create", http.MethodPost, "/nodes", `{"label":"Garden"}`},
		{"rename", http.MethodPut, "/nodes/garden/label", `{"label":"Yard"}`},
		{"label", http.MethodPut, "/controller/fabric/label", `{"label":"home"}`},
		{"wifi", http.MethodPut, "/controller/credentials", `{"kind":"wifi","id":"a","ssid":"b"}`},
		{"thread", http.MethodPut, "/controller/credentials", `{"kind":"thread","id":"a","dataset_hex":"0011"}`},
		{"remove", http.MethodDelete, "/controller/credentials?kind=wifi&id=home", ""},
		{"consent", http.MethodPost, "/controller/updates/consent", `{"node_id_hex":"11","vendor_id":65521,"product_id":32769,"target_software_version":2}`},
	} {
		rec := leftRequest(t, mux, c.method, c.path, c.body)
		if err, ran := seen[c.name]; !ran || err != nil {
			t.Errorf("%s: ran %v on a context that says %v: %d %s", c.name, ran, err, rec.Code, rec.Body)
		}
	}
	// The fake node honours its context, as the port may.
	if rec := leftRequest(t, mux, http.MethodDelete, "/node/fabrics/1", ""); rec.Code != http.StatusNoContent {
		t.Errorf("the fabric's removal: %d %s", rec.Code, rec.Body)
	}
}

// The host's stop leaves a write its grace, ends its context then, and the
// request answers by then whether the work is through or not.
func TestWork_StopEndsAWrite(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		for name, c := range map[string]struct {
			takes time.Duration
			deaf  bool
			code  int
			after time.Duration
		}{
			"through in time":  {stopGrace / 2, false, http.StatusNoContent, stopGrace / 2},
			"hears the end":    {time.Hour, false, http.StatusServiceUnavailable, stopGrace},
			"hears no context": {time.Hour, true, http.StatusServiceUnavailable, stopGrace},
		} {
			var ended error
			h, mux := newTestHandler(t, testOptions{reassemble: func(ctx context.Context) error {
				select {
				case <-time.After(c.takes):
				case <-ctx.Done():
					ended = ctx.Err()
					if c.deaf {
						time.Sleep(c.takes)
					}
					return ended
				}
				return nil
			}})
			done := make(chan struct{})
			h.hostDone = done
			answer := make(chan *httptest.ResponseRecorder, 1)
			go func() { answer <- do(t, mux, http.MethodPost, "/node/maintenance/reassemble", "") }()
			synctest.Wait()
			at := time.Now()
			close(done)
			rec := <-answer
			if rec.Code != c.code || time.Since(at) != c.after {
				t.Errorf("%s: %d after %v, want %d after %v: %s", name, rec.Code, time.Since(at), c.code, c.after, rec.Body)
			}
			synctest.Wait()
			if (ended != nil) != (c.code != http.StatusNoContent) {
				t.Errorf("%s: the work's context said %v", name, ended)
			}
			time.Sleep(time.Hour)
		}
	})
}

// A reset stops between two fabrics once its time after the stop is over:
// go-fabric's RemoveFabric would take the next one out all the same.
func TestWork_StopEndsAResetBetweenFabrics(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		n := sampleNode()
		n.fabricList = append(n.fabricList[:1:1], n.fabricList[0], n.fabricList[0])
		for i := range n.fabricList {
			n.fabricList[i].FabricIndex = datatype.FabricIndex(i + 1)
		}
		n.deafRemove = true
		n.afterRemove = func() { time.Sleep(stopGrace * 3 / 4) }
		h, mux := newTestHandler(t, testOptions{node: n})
		done := make(chan struct{})
		h.hostDone = done
		answer := make(chan *httptest.ResponseRecorder, 1)
		go func() {
			answer <- do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", `{"confirm":"remove-all-fabrics"}`)
		}()
		synctest.Wait()
		close(done)
		if rec := <-answer; rec.Code != http.StatusServiceUnavailable {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
		time.Sleep(time.Minute)
		n.mu.Lock()
		left := len(n.fabricList)
		n.mu.Unlock()
		if left != 1 {
			t.Errorf("%d fabrics left, want the third: the first two were removed within the grace", left)
		}
	})
}

// No write begins after the host's stop.
func TestWork_NoneBeginsAfterTheStop(t *testing.T) {
	ran := 0
	h, mux := newTestHandler(t, testOptions{reassemble: func(context.Context) error { ran++; return nil }})
	done := make(chan struct{})
	h.hostDone = done
	close(done)
	rec := do(t, mux, http.MethodPost, "/node/maintenance/reassemble", "")
	if p := problemOf(t, rec); ran != 0 || rec.Code != http.StatusServiceUnavailable || p.Code != codeServiceUnready {
		t.Errorf("ran %d times: %d %s", ran, rec.Code, rec.Body)
	}
}

// A panic of the work is the request's, as it was without the work.
func TestWork_PanicIsTheRequests(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{reassemble: func(context.Context) error { panic("host") }})
	defer func() {
		if p := recover(); p != "host" {
			t.Errorf("recovered %v", p)
		}
	}()
	do(t, mux, http.MethodPost, "/node/maintenance/reassemble", "")
}

// deafProvider's first Apply hears no context: it returns when hang closes.
type deafProvider struct {
	*memoryProvider
	hang  chan struct{}
	calls int
}

func (p *deafProvider) Apply(ctx context.Context, u []Update) (int, error) {
	p.calls++
	if p.calls == 1 {
		<-p.hang
	}
	return p.memoryProvider.Apply(ctx, u)
}

// A host's call that hears no context does not keep its request for ever, and
// what waits for it is refused soon, nothing of it written.
func TestWork_ACallThatHearsNothing(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := &deafProvider{memoryProvider: newMemoryProvider(), hang: make(chan struct{})}
		var log bytes.Buffer
		_, mux := newTestHandler(t, testOptions{exposure: p, reassemble: func(context.Context) error { return nil }, log: &log})
		const body = `{"items":[{"key":"lamp-1","enabled":true}]}`
		start := time.Now()
		type answer struct {
			rec   *httptest.ResponseRecorder
			after time.Duration
		}
		first := make(chan answer, 1)
		go func() {
			rec := do(t, mux, http.MethodPut, "/node/exposure", body)
			first <- answer{rec, time.Since(start)}
		}()
		synctest.Wait()
		at := time.Now()
		rec := do(t, mux, http.MethodPut, "/node/exposure", body)
		if took := time.Since(at); rec.Code != http.StatusServiceUnavailable || took > time.Minute || p.calls != 1 {
			t.Errorf("the save behind it: %d after %v, %d writes", rec.Code, took, p.calls)
		}
		time.Sleep(time.Hour)
		select {
		case a := <-first:
			if a.rec.Code != http.StatusInternalServerError || a.after != detachedTimeout+stopGrace || !strings.Contains(a.rec.Body.String(), "may still run") {
				t.Errorf("its own request: %d %s after %v", a.rec.Code, a.rec.Body, a.after)
			}
			if !strings.Contains(log.String(), "fabricui.work.unfinished") {
				t.Errorf("not logged: %s", log.String())
			}
		default:
			t.Error("its own request has no answer after an hour")
		}
		close(p.hang)
		synctest.Wait()
		if rec := do(t, mux, http.MethodPut, "/node/exposure", body); rec.Code != http.StatusOK {
			t.Errorf("once it returned: %d %s", rec.Code, rec.Body)
		}
	})
}

// A write that waits for its turn when the host stops does not begin.
func TestWork_NoTurnAfterTheStop(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := newMemoryProvider()
		h, mux := newTestHandler(t, testOptions{exposure: p, reassemble: func(context.Context) error { time.Sleep(2 * time.Second); return nil }})
		done := make(chan struct{})
		h.hostDone = done
		go do(t, mux, http.MethodPost, "/node/maintenance/reassemble", "")
		synctest.Wait()
		saved := make(chan *httptest.ResponseRecorder, 1)
		go func() {
			saved <- do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`)
		}()
		synctest.Wait()
		close(done)
		if rec := <-saved; rec.Code != http.StatusServiceUnavailable || len(p.applied) != 0 {
			t.Errorf("%d %s, %d writes after the stop", rec.Code, rec.Body, len(p.applied))
		}
		time.Sleep(time.Minute)
	})
}

// The log names the place a host's call panicked at, also when its request was
// answered before.
func TestWork_APanicIsLoggedWhereItWas(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		h, mux := newTestHandler(t, testOptions{reassemble: panickingHost, log: &log})
		done := make(chan struct{})
		h.hostDone = done
		go do(t, mux, http.MethodPost, "/node/maintenance/reassemble", "")
		synctest.Wait()
		close(done)
		time.Sleep(time.Hour)
		synctest.Wait()
		if !strings.Contains(log.String(), "panickingHost") {
			t.Errorf("the log does not name the place: %s", log.String())
		}
	})
}

func panickingHost(context.Context) error {
	time.Sleep(time.Minute)
	panic("host")
}
