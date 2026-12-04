// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package fabricui

import (
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// The throttle of wrong admin secrets (issue 102, owner decision
// 2026-12-04): per source, a bounded table with expiry.
const (
	// attemptWindow is the window a source's wrong secrets are counted
	// in, from its first; the entry expires with it.
	attemptWindow = time.Minute
	// attemptLimit is the wrong secrets a source may send in a window;
	// from then on every request of it that carries a secret, the right
	// one too, answers 429 until the window ends.
	attemptLimit = 5
	// attemptSources bounds the table. A source that finds it full of
	// live entries is counted in one shared overflow entry, so many
	// sources neither grow the table nor escape the limit.
	attemptSources = 1024
)

// overflowSource is the key of the shared overflow entry; no remote
// address is empty.
const overflowSource = ""

// attemptLimiter counts wrong admin secrets per source.
type attemptLimiter struct {
	now     func() time.Time
	mu      sync.Mutex
	sources map[string]*attemptEntry
}

// attemptEntry is one source's window.
type attemptEntry struct {
	start time.Time
	fails int
}

func newAttemptLimiter(now func() time.Time) *attemptLimiter {
	return &attemptLimiter{now: now, sources: map[string]*attemptEntry{}}
}

// blocked reports how long source still waits; 0 when it may try.
func (l *attemptLimiter) blocked(source string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	e := l.entry(source, now, false)
	if e == nil || e.fails < attemptLimit {
		return 0
	}
	return e.start.Add(attemptWindow).Sub(now)
}

// fail counts one wrong secret of source.
func (l *attemptLimiter) fail(source string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.entry(source, now, true).fails++
}

// entry is source's live entry, or with create a new one; an expired
// entry is removed on the way. A full table is swept of expired
// entries first; still full, the overflow entry stands in. Called with
// l.mu held.
func (l *attemptLimiter) entry(source string, now time.Time, create bool) *attemptEntry {
	if e, ok := l.sources[source]; ok {
		if now.Before(e.start.Add(attemptWindow)) {
			return e
		}
		delete(l.sources, source)
	}
	if !create {
		if e, ok := l.sources[overflowSource]; ok && len(l.sources) >= attemptSources && now.Before(e.start.Add(attemptWindow)) {
			// A source the full table could not take is counted there.
			return e
		}
		return nil
	}
	if len(l.sources) >= attemptSources {
		for k, e := range l.sources {
			if !now.Before(e.start.Add(attemptWindow)) {
				delete(l.sources, k)
			}
		}
	}
	if len(l.sources) >= attemptSources {
		source = overflowSource
		if e, ok := l.sources[source]; ok {
			return e
		}
		// The overflow entry may exceed the bound by this one.
	}
	e := &attemptEntry{start: now}
	l.sources[source] = e
	return e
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
		source := sourceOf(r)
		if wait := h.attempts.blocked(source); wait > 0 {
			if sw, ok := w.(*statusWriter); ok {
				// Declared at the handler level, not per operation.
				sw.pathLevel = true
			}
			w.Header().Set("Retry-After", strconv.Itoa(int((wait+time.Second-1)/time.Second)))
			writeProblem(w, r, http.StatusTooManyRequests, codeTooManyAttempts, "Too many attempts",
				"too many wrong admin secrets from this address; try again later")
			return
		}
		if !h.tokenMatches(got) {
			h.attempts.fail(source)
		}
		next.ServeHTTP(w, r)
	})
}
