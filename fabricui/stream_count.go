// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"regexp"
	"slices"
	"sync"
	"time"
)

const (
	// checkWindow is the time a stream's client has to answer a check. It ends
	// before a refused newcomer comes back (streamRetryAfter).
	checkWindow = 4 * time.Second
	// checkEvery is how often the clients of a class are asked at most.
	checkEvery = 30 * time.Second
	// maxStreamCheckBytes bounds the answer's body.
	maxStreamCheckBytes = 64
)

// streamCount is the open streams and their bound. Requests without admin
// rights hold at most half of it, so an administrator's streams still open
// beside any number of them.
//
// A browser that vanished without a word looks like one on a quiet node: the
// kernel takes the heartbeats of both. So when a newcomer finds no place, the
// clients of its class are asked. A place is given away only by one that does
// not answer.
type streamCount struct {
	max int

	mu sync.Mutex
	// open is in the order the streams opened.
	open []*streamPlace
	// readers and admins are the checks of the two classes.
	readers, admins streamChecks
}

// streamPlace is one open stream's.
type streamPlace struct {
	admin bool
	since time.Time
	// taken is closed when the place was given away.
	taken chan struct{}
	// check has the id to ask the client with; the stream sends it.
	check chan string
	// id is the one the client was asked with and has not answered; empty
	// outside a check.
	id string
}

// streamChecks is the last check of a class.
type streamChecks struct {
	began   time.Time
	running bool
	// wanted is how many newcomers found no place while it ran.
	wanted int
}

// share is the places requests without admin rights may hold: half, and at
// least one, since a single place cannot be shared.
func (c *streamCount) share() int { return max(c.max/2, 1) }

// free is the places a request of the class can have; the caller holds mu.
func (c *streamCount) free(admin bool) int {
	free := c.max - len(c.open)
	if admin {
		return free
	}
	readers := 0
	for _, p := range c.open {
		if !p.admin {
			readers++
		}
	}
	return min(free, c.share()-readers)
}

func (c *streamCount) checks(admin bool) *streamChecks {
	if admin {
		return &c.admins
	}
	return &c.readers
}

// acquire takes a free place for one stream; nil without one. The clients of
// the class are then asked, unless they were a short while ago, and a later
// try has the place of one that did not answer.
func (c *streamCount) acquire(admin bool) *streamPlace {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.free(admin) <= 0 {
		c.ask(admin)
		return nil
	}
	p := &streamPlace{admin: admin, since: time.Now(), taken: make(chan struct{}), check: make(chan string, 1)}
	c.open = append(c.open, p)
	return p
}

// ask counts a newcomer without a place, and begins a check of its class when
// one is due; the caller holds mu.
func (c *streamCount) ask(admin bool) {
	ch := c.checks(admin)
	if ch.running {
		ch.wanted++
		return
	}
	if !ch.began.IsZero() && time.Since(ch.began) < checkEvery {
		return
	}
	*ch = streamChecks{began: time.Now(), running: true, wanted: 1}
	for _, p := range c.open {
		if p.admin != admin {
			continue
		}
		p.id = newStreamCheckID()
		select {
		case <-p.check: // one the stream could not send yet
		default:
		}
		p.check <- p.id
	}
	time.AfterFunc(checkWindow, func() { c.settle(admin) })
}

// settle ends a check: of the clients that did not answer, the oldest give
// their places away, as many as newcomers still lack one. Of the readers' only
// one does in a check: their half is small, and a client that could not answer
// in time keeps its stream more often.
func (c *streamCount) settle(admin bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	ch := c.checks(admin)
	lacking := ch.wanted - max(c.free(admin), 0)
	if !admin {
		lacking = min(lacking, 1)
	}
	ch.running = false
	c.open = slices.DeleteFunc(c.open, func(p *streamPlace) bool {
		if p.admin != admin {
			return false
		}
		silent := p.id != ""
		p.id = ""
		if !silent || lacking <= 0 {
			return false
		}
		lacking--
		close(p.taken)
		return true
	})
}

// alive is the answer of the client that was asked with id. An id counts once,
// for the stream it was sent on, while its check runs; any other says nothing.
func (c *streamCount) alive(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if i := slices.IndexFunc(c.open, func(p *streamPlace) bool { return p.id != "" && p.id == id }); i >= 0 {
		c.open[i].id = ""
	}
}

// release gives p back, unless it was given away.
func (c *streamCount) release(p *streamPlace) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if i := slices.Index(c.open, p); i >= 0 {
		c.open = slices.Delete(c.open, i, i+1)
	}
}

// count is how many streams hold a place.
func (c *streamCount) count() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.open)
}

// streamCheckIDPattern is the contract's StreamCheck.id.
var streamCheckIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)

func newStreamCheckID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// streamAlive serves POST /stream/alive. It is open, since a reader holds a
// place too, and it does not tell whether the id was known.
func (h *handler) streamAlive(w http.ResponseWriter, r *http.Request) {
	if !h.originAllowed(r) {
		writeProblem(w, r, http.StatusForbidden, codeOriginNotAllowed, "Origin not allowed", "the handler does not admit this origin")
		return
	}
	if r.Body != nil {
		r.Body = http.MaxBytesReader(w, r.Body, maxStreamCheckBytes)
	}
	var body StreamCheckEvent
	if err := decodeJSON(w, r, &body); err != nil {
		badBody(w, r, err)
		return
	}
	if !streamCheckIDPattern.MatchString(body.ID) {
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request body", "id: not 22 of A-Z, a-z, 0-9, _ and -")
		return
	}
	h.streams.alive(body.ID)
	w.WriteHeader(http.StatusNoContent)
}
