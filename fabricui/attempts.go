// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"container/list"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// The throttle of wrong admin secrets (issue 102): per source, a bounded table
// with expiry.
const (
	// attemptWindow is the window a source's wrong secrets are counted
	// in, from its first; the entry expires with it.
	attemptWindow = time.Minute
	// attemptLimit is the wrong secrets a source may send in a window;
	// from then on every request of it that carries a secret, the right
	// one too, answers 429 until the window ends.
	attemptLimit = 5
	// attemptSources bounds the table; in a full one the oldest entry
	// gives way to a new source.
	attemptSources = 1024
)

// attemptLimiter counts wrong admin secrets per source, and a source's
// count concerns that source alone: whatever others send, one without
// attemptLimit wrong secrets of its own is never refused. The price is
// that the sum over all sources has no bound: a client with more than
// attemptSources addresses tries as fast as the server answers. A bound on
// the sum would be one a client with many addresses could use up on
// purpose, and the right secret of everyone else would be refused with it.
type attemptLimiter struct {
	now     func() time.Time
	mu      sync.Mutex
	sources map[string]*attemptEntry
	// order holds the entries by start, the oldest first: an entry's
	// start never moves, so appending keeps the order.
	order list.List
}

// attemptEntry is one source's window.
type attemptEntry struct {
	source string
	start  time.Time
	fails  int
}

func newAttemptLimiter(now func() time.Time) *attemptLimiter {
	return &attemptLimiter{now: now, sources: map[string]*attemptEntry{}}
}

// attempt is one try of source: it reports how long source still waits,
// and 0 when right was asked, counting a wrong secret. The test, the
// comparison and the count are one step under the lock, so requests sent at
// once get no more tries than requests sent one after another. right is
// not asked for a source that waits.
func (l *attemptLimiter) attempt(source string, right func() bool) (wait time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.expire(now)
	e := l.sources[source]
	if e != nil && e.fails >= attemptLimit {
		return e.start.Add(attemptWindow).Sub(now)
	}
	if right() {
		return 0
	}
	if e == nil {
		if len(l.sources) >= attemptSources {
			l.drop(l.order.Front())
		}
		e = &attemptEntry{source: source, start: now}
		l.sources[source] = e
		l.order.PushBack(e)
	}
	e.fails++
	return 0
}

// expire removes the entries whose window ended. Called with l.mu held.
func (l *attemptLimiter) expire(now time.Time) {
	for f := l.order.Front(); f != nil; f = l.order.Front() {
		if e, ok := f.Value.(*attemptEntry); ok && now.Before(e.start.Add(attemptWindow)) {
			return
		}
		l.drop(f)
	}
}

// drop removes the entry f holds. Called with l.mu held.
func (l *attemptLimiter) drop(f *list.Element) {
	if e, ok := l.order.Remove(f).(*attemptEntry); ok {
		delete(l.sources, e.source)
	}
}

// size is the table's entries (tests).
func (l *attemptLimiter) size() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.sources)
}

// sourceOf is the request's source: the remote address without its
// port. Behind a proxy every request shares the proxy's.
func sourceOf(r *http.Request) string {
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil && host != "" {
		return host
	}
	if r.RemoteAddr == "" {
		return "-"
	}
	return r.RemoteAddr
}

// secretGate throttles the host's admin secret (Options.AdminSecret):
// a request that carries X-Fabric-UI-Token from a source that sent
// attemptLimit wrong ones in the window answers 429 too_many_attempts
// with Retry-After before the secret is compared, the right one
// included, so the answer's time tells nothing of it; a wrong one is
// counted. A request without the header passes as it is.
func (h *handler) secretGate(next http.Handler) http.Handler {
	if h.attempts == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := r.Header.Get(TokenHeader)
		if got == "" {
			next.ServeHTTP(w, r)
			return
		}
		if wait := h.attempts.attempt(sourceOf(r), func() bool { return h.tokenMatches(got) }); wait > 0 {
			if sw, ok := w.(*statusWriter); ok {
				// Declared at the handler level, not per operation.
				sw.pathLevel = true
			}
			w.Header().Set("Retry-After", strconv.Itoa(int((wait+time.Second-1)/time.Second)))
			writeProblem(w, r, http.StatusTooManyRequests, codeTooManyAttempts, "Too many attempts",
				"too many wrong admin secrets from this address; try again later")
			return
		}
		next.ServeHTTP(w, r)
	})
}
