// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// streamBuffer is how many events a slow stream client may fall behind. An
// event that finds the buffer full ends the stream once the buffered ones
// are written: the client reconnects and reads again what it shows. Dropping
// events instead, the oldest or the newest, would leave a client with a stale
// view and no sign of it. Measured: six streams of one controller all stayed
// while 200 devices became reachable in one loop.
const streamBuffer = 1024

// streamRetryAfter is the Retry-After, in seconds, of a stream refused at
// Options.MaxStreams.
const streamRetryAfter = 5

// stream serves GET /node/stream: server-sent events from the handler's
// own routes, the node's transitions (node.Observe) and the host's
// source, with a comment line every 15 s so a proxy keeps the connection
// open. It replaces loom's WebSocket topics
// (internal/north/rest/handlers/matter_events.go:62-82 at b40b289a).
func (h *handler) stream(w http.ResponseWriter, r *http.Request) {
	if streamHead(w, r) {
		return
	}
	// Read before serveSSE subscribes: a Set after this read ends the
	// stream (NodeSwitch.swapped).
	swapped := h.nodeSwapped()
	// The admin test runs once, when the stream opens.
	admin := h.requestAdmin(r)
	h.serveSSE(r.Context(), w, admin, swapped, func(fn func(context.Context, Event)) func() { return h.subscribeAs(admin, fn) })
}

// nodeSwapped is closed when the host sets another node into the [NodeSwitch]
// this handler serves; nil, never closed, for any other source.
func (h *handler) nodeSwapped() <-chan struct{} {
	if a, ok := h.node.(nodeAdapter); ok {
		if sw, ok := a.n.(*NodeSwitch); ok {
			return sw.swapped()
		}
	}
	return nil
}

// streamHead answers a stream request that is not a GET — a HEAD, which the
// mux matches on a GET pattern — with the stream's headers and no body, and
// reports whether it did. net/http discards a HEAD answer's body without an
// error, so a stream served for HEAD would notice a client's leaving only
// through the request's context, which a client that sent one more byte never
// cancels.
func streamHead(w http.ResponseWriter, r *http.Request) bool {
	if r.Method == http.MethodGet {
		return false
	}
	writeStreamHeaders(w)
	return true
}

// writeStreamHeaders writes the header of a server-sent event stream.
func writeStreamHeaders(w http.ResponseWriter) {
	hdr := w.Header()
	hdr.Set("Content-Type", "text/event-stream")
	hdr.Set("Cache-Control", "no-store")
	hdr.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
}

// serveSSE serves server-sent events from subscribe until ctx ends or
// swapped is closed, with a comment line every heartbeat: the node stream
// and the controller stream (GET /controller/stream) alike. swapped is
// the node stream's NodeSwitch.Set (nodeSwapped); nil for the others. admin
// is whether the request has admin rights.
func (h *handler) serveSSE(ctx context.Context, w http.ResponseWriter, admin bool, swapped <-chan struct{}, subscribe func(func(context.Context, Event)) func()) {
	// Every stream of the handler counts against Options.MaxStreams, the
	// node's, the controller's and the log's alike, one without admin rights
	// against their share of it too.
	place := h.streams.acquire(admin)
	if place == nil {
		w.Header().Set("Retry-After", strconv.Itoa(streamRetryAfter))
		detail := fmt.Sprintf("the handler serves %d event streams at once", h.streams.max)
		if !admin {
			detail += fmt.Sprintf(", %d of them without admin rights", h.streams.share())
		}
		writeProblem(w, nil, http.StatusServiceUnavailable, codeTooManyStreams, "Too many streams", detail)
		return
	}
	defer h.streams.release(place)
	rc := http.NewResponseController(w)
	ch := make(chan Event, streamBuffer)
	// behind is closed by the first event that finds the buffer full; no
	// event is taken after it, so what the client gets has no hole.
	behind := make(chan struct{})
	fallBehind := sync.OnceFunc(func() { close(behind) })
	push := func(_ context.Context, ev Event) {
		select {
		case <-behind:
			return
		default:
		}
		select {
		case ch <- ev:
		default:
			fallBehind()
		}
	}
	// The node's observers are registered for this stream while it is
	// open (node.Observe) and removed when it closes.
	defer subscribe(push)()

	// Every write gets two heartbeats to complete, so one that waits for a
	// client that stopped reading ends. It waits only once the socket buffers
	// are full: until then the client, or one that vanished, goes unnoticed
	// (streamCount). A writer without deadlines (ErrNotSupported) goes without.
	writable, unwatch := streamDeadlines(rc, 2*h.heartbeat, h.hostDone)
	defer unwatch()

	writable()
	writeStreamHeaders(w)
	if _, err := fmt.Fprint(w, ": connected\n\n"); err != nil {
		return
	}
	if err := rc.Flush(); err != nil {
		// A writer that cannot flush (a host middleware without Unwrap) would
		// hold every frame back; the page would reconnect at each heartbeat
		// without a word in the log.
		if errors.Is(err, http.ErrNotSupported) {
			h.log.WarnContext(ctx, "fabricui.stream.flush_failed", "error", err.Error())
		}
		return
	}

	tick := time.NewTicker(h.heartbeat)
	defer tick.Stop()
	overflow, ending := behind, false
	for !ending || len(ch) > 0 {
		select {
		case <-ctx.Done():
			return
		case <-h.done:
			// The registry deleted this node.
			return
		case <-place.taken:
			h.log.DebugContext(ctx, "fabricui.stream.place_taken", "open", time.Since(place.since))
			return
		case id := <-place.check:
			data, _ := json.Marshal(StreamCheckEvent{ID: id}) //nolint:errchkjson // one string
			writable()
			if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", EventStreamCheck, data); err != nil {
				return
			}
		case <-h.hostDone:
			// The host shuts down (Options.Done).
			return
		case <-swapped:
			// The host set a new node: the page reconnects and observes it.
			return
		case <-overflow:
			ending, overflow = true, nil
			continue
		case <-tick.C:
			writable()
			if _, err := fmt.Fprint(w, ": heartbeat\n\n"); err != nil {
				return
			}
		case ev := <-ch:
			// The type goes into the frame verbatim: one that is not
			// [a-z_]+ (a line break from a host's Options.Events) would
			// forge a frame, so it is dropped and logged without its
			// payload. Every type this module publishes passes.
			if !validEventType(ev.Type) {
				h.log.WarnContext(ctx, "fabricui.stream.invalid_type", "type", truncate(ev.Type, maxLoggedType))
				break
			}
			data, err := json.Marshal(ev.Data)
			if err != nil {
				h.log.WarnContext(ctx, "fabricui.stream.encode_failed", "type", ev.Type, "error", err.Error())
				break
			}
			writable()
			if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev.Type, data); err != nil {
				return
			}
		}
		if len(ch) > 0 {
			// One flush for a burst: one each is too slow for it, and the
			// buffer fills under a client that reads at once.
			continue
		}
		if err := rc.Flush(); err != nil {
			return
		}
	}
	h.log.DebugContext(ctx, "fabricui.stream.behind", "buffer", streamBuffer)
}

// streamDeadlines bounds the writes of one stream: writable gives the next one
// d, and a write that waits when the host stops ends at once, so a client that
// does not read does not hold the stop. stop ends the watch before the stream's
// handler returns, and leaves the server a second to write the stream's end.
func streamDeadlines(rc *http.ResponseController, d time.Duration, hostDone <-chan struct{}) (writable, stop func()) {
	var mu sync.Mutex
	stopped := false
	over := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		select {
		case <-over:
			return
		case <-hostDone:
		}
		mu.Lock()
		defer mu.Unlock()
		stopped = true
		_ = rc.SetWriteDeadline(time.Now())
	})
	writable = func() {
		mu.Lock()
		defer mu.Unlock()
		if !stopped {
			_ = rc.SetWriteDeadline(time.Now().Add(d))
		}
	}
	return writable, func() {
		close(over)
		wg.Wait()
		if stopped {
			_ = rc.SetWriteDeadline(time.Now().Add(time.Second))
		}
	}
}

// validEventType reports whether t is a non-empty [a-z_]+.
func validEventType(t string) bool {
	if t == "" {
		return false
	}
	for _, c := range []byte(t) {
		if (c < 'a' || c > 'z') && c != '_' {
			return false
		}
	}
	return true
}

// maxLoggedType bounds the invalid event type a log record carries: the
// host hands it in, and the log is itself served.
const maxLoggedType = 64

// truncate cuts s to at most n bytes.
func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
