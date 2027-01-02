// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"thingfabric.dev/go-fabric-ui/internal/version"
)

// Both statuses name the module's version, without admin rights too: a page
// that was loaded before an update tells by it that it is old.
func TestStatus_NamesTheVersion(t *testing.T) {
	h, err := NewHandler(Options{Controller: NewMemoryController(), Admin: func(*http.Request) bool { return false }})
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/node/status", "/controller/status"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, DefaultPrefix+path, http.NoBody)
		req.Host = "localhost"
		h.ServeHTTP(rec, req)
		var st struct {
			UIVersion string `json:"ui_version"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil || st.UIVersion != version.Version {
			t.Errorf("%s: %d %s, want ui_version %s", path, rec.Code, rec.Body, version.Version)
		}
	}
}
