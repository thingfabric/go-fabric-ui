// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// openStream opens path on srv with the token and returns the response
// once the stream answered; the test's cleanup closes its body.
func openStream(ctx context.Context, t *testing.T, srv *httptest.Server, path string) *http.Response {
	t.Helper()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+DefaultPrefix+path, http.NoBody)
	req.Header.Set(TokenHeader, testToken)
	res, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = res.Body.Close() })
	return res
}

// One stream more than Options.MaxStreams is 503 too_many_streams with
// Retry-After: 5, whichever kind it is; a stream that ends frees its place.
func TestStreams_MaxStreams(t *testing.T) {
	h, mux := newTestHandler(t, testOptions{controller: NewMemoryController(), operations: sampleOperations()})
	h.streams.max = 2
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close) // after the streams' bodies close
	ctx, cancel := context.WithCancel(context.Background())
	first := openStream(ctx, t, srv, "/node/stream")                   //nolint:bodyclose // openStream's cleanup closes it
	_ = openStream(context.Background(), t, srv, "/controller/stream") //nolint:bodyclose // openStream's cleanup closes it
	for _, p := range []string{"/node/stream", "/operation/log/stream", "/controller/stream"} {
		res := openStream(context.Background(), t, srv, p) //nolint:bodyclose // openStream's cleanup closes it
		body, _ := io.ReadAll(res.Body)
		if res.StatusCode != http.StatusServiceUnavailable || res.Header.Get("Retry-After") != "5" || !strings.Contains(string(body), `"code":"too_many_streams"`) {
			t.Fatalf("%s at the limit: %d Retry-After %q %s", p, res.StatusCode, res.Header.Get("Retry-After"), body)
		}
	}
	if first.StatusCode != http.StatusOK {
		t.Fatalf("first stream %d", first.StatusCode)
	}
	cancel()
	waitFor(t, func() bool { return h.streams.count() == 1 })
	if res := openStream(context.Background(), t, srv, "/node/stream"); res.StatusCode != http.StatusOK { //nolint:bodyclose // openStream's cleanup closes it
		t.Fatalf("after one ended: %d", res.StatusCode)
	}
}

// Requests without admin rights hold at most half of Options.MaxStreams, so
// an administrator's streams of every kind still open beside them; an
// administrator's may take every place.
func TestStreams_ReadersLeaveHalfToAdmins(t *testing.T) {
	h, mux := newTestHandler(t, testOptions{controller: NewMemoryController(), operations: sampleOperations(), second: secondNode()})
	h.streams.max = 5
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close) // after the streams' bodies close
	reader := func(path string) *http.Response {
		req, _ := http.NewRequestWithContext(t.Context(), http.MethodGet, srv.URL+DefaultPrefix+path, http.NoBody)
		res, err := srv.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = res.Body.Close() })
		return res
	}
	for i, p := range []string{"/node/stream", "/nodes/second/stream"} {
		if res := reader(p); res.StatusCode != http.StatusOK { //nolint:bodyclose // reader's cleanup closes it
			t.Fatalf("reader %d: %d", i, res.StatusCode)
		}
	}
	res := reader("/node/stream") //nolint:bodyclose // reader's cleanup closes it
	if res.StatusCode != http.StatusServiceUnavailable || res.Header.Get("Retry-After") != "5" || res.Header.Get("X-Problem-Code") != codeTooManyStreams {
		t.Fatalf("a reader beyond the share: %d Retry-After %q %s", res.StatusCode, res.Header.Get("Retry-After"), res.Header.Get("X-Problem-Code"))
	}
	for _, p := range []string{"/controller/stream", "/operation/log/stream", "/node/stream"} {
		if res := openStream(t.Context(), t, srv, p); res.StatusCode != http.StatusOK { //nolint:bodyclose // openStream's cleanup closes it
			t.Fatalf("an administrator's %s beside the readers: %d", p, res.StatusCode)
		}
	}
	if res := openStream(t.Context(), t, srv, "/node/stream"); res.StatusCode != http.StatusServiceUnavailable { //nolint:bodyclose // openStream's cleanup closes it
		t.Fatalf("one stream more than MaxStreams: %d", res.StatusCode)
	}
}

// The readers' share is half, rounded down, and at least one place.
func TestStreamCount_Share(t *testing.T) {
	for limit, want := range map[int]int{1: 1, 2: 1, 3: 1, 4: 2, 64: 32} {
		c := &streamCount{max: limit}
		var got []*streamPlace
		for p := c.acquire(false); p != nil; p = c.acquire(false) {
			got = append(got, p)
		}
		if len(got) != want {
			t.Errorf("max %d: %d places for readers, want %d", limit, len(got), want)
		}
		for _, p := range got {
			c.release(p)
		}
		if c.count() != 0 {
			t.Errorf("max %d: %d open after every release", limit, c.count())
		}
	}
}

// At the limit the oldest stream with the same rights gives way once it is
// settled, so browsers that vanished do not lock out new ones; a younger one
// keeps its place.
func TestStreamCount_ASettledStreamGivesWay(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		gone := func(p *streamPlace) bool {
			select {
			case <-p.taken:
				return true
			default:
				return false
			}
		}
		c := &streamCount{max: 4}
		admin := c.acquire(true)
		time.Sleep(time.Second)
		first := c.acquire(false)
		time.Sleep(time.Second)
		second := c.acquire(false)
		if c.acquire(false) != nil {
			t.Error("a young stream gave its place away")
		}
		time.Sleep(settledStream - time.Second)
		third := c.acquire(false)
		if third == nil || !gone(first) || gone(second) || gone(admin) {
			t.Fatalf("at the readers' share: place %t, first gone %t, second gone %t, administrator gone %t", third != nil, gone(first), gone(second), gone(admin))
		}
		c.release(first) // its handler returns; the place is the third's
		if c.count() != 3 {
			t.Errorf("%d streams hold a place, want 3", c.count())
		}
		if c.acquire(true) == nil || c.acquire(true) == nil {
			t.Error("an administrator got no place")
		}
		if !gone(admin) || gone(second) || gone(third) {
			t.Error("an administrator's stream took a reader's place, or none")
		}
	})
}

// The stream whose place was taken ends for its client, who connects again.
func TestStreams_ThePlaceTakenEndsTheStream(t *testing.T) {
	h, mux := newTestHandler(t, testOptions{})
	h.streams.max = 1
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)                                   // after the streams' bodies close
	old := openStream(t.Context(), t, srv, "/node/stream") //nolint:bodyclose // openStream's cleanup closes it
	h.streams.mu.Lock()
	h.streams.open[0].since = time.Now().Add(-settledStream)
	h.streams.mu.Unlock()
	if res := openStream(t.Context(), t, srv, "/node/stream"); res.StatusCode != http.StatusOK { //nolint:bodyclose // openStream's cleanup closes it
		t.Fatalf("the new stream: %d", res.StatusCode)
	}
	if _, err := io.ReadAll(old.Body); err != nil {
		t.Errorf("the old stream did not end cleanly: %v", err)
	}
}

// Closing Options.Done ends every open stream.
func TestStreams_DoneEndsThem(t *testing.T) {
	h, mux := newTestHandler(t, testOptions{controller: NewMemoryController()})
	done := make(chan struct{})
	h.hostDone = done
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close) // after the streams' bodies close
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res := openStream(ctx, t, srv, "/controller/stream") //nolint:bodyclose // openStream's cleanup closes it
	waitFor(t, func() bool { return h.streams.count() == 1 })
	close(done)
	if _, err := io.ReadAll(res.Body); err != nil {
		t.Fatalf("the stream did not end cleanly: %v", err)
	}
	waitFor(t, func() bool { return h.streams.count() == 0 })
}

// NewHandler refuses what Handler panics on: a negative MaxStreams and a
// Prefix other than the default; Mount keeps any valid prefix.
func TestNewHandler_RefusesInvalidOptions(t *testing.T) {
	for name, o := range map[string]Options{
		"negative MaxStreams": {MaxStreams: -1},
		"another prefix":      {Prefix: "/ui-api"},
	} {
		if _, err := NewHandler(o); err == nil {
			t.Errorf("%s: no error", name)
		}
		func() {
			defer func() {
				if recover() == nil {
					t.Errorf("%s: Handler did not panic", name)
				}
			}()
			Handler(o)
		}()
	}
	if _, err := NewHandler(Options{Prefix: DefaultPrefix}); err != nil {
		t.Fatal(err)
	}
	if err := Mount(http.NewServeMux(), Options{Prefix: "/ui-api"}); err != nil {
		t.Fatal(err)
	}
}
