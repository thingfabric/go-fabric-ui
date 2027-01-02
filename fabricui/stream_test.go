// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

func subsOf(ev *Events) int {
	ev.mu.Lock()
	defer ev.mu.Unlock()
	return len(ev.subs)
}

func logObserversOf(m *MemoryOperations) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.obs)
}

// A HEAD on a stream route answers the headers and ends. net/http discards a
// HEAD answer's body without an error, so a stream served for HEAD never
// noticed a client that had sent one more byte before it left: its
// subscription stayed for the life of the process.
func TestStream_HEADDoesNotSubscribe(t *testing.T) {
	ops := sampleOperations()
	h, mux := newTestHandler(t, testOptions{controller: NewMemoryController(), operations: ops})
	h.heartbeat = 20 * time.Millisecond
	srv := httptest.NewServer(mux)
	// A leaked stream keeps its connection active, and Close waits for
	// it: close in the background so the failure is reported, not hung.
	defer func() { srv.CloseClientConnections(); go srv.Close() }()

	cases := []struct {
		path  string
		count func() int
	}{
		{"/node/stream", func() int { return subsOf(h.hub) }},
		{"/controller/stream", func() int { return subsOf(h.ctrlHub) }},
		{"/operation/log/stream", func() int { return logObserversOf(ops) }},
	}
	for _, c := range cases {
		t.Run(c.path, func(t *testing.T) {
			conn, err := net.Dial("tcp", srv.Listener.Addr().String())
			if err != nil {
				t.Fatal(err)
			}
			fmt.Fprintf(conn, "HEAD %s%s HTTP/1.1\r\nHost: example.com\r\n%s: %s\r\n\r\n", DefaultPrefix, c.path, TokenHeader, testToken)
			if line, err := bufio.NewReader(conn).ReadString('\n'); err != nil || !strings.Contains(line, " 200 ") {
				t.Fatalf("HEAD %s: %q %v", c.path, line, err)
			}
			time.Sleep(100 * time.Millisecond)
			fmt.Fprint(conn, "X")
			time.Sleep(100 * time.Millisecond)
			_ = conn.Close()
			deadline := time.Now().Add(time.Second)
			for c.count() != 0 {
				if time.Now().After(deadline) {
					t.Fatalf("HEAD %s: %d subscriber(s) a second after the client left, want 0", c.path, c.count())
				}
				time.Sleep(10 * time.Millisecond)
			}
		})
	}
}

// plainWriter is a ResponseWriter that cannot flush: a host middleware
// that wraps the writer without Unwrap.
type plainWriter struct{ rec *httptest.ResponseRecorder }

func (p plainWriter) Header() http.Header         { return p.rec.Header() }
func (p plainWriter) Write(b []byte) (int, error) { return p.rec.Write(b) }
func (p plainWriter) WriteHeader(code int)        { p.rec.WriteHeader(code) }

// A writer that cannot flush ends the stream at its first heartbeat; that is
// logged, not silent.
func TestStream_UnflushableWriterIsLogged(t *testing.T) {
	var log bytes.Buffer
	h, _ := newTestHandler(t, testOptions{log: &log})
	h.heartbeat = 5 * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	h.serveSSE(ctx, plainWriter{httptest.NewRecorder()}, true, nil, func(func(context.Context, Event)) func() { return func() {} })
	if !strings.Contains(log.String(), "level=WARN") || !strings.Contains(log.String(), "fabricui.stream.flush_failed") {
		t.Fatalf("no warn record for a writer that cannot flush; log:\n%s", log.String())
	}
}

// An invalid event type is logged bounded, not as the host handed it.
func TestStream_InvalidTypeIsLoggedBounded(t *testing.T) {
	var log bytes.Buffer
	h, _ := newTestHandler(t, testOptions{log: &log})
	h.heartbeat = time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	long := strings.Repeat("A", 10000)
	h.serveSSE(ctx, httptest.NewRecorder(), true, nil, func(fn func(context.Context, Event)) func() {
		fn(ctx, Event{Type: long})
		go func() { time.Sleep(50 * time.Millisecond); cancel() }()
		return func() {}
	})
	if !strings.Contains(log.String(), "fabricui.stream.invalid_type") {
		t.Fatalf("no invalid_type record; log:\n%s", log.String())
	}
	if n := log.Len(); n > 1000 {
		t.Fatalf("the invalid_type record is %d bytes long, want the type truncated", n)
	}
}

// stalledStream opens the node's stream over a connection whose client reads
// its header and nothing more, and fills the socket buffers.
func stalledStream(t *testing.T, mux http.Handler, ev *Events) {
	t.Helper()
	srv := httptest.NewServer(mux)
	t.Cleanup(func() { srv.CloseClientConnections(); srv.Close() })
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	if tc, ok := conn.(*net.TCPConn); ok {
		_ = tc.SetReadBuffer(4096)
	}
	fmt.Fprintf(conn, "GET %s/node/stream HTTP/1.1\r\nHost: example.com\r\n%s: %s\r\n\r\n", DefaultPrefix, TokenHeader, testToken)
	resp, err := http.ReadResponse(bufio.NewReader(conn), nil) //nolint:bodyclose // Close drains the body, which never ends; the connection is closed instead
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("the stream answered %d", resp.StatusCode)
	}
	waitFor(t, func() bool { return subsOf(ev) == 1 })
	big := strings.Repeat("x", 64<<10)
	for range 300 {
		ev.Publish(t.Context(), Event{Type: "host_note", Data: big})
		time.Sleep(time.Millisecond)
	}
}

// A client that keeps its connection open and stops reading fills the socket
// buffers; the stream's next write blocks, the heartbeat with it. A write
// deadline per round ends such a stream, and its subscriptions go.
func TestStream_StalledReaderIsReaped(t *testing.T) {
	ev := NewEvents()
	h, mux := newTestHandler(t, testOptions{events: ev})
	h.heartbeat = 500 * time.Millisecond
	stalledStream(t, mux, ev)
	waitFor(t, func() bool { return subsOf(ev) == 0 })
}

// A write that waits for such a client ends with the host's stop, not with its
// deadline.
func TestStream_StalledReaderDoesNotHoldTheStop(t *testing.T) {
	ev := NewEvents()
	h, mux := newTestHandler(t, testOptions{events: ev})
	h.heartbeat = time.Hour
	done := make(chan struct{})
	h.hostDone = done
	stalledStream(t, mux, ev)
	if subsOf(ev) != 1 {
		t.Fatal("the stream ended by itself: the test shows nothing")
	}
	close(done)
	waitFor(t, func() bool { return subsOf(ev) == 0 })
}

// flushCounter counts the flushes of a recorder.
type flushCounter struct {
	*httptest.ResponseRecorder
	flushes int
}

func (f *flushCounter) Flush() { f.flushes++ }

// Events that wait together are written with one flush, which a dropped event
// at their end does not take from them.
func TestStream_OneFlushForABurst(t *testing.T) {
	h, _ := newTestHandler(t, testOptions{})
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		time.AfterFunc(time.Second, cancel)
		w := &flushCounter{ResponseRecorder: httptest.NewRecorder()}
		h.serveSSE(ctx, w, true, nil, func(fn func(context.Context, Event)) func() {
			for range streamBuffer - 1 {
				fn(ctx, Event{Type: "host_note"})
			}
			fn(ctx, Event{Type: "NOT VALID"})
			return func() {}
		})
		if n := strings.Count(w.Body.String(), "event: host_note"); n != streamBuffer-1 || w.flushes != 2 {
			t.Errorf("%d events in %d flushes, want %d in the head's and one more", n, w.flushes, streamBuffer-1)
		}
	})
}

// The shutdown pattern docs/embedding.md gives the hosts: a base context
// cancelled in RegisterOnShutdown ends the open streams, so Shutdown does not
// wait its budget for them and their subscriptions go.
func TestStream_EndsOnTheHostsShutdown(t *testing.T) {
	ev := NewEvents()
	_, mux := newTestHandler(t, testOptions{events: ev})
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	base, stopStreams := context.WithCancel(context.Background())
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second, BaseContext: func(net.Listener) context.Context { return base }}
	srv.RegisterOnShutdown(stopStreams)
	go func() { _ = srv.Serve(ln) }()
	req, _ := http.NewRequestWithContext(t.Context(), http.MethodGet, "http://"+ln.Addr().String()+DefaultPrefix+"/node/stream", http.NoBody)
	req.Header.Set(TokenHeader, testToken)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	waitFor(t, func() bool { return subsOf(ev) == 1 })
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		t.Fatalf("Shutdown with an open stream: %v", err)
	}
	waitFor(t, func() bool { return subsOf(ev) == 0 })
}

// A host's event data cannot break the stream's framing: a string with line
// breaks is escaped, raw JSON with line breaks is compacted, and invalid raw
// JSON drops the event.
func TestStream_DataStaysOnOneLine(t *testing.T) {
	src := &recordingSource{}
	h, mux := newTestHandler(t, testOptions{events: src})
	h.heartbeat = time.Hour
	srv := httptest.NewServer(mux)
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+DefaultPrefix+"/node/stream", http.NoBody)
	req.Header.Set(TokenHeader, testToken)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	waitFor(t, func() bool { return src.subscribers() == 1 })
	forged := "x\n\nevent: fabric_removed\ndata: {\"fabric_index\":1}\n\n\r\revent: y "
	src.publish(t.Context(), Event{Type: EventEndpointsChanged, Data: map[string]string{"k": forged}})
	src.publish(t.Context(), Event{Type: EventEndpointsChanged, Data: json.RawMessage("{\n\"a\":\n1\n}")})
	src.publish(t.Context(), Event{Type: EventEndpointsChanged, Data: json.RawMessage("{}\n\nevent: fabric_removed\ndata: {}")})
	src.publish(t.Context(), Event{Type: EventExposureChanged, Data: struct{}{}})
	// Every line is an event line, one data line of valid JSON, a comment or
	// the empty line that ends a frame; a frame has exactly one data line.
	var types []string
	sc := bufio.NewScanner(res.Body)
	dataLines, last := 0, ""
	for sc.Scan() {
		line := sc.Text()
		switch {
		case line == "":
			if last != "" && !strings.HasPrefix(last, ":") && dataLines != 1 {
				t.Errorf("a frame with %d data lines", dataLines)
			}
			dataLines = 0
		case strings.HasPrefix(line, ":"):
		case strings.HasPrefix(line, "event: "):
			types = append(types, strings.TrimPrefix(line, "event: "))
		case strings.HasPrefix(line, "data: "):
			dataLines++
			if data := strings.TrimPrefix(line, "data: "); strings.ContainsRune(data, '\r') || !json.Valid([]byte(data)) {
				t.Errorf("a data line that is not one JSON value: %q", line)
			}
		default:
			t.Errorf("a line of no kind: %q", line)
		}
		last = line
		if line == "" && len(types) > 0 && types[len(types)-1] == EventExposureChanged {
			break
		}
	}
	if want := []string{EventEndpointsChanged, EventEndpointsChanged, EventExposureChanged}; !slices.Equal(types, want) {
		t.Errorf("event lines %v, want %v", types, want)
	}
}

// A client that falls behind the buffer gets the events buffered so far, in
// order and without a hole, and then the end of the stream: it reconnects and
// reads again, so an event it did not get is not lost unnoticed. A client that
// keeps up stays connected.
func TestStream_EndsWhenTheClientFallsBehind(t *testing.T) {
	h, _ := newTestHandler(t, testOptions{})
	h.heartbeat = time.Hour
	serve := func(ctx context.Context, events int) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		h.serveSSE(ctx, rec, true, nil, func(fn func(context.Context, Event)) func() {
			for i := range events {
				fn(ctx, Event{Type: EventAttributeChanged, Data: i})
			}
			return func() {}
		})
		return rec
	}
	for _, events := range []int{streamBuffer + 1, 3 * streamBuffer} {
		ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		body := serve(ctx, events).Body.String()
		if ctx.Err() != nil {
			t.Fatalf("%d events: the stream did not end", events)
		}
		cancel()
		var want strings.Builder
		want.WriteString(": connected\n\n")
		for i := range streamBuffer {
			fmt.Fprintf(&want, "event: attribute_changed\ndata: %d\n\n", i)
		}
		if body != want.String() {
			t.Errorf("%d events: %q", events, body)
		}
	}
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
		defer cancel()
		if body := serve(ctx, streamBuffer).Body.String(); ctx.Err() == nil || strings.Count(body, "event: ") != streamBuffer {
			t.Errorf("a client that keeps up: ended early (%v) after %d events", ctx.Err() == nil, strings.Count(body, "event: "))
		}
	})
}
