// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Package arch holds the import guard: this module reaches go-fabric only
// through its facade, and depends on nothing but go-fabric and the standard
// library. A facade gap is a question for go-fabric, not a reason to import a
// package below it. Two places are wider by decision: the controller adapter
// fabricui/gofabric is the one package that knows go-fabric's controller
// facade, and internal/api, the handlers generated from the contract, uses
// oapi-codegen's runtime.
package arch

import (
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

const (
	module   = "thingfabric.dev/go-fabric-ui"
	goFabric = "thingfabric.dev/go-fabric"
)

// facade is what production code may import from go-fabric.
var facade = map[string]bool{
	goFabric + "/node":        true,
	goFabric + "/eligibility": true,
	goFabric + "/contract":    true,
	goFabric + "/clock":       true,
	// surface is the type package of node.Config.Surface and of
	// Node.Surface()'s result, a facade type package like eligibility:
	// go-fabric places it in the model-and-protocol layer beside contract
	// and eligibility (script/archcheck/layers.json:7 at v0.15.2).
	goFabric + "/surface": true,
	// schema.VersionProfile names clusters, their elements and device types
	// in one Matter version; the package holds generated data and no node
	// machinery.
	goFabric + "/schema": true,
	// datatype holds the typed Matter identifiers every facade signature
	// names (go-fabric v0.36.0); it imports nothing.
	goFabric + "/datatype": true,
	// generaldiagnostics' BootReasonEnum is the type of node.Node.BootReason's
	// result (go-fabric v0.38.0): a generated definition package, no node
	// machinery.
	goFabric + "/cluster/spec/generaldiagnostics": true,
	// diagreport is the type package of the facade's diagnostic reports:
	// node.DiagnosticReport and controller.DiagnosticReport alias its
	// Report, and its sentinels (ErrNoRecorder, ErrNoRecord) and
	// ReportID are what the Diagnose… methods and a failed Pair answer
	// (go-fabric v0.40.0). It imports the standard library only.
	goFabric + "/diagreport": true,
}

// adapterDir is the controller adapter; adapter is what it may import
// beside the facade: the controller facade, the Thread dataset codec and
// the generated cluster definitions it encodes ACL and Binding entries
// with.
const adapterDir = "fabricui/gofabric"

var adapter = map[string]bool{
	goFabric + "/controller":                                 true,
	goFabric + "/controller/client":                          true,
	goFabric + "/controller/commissioner":                    true,
	goFabric + "/controller/softwareupdate":                  true,
	goFabric + "/controller/link":                            true,
	goFabric + "/controller/topology":                        true,
	goFabric + "/diag":                                       true,
	goFabric + "/client/discovery":                           true,
	goFabric + "/thread":                                     true,
	goFabric + "/cluster/spec":                               true,
	goFabric + "/cluster/spec/accesscontrol":                 true,
	goFabric + "/cluster/spec/basicinformation":              true,
	goFabric + "/cluster/spec/binding":                       true,
	goFabric + "/cluster/spec/bridgeddevicebasicinformation": true,
	goFabric + "/cluster/spec/icdmanagement":                 true,
	goFabric + "/cluster/spec/operationalcredentials":        true,
}

// generatedDir holds the generated handlers; generated is the runtime
// they import.
const generatedDir = "internal/api"

var generated = map[string]bool{"github.com/oapi-codegen/runtime": true}

// testOnly is what a test may import beside the facade: the site the
// end-to-end test runs on, the device constructors it bridges with the one
// declaration a constructor asks for (a push button's Switch features), a
// cluster only Matter 1.7 has, the
// commissioner options fabrictest's Commission edits, and the in-memory BLE
// central a site's device is reached over (fabrictest/ble.go:18-28 at
// v0.18.0).
var testOnly = map[string]bool{
	goFabric + "/fabrictest":                                 true,
	goFabric + "/controller/ble/bletest":                     true,
	goFabric + "/device":                                     true,
	goFabric + "/cluster/spec/switchcluster":                 true,
	goFabric + "/cluster/spec/smokeconcentrationmeasurement": true,
	goFabric + "/cluster/spec/smokecoalarm":                  true,
	goFabric + "/controller/commissioner":                    true,
	goFabric + "/controller":                                 true,
	goFabric + "/controller/attestation":                     true,
}

func TestImportsStayOnTheFacade(t *testing.T) {
	root, err := filepath.Abs("../..")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "go.mod")); err != nil {
		t.Fatalf("module root not found at %s: %v", root, err)
	}
	files := 0
	err = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			switch d.Name() {
			case ".git", "node_modules", "ui", "dist":
				return filepath.SkipDir
			}
			// A nested module (tools/, the generator's and the contract
			// validator's) is not part of this module's build: its
			// requirements never reach a consumer.
			if path != root {
				if _, err := os.Stat(filepath.Join(path, "go.mod")); err == nil {
					return filepath.SkipDir
				}
			}
			return nil
		}
		if !strings.HasSuffix(path, ".go") {
			return nil
		}
		files++
		f, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, path)
		isTest := strings.HasSuffix(path, "_test.go")
		for _, imp := range f.Imports {
			p, _ := strconv.Unquote(imp.Path.Value)
			if msg := check(filepath.ToSlash(filepath.Dir(rel)), p, isTest); msg != "" {
				t.Errorf("%s imports %s: %s", rel, p, msg)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if files < 10 {
		t.Fatalf("walked only %d Go files; the guard is not looking at the module", files)
	}
}

// check returns why an import of p by a file of dir is not allowed, or "".
func check(dir, p string, isTest bool) string {
	first, _, _ := strings.Cut(p, "/")
	switch {
	case dir == adapterDir && adapter[p]:
		return ""
	case dir == generatedDir && generated[p]:
		return ""
	case !strings.Contains(first, "."):
		return "" // the standard library
	case p == module || strings.HasPrefix(p, module+"/"):
		return ""
	case facade[p]:
		return ""
	case isTest && testOnly[p]:
		return ""
	case p == goFabric || strings.HasPrefix(p, goFabric+"/"):
		return "below go-fabric's facade (node, eligibility, contract, clock, surface); report the gap to go-fabric"
	default:
		return "a dependency beyond go-fabric and the standard library"
	}
}

func TestCheckClassifies(t *testing.T) {
	for _, c := range []struct {
		dir    string
		path   string
		isTest bool
		ok     bool
	}{
		{"fabricui/gofabric", goFabric + "/controller", false, true},
		{"fabricui", goFabric + "/controller", false, false},
		{"fabricui/gofabric", goFabric + "/secure/setup", false, false},
		{"internal/api", "github.com/oapi-codegen/runtime", false, true},
		{"fabricui", "github.com/oapi-codegen/runtime", false, false},
		{"", "net/http", false, true},
		{"fabricui", goFabric + "/node", false, true},
		{"fabricui", goFabric + "/surface", false, true},
		{"fabricui", goFabric + "/diagreport", false, true},
		{"fabricui", goFabric + "/bridge", false, false},
		{"fabricui", goFabric + "/secure/setup", false, false},
		{"fabricui", goFabric + "/fabrictest", false, false},
		{"fabricui", goFabric + "/fabrictest", true, true},
		{"fabricui", goFabric + "/mdns", true, false},
		{"fabricui/gofabric", goFabric + "/controller/ble/bletest", true, true},
		{"fabricui/gofabric", goFabric + "/controller/ble/bletest", false, false},
		{"fabricui", "github.com/go-chi/chi/v5", false, false},
		{"fabricui", module + "/fabricui", false, true},
	} {
		if got := check(c.dir, c.path, c.isTest) == ""; got != c.ok {
			t.Errorf("check(%q, %q, test=%v) allowed=%v, want %v", c.dir, c.path, c.isTest, got, c.ok)
		}
	}
}

// TestLicenseHeaderOnEveryGoFile holds the Apache-2.0 SPDX header on every
// Go file of the module; the copyright line may go on to name the works a
// file has portions of.
func TestLicenseHeaderOnEveryGoFile(t *testing.T) {
	const header = "// SPDX-License-Identifier: Apache-2.0\n// Copyright (C) 2026 The go-fabric-ui Authors."
	err := filepath.WalkDir("../..", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && (d.Name() == ".git" || d.Name() == "node_modules") {
			return filepath.SkipDir
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") {
			return nil
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if !strings.HasPrefix(string(b), header) {
			t.Errorf("%s does not open with the Apache-2.0 SPDX header", path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
