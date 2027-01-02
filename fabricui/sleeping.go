// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"net/http"
	"time"
)

// readWake is how long a read waits for a sleeping node when the request does
// not say. A request that changes the node does not wait: a command such as
// unlock must not run long after the click.
const readWake = 15 * time.Second

// maxWakeSeconds bounds wait_seconds (contract 0.31.0).
const maxWakeSeconds = 900

// awake returns once n can hear a request, for at most wait_seconds, or absent
// when the request does not say. Nothing was sent when it fails. The server's
// stop ends the wait as its end does.
func (s *controllerServer) awake(ctx context.Context, n ControllerNode, seconds *int, absent time.Duration) error {
	wait := absent
	if seconds != nil {
		if *seconds < 0 || *seconds > maxWakeSeconds {
			return badRequest("wait_seconds: %d is not 0 to %d", *seconds, maxWakeSeconds)
		}
		wait = time.Duration(*seconds) * time.Second
	}
	waiting, release := s.h.untilDone(ctx)
	defer release()
	err := n.AwaitAwake(waiting, wait)
	if err != nil && isStopping(waiting) {
		next, _ := n.Asleep()
		return &NodeAsleepError{Node: n.ID(), NextCheckIn: next}
	}
	return err
}

// asleepBody is node_asleep: the problem and the node with its next check-in.
type asleepBody struct {
	problem
	NodeIDHex   string     `json:"node_id_hex,omitempty"`
	NextCheckIn *time.Time `json:"next_check_in,omitempty"`
}

func writeNodeAsleep(w http.ResponseWriter, r *http.Request, err error) {
	p := asleepBody{problem: newProblem(r, http.StatusBadGateway, codeNodeAsleep, "The device is asleep", "the device did not wake in time; nothing was sent")}
	if e, ok := errors.AsType[*NodeAsleepError](err); ok {
		p.NodeIDHex, p.NextCheckIn = hex64(e.Node), optTime(e.NextCheckIn)
	}
	writeProblemBody(w, http.StatusBadGateway, codeNodeAsleep, p)
}
