// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// ended reports whether p gave its place away.
func ended(p *streamPlace) bool {
	select {
	case <-p.taken:
		return true
	default:
		return false
	}
}

// answering is a client that answers every check of p while it has its place
// and the test runs; asked counts them.
func answering(t *testing.T, c *streamCount, p *streamPlace) (asked *atomic.Int32) {
	t.Helper()
	asked = new(atomic.Int32)
	go func() {
		for {
			select {
			case id := <-p.check:
				asked.Add(1)
				c.alive(id)
			case <-p.taken:
				return
			case <-t.Context().Done():
				return
			}
		}
	}()
	return asked
}

// Readers whose clients answer keep their places however often another stream
// is opened, and however old theirs are.
func TestStreamCount_AnsweringReadersKeepTheirPlaces(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := &streamCount{max: 4}
		places := []*streamPlace{c.acquire(false), c.acquire(false)}
		for _, p := range places {
			answering(t, c, p)
		}
		time.Sleep(time.Hour)
		for range 60 {
			if c.acquire(false) != nil {
				t.Fatal("a newcomer got a place")
			}
			time.Sleep(time.Second)
		}
		for i, p := range places {
			if ended(p) {
				t.Errorf("reader %d was ended", i)
			}
		}
	})
}

// As many pages as there are places, all in use, and one more: none of them is
// ended, in no round.
func TestStreamCount_LivingPagesEndNoOther(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := &streamCount{max: 3}
		places, asked := make([]*streamPlace, 0, c.max), make([]*atomic.Int32, 0, c.max)
		for range c.max {
			p := c.acquire(true)
			places, asked = append(places, p), append(asked, answering(t, c, p))
		}
		time.Sleep(time.Hour)
		for range 3 {
			if c.acquire(true) != nil {
				t.Fatal("one more got a place")
			}
			time.Sleep(checkEvery)
		}
		for i, p := range places {
			if ended(p) || asked[i].Load() != 3 {
				t.Errorf("page %d: ended %t, asked %d times, want 3", i, ended(p), asked[i].Load())
			}
		}
	})
}

// The stream whose client does not answer gives its place away when the check
// is over, whatever its age; the newcomer's retry gets it.
func TestStreamCount_ASilentOneGivesWay(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := &streamCount{max: 3}
		old := c.acquire(true)
		answering(t, c, old)
		time.Sleep(time.Second)
		silent := c.acquire(true)
		time.Sleep(time.Second)
		young := c.acquire(true)
		answering(t, c, young)
		if c.acquire(true) != nil {
			t.Fatal("a place before the check was over")
		}
		time.Sleep(checkWindow - time.Millisecond)
		synctest.Wait()
		if ended(silent) {
			t.Error("ended before its time to answer was over")
		}
		time.Sleep(time.Millisecond)
		synctest.Wait()
		if !ended(silent) || ended(old) || ended(young) {
			t.Errorf("silent ended %t, the answering ones %t and %t", ended(silent), ended(old), ended(young))
		}
		c.release(silent) // its handler returns
		time.Sleep(streamRetryAfter*time.Second - checkWindow)
		if c.acquire(true) == nil || c.count() != 3 {
			t.Errorf("the retry got no place; %d hold one", c.count())
		}
	})
}

// Of several silent streams the oldest give way, as many as newcomers wait,
// of the readers' one in a check: none when a place became free meanwhile. The
// other class keeps its own.
func TestStreamCount_NoMoreGiveWayThanNewcomersWait(t *testing.T) {
	for _, c := range []struct {
		name          string
		admin         bool
		newcomers     int
		leaves        bool
		first, second bool
	}{
		{"one administrator", true, 1, false, true, false},
		{"two administrators", true, 2, false, true, true},
		{"one administrator, one leaves", true, 1, true, false, false},
		{"one reader", false, 1, false, true, false},
		{"three readers", false, 3, false, true, false},
		{"one reader, one leaves", false, 1, true, false, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := &streamCount{max: 6}
				if c.admin {
					s.max = 4 // one reader's beside three
				}
				other := s.acquire(!c.admin)
				first, second, third := s.acquire(c.admin), s.acquire(c.admin), s.acquire(c.admin)
				for range c.newcomers {
					if s.acquire(c.admin) != nil {
						t.Fatal("a place at once")
					}
				}
				if c.leaves {
					s.release(third)
				}
				time.Sleep(checkWindow)
				synctest.Wait()
				if ended(first) != c.first || ended(second) != c.second || ended(third) || ended(other) {
					t.Errorf("ended: %t %t %t, the other class's %t", ended(first), ended(second), ended(third), ended(other))
				}
			})
		})
	}
}

// The clients of a class are asked once in checkEvery at most, each class for
// itself.
func TestStreamCount_ChecksAreRare(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := &streamCount{max: 2}
		reader, admin := c.acquire(false), c.acquire(true)
		readers, admins := answering(t, c, reader), answering(t, c, admin)
		expect := func(at string, r, a int32) {
			t.Helper()
			synctest.Wait()
			if readers.Load() != r || admins.Load() != a {
				t.Errorf("%s: readers asked %d times, administrators %d, want %d and %d", at, readers.Load(), admins.Load(), r, a)
			}
		}
		c.acquire(false)
		c.acquire(false)
		expect("two newcomers", 1, 0)
		time.Sleep(checkEvery - time.Millisecond)
		c.acquire(false)
		expect("one inside the interval", 1, 0)
		c.acquire(true)
		expect("an administrator", 1, 1)
		time.Sleep(time.Millisecond)
		c.acquire(false)
		expect("one after the interval", 2, 1)
	})
}

// An id speaks for the place it was sent to, in its check, once.
func TestStreamCount_ForeignAndSpentIDs(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := &streamCount{max: 2}
		one, other := c.acquire(true), c.acquire(true)
		c.acquire(true)
		synctest.Wait()
		if len(one.check) != 1 || len(other.check) != 1 {
			t.Fatal("not asked")
		}
		first, spent := <-one.check, <-other.check
		c.alive(first)
		c.alive(spent)
		time.Sleep(checkEvery)
		if ended(one) || ended(other) {
			t.Fatal("an answering stream was ended")
		}
		c.acquire(true)
		for _, id := range []string{first, spent, "", "AAAAAAAAAAAAAAAAAAAAAA"} {
			c.alive(id)
		}
		c.alive(<-other.check)
		time.Sleep(checkWindow)
		synctest.Wait()
		if !ended(one) || ended(other) {
			t.Errorf("the silent one ended %t, the answering one %t", ended(one), ended(other))
		}
	})
}

// streamRecorder is a recorder that is read while its stream writes.
type streamRecorder struct {
	mu sync.Mutex
	*httptest.ResponseRecorder
}

func (r *streamRecorder) Write(b []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.ResponseRecorder.Write(b)
}

func (r *streamRecorder) Flush() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.ResponseRecorder.Flush()
}

func (r *streamRecorder) text() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.Body.String()
}

// streamRequest serves a stream until its context or the handler ends it.
func streamRequest(ctx context.Context, mux http.Handler, path, token string) (rec *streamRecorder, done chan struct{}) {
	req := httptest.NewRequestWithContext(ctx, http.MethodGet, DefaultPrefix+path, http.NoBody)
	if token != "" {
		req.Header.Set(TokenHeader, token)
	}
	rec, done = &streamRecorder{ResponseRecorder: httptest.NewRecorder()}, make(chan struct{})
	go func() { defer close(done); mux.ServeHTTP(rec, req) }()
	return rec, done
}

var checkFrame = regexp.MustCompile(`event: stream_check\ndata: (\{"id":"[A-Za-z0-9_-]{22}"\})\n\n`)

// Every kind of stream asks its client, a reader's too, and the answer over
// the route keeps the place; a client that says nothing has its stream ended,
// and the newcomer gets in at the time Retry-After names.
func TestStreams_TheCheckOverTheRoutes(t *testing.T) {
	for _, c := range []struct{ path, token string }{
		{"/node/stream", ""}, {"/node/stream", testToken}, {"/nodes/second/stream", testToken}, {"/controller/stream", testToken}, {"/operation/log/stream", testToken},
	} {
		t.Run(c.path+" "+c.token, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				h, mux := newTestHandler(t, testOptions{controller: NewMemoryController(), operations: sampleOperations(), second: secondNode()})
				h.streams.max = 1
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				old, done := streamRequest(ctx, mux, c.path, c.token)
				synctest.Wait()
				for round := range 2 {
					late, refused := streamRequest(ctx, mux, c.path, c.token)
					<-refused
					if late.Code != http.StatusServiceUnavailable || late.Header().Get("Retry-After") != "5" {
						t.Fatalf("the newcomer: %d %s", late.Code, late.Body)
					}
					synctest.Wait()
					asked := checkFrame.FindAllStringSubmatch(old.text(), -1)
					if len(asked) != round+1 {
						t.Fatalf("asked %d times, want %d: %q", len(asked), round+1, old.text())
					}
					if round == 0 {
						answer := httptest.NewRequestWithContext(ctx, http.MethodPost, DefaultPrefix+"/stream/alive", strings.NewReader(asked[0][1]))
						answer.Header.Set("Content-Type", "application/json")
						if rec := serve(mux, answer); rec.Code != http.StatusNoContent {
							t.Fatalf("the answer: %d %s", rec.Code, rec.Body)
						}
						time.Sleep(checkEvery)
						synctest.Wait()
						select {
						case <-done:
							t.Fatal("the stream was ended though its client answered")
						default:
						}
					}
				}
				time.Sleep(checkWindow)
				<-done
				time.Sleep(time.Second)
				next, _ := streamRequest(ctx, mux, c.path, c.token)
				synctest.Wait()
				if next.Code != http.StatusOK {
					t.Errorf("the retry: %d %s", next.Code, next.Body)
				}
				cancel()
				synctest.Wait()
			})
		})
	}
}

// The route tells nothing of an id, and takes nothing but one.
func TestStreamAlive_Answers(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	for _, c := range []struct {
		name, body, contentType, origin string
		status                          int
	}{
		{"unknown id", `{"id":"AAAAAAAAAAAAAAAAAAAAAA"}`, "application/json", "", http.StatusNoContent},
		{"no id", `{}`, "application/json", "", http.StatusBadRequest},
		{"not an id", `{"id":"AAAA"}`, "application/json", "", http.StatusBadRequest},
		{"another member", `{"id":"AAAAAAAAAAAAAAAAAAAAAA","a":1}`, "application/json", "", http.StatusBadRequest},
		{"no body", "", "", "", http.StatusBadRequest},
		{"too long", `{"id":"` + strings.Repeat("A", 64) + `"}`, "application/json", "", http.StatusRequestEntityTooLarge},
		{"not JSON", "id", "text/plain", "", http.StatusUnsupportedMediaType},
		{"another origin", `{"id":"AAAAAAAAAAAAAAAAAAAAAA"}`, "application/json", "https://elsewhere.example", http.StatusForbidden},
	} {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, DefaultPrefix+"/stream/alive", strings.NewReader(c.body))
		if c.contentType != "" {
			req.Header.Set("Content-Type", c.contentType)
		}
		if c.origin != "" {
			req.Header.Set("Origin", c.origin)
		}
		if rec := serve(mux, req); rec.Code != c.status {
			t.Errorf("%s: %d %s, want %d", c.name, rec.Code, rec.Body, c.status)
		}
	}
}
