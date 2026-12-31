// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"mime"
	"net/http"
	"reflect"
	"slices"
	"strings"
)

// errTrailingData refuses a body with more than one JSON value.
var errTrailingData = errors.New("data after the JSON value")

// errNullBody refuses a body that is null: every body is an object.
var errNullBody = errors.New("body is null")

// decodeStrict decodes data into v as every request body is read (contract
// 0.10.0): one JSON value and nothing after it but white space, no member the
// type does not name, and every member name exactly as the type spells it —
// encoding/json alone matches names case-insensitively. No member the contract
// requires is absent or null (0.30.0). The same holds for nested objects.
func decodeStrict(data []byte, v any) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return err
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return errTrailingData
	}
	var raw any
	gen := json.NewDecoder(bytes.NewReader(data))
	gen.UseNumber()
	if err := gen.Decode(&raw); err != nil {
		return err
	}
	if raw == nil {
		return errNullBody
	}
	return matchesType(raw, reflect.TypeOf(v), "body")
}

// rawMessageType is json.RawMessage, whose content is not checked.
var rawMessageType = reflect.TypeFor[json.RawMessage]()

// matchesType reports the first object member of raw whose name t does not
// spell exactly, walking structs, maps, slices and pointers; a member
// typed json.RawMessage or an interface is not walked.
//
// A struct's required members are there and not null, and no list holds a
// null: encoding/json leaves the zero value for either, and an empty list is a
// value of its own, the one that clears what a write replaces.
func matchesType(raw any, t reflect.Type, at string) error {
	for t != nil && t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	if t == nil || t == rawMessageType {
		return nil
	}
	switch v := raw.(type) {
	case map[string]any:
		switch t.Kind() {
		case reflect.Struct:
			fields := jsonFields(t)
			for k, val := range v {
				f, ok := fields[k]
				if !ok {
					return fmt.Errorf("%s: member %q is not named so in the contract", at, k)
				}
				if err := matchesType(val, f.typ, at+"."+k); err != nil {
					return err
				}
			}
			for _, k := range slices.Sorted(maps.Keys(fields)) {
				f := fields[k]
				if val, ok := v[k]; f.required && (!ok || val == nil && f.typ != rawMessageType) {
					return fmt.Errorf("%s: member %q is required", at, k)
				}
			}
		case reflect.Map:
			for k, val := range v {
				if err := matchesType(val, t.Elem(), at+"."+k); err != nil {
					return err
				}
			}
		default:
		}
	case []any:
		if t.Kind() == reflect.Slice || t.Kind() == reflect.Array {
			for i, val := range v {
				if val == nil && t.Elem().Kind() != reflect.Pointer && t.Elem() != rawMessageType {
					return fmt.Errorf("%s[%d] is null", at, i)
				}
				if err := matchesType(val, t.Elem(), fmt.Sprintf("%s[%d]", at, i)); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// jsonField is a struct's member: its type, and whether the contract requires
// it, which a body type says by the absence of omitempty
// (TestRequiredMembersMatchTheContract).
type jsonField struct {
	typ      reflect.Type
	required bool
}

// jsonFields are a struct's members by their JSON name, embedded structs
// flattened.
func jsonFields(t reflect.Type) map[string]jsonField {
	out := map[string]jsonField{}
	for f := range t.Fields() {
		if !f.IsExported() && !f.Anonymous {
			continue
		}
		name, options, _ := strings.Cut(f.Tag.Get("json"), ",")
		if name == "-" {
			continue
		}
		if f.Anonymous && name == "" {
			ft := f.Type
			if ft.Kind() == reflect.Pointer {
				ft = ft.Elem()
			}
			if ft.Kind() == reflect.Struct {
				maps.Copy(out, jsonFields(ft))
				continue
			}
		}
		if name == "" {
			name = f.Name
		}
		out[name] = jsonField{typ: f.Type, required: !slices.Contains(strings.Split(options, ","), "omitempty")}
	}
	return out
}

// jsonBody answers 415 unsupported_media_type for a request that carries
// a body whose Content-Type is not application/json (parameters allowed,
// case-insensitive), a body without a Content-Type included, and reports
// whether the request may go on. A body of unknown length is peeked at.
func jsonBody(w http.ResponseWriter, r *http.Request) bool {
	if !hasBody(r) {
		return true
	}
	mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err == nil && mt == "application/json" {
		return true
	}
	writeProblem(w, r, http.StatusUnsupportedMediaType, codeUnsupportedMediaType, "Unsupported media type",
		"a request body is application/json")
	return false
}

// hasBody reports whether r carries a body of at least one byte; a body
// of unknown length keeps the byte it was peeked for.
func hasBody(r *http.Request) bool {
	switch {
	case r.Body == nil, r.Body == http.NoBody, r.ContentLength == 0:
		return false
	case r.ContentLength > 0:
		return true
	}
	var one [1]byte
	n, _ := io.ReadFull(r.Body, one[:])
	if n == 0 {
		return false
	}
	r.Body = struct {
		io.Reader
		io.Closer
	}{io.MultiReader(bytes.NewReader(one[:n]), r.Body), r.Body}
	return true
}

// readBody reads r's body, bounded by maxBodyBytes.
func readBody(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	if r.Body == nil {
		return nil, nil
	}
	return io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodyBytes))
}

// allowedMethods are the methods mux serves r's path with other than
// through catchAll, plus HEAD where GET is, sorted: the Allow header of a
// 405 (contract 0.10.0, MethodNotAllowed).
func allowedMethods(mux *http.ServeMux, r *http.Request, catchAll string) []string {
	var out []string
	for _, m := range []string{http.MethodDelete, http.MethodGet, http.MethodPost, http.MethodPut} {
		probe := &http.Request{Method: m, URL: r.URL, Host: r.Host, Header: http.Header{}}
		if _, p := mux.Handler(probe); p != "" && p != catchAll {
			out = append(out, m)
		}
	}
	if slices.Contains(out, http.MethodGet) {
		out = append(out, http.MethodHead)
	}
	slices.Sort(out)
	return out
}

// noRoute answers a request no route of mux serves: 405 with Allow when
// the path is served with another method, else 404.
func noRoute(w http.ResponseWriter, r *http.Request, mux *http.ServeMux, catchAll string) {
	if sw, ok := w.(*statusWriter); ok {
		sw.pathLevel = true
	}
	if allow := allowedMethods(mux, r, catchAll); len(allow) > 0 {
		w.Header().Set("Allow", strings.Join(allow, ", "))
		writeProblem(w, r, http.StatusMethodNotAllowed, codeMethodNotAllowed, "Method not allowed", r.Method+" "+r.URL.Path)
		return
	}
	writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such route", r.Method+" "+r.URL.Path)
}
