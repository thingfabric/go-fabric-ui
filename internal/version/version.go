// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Package version holds the release version of the module. The Go module
// and the npm package @thingfabric/fabric-ui share it; make version-check ties
// it to ui/package.json and the changelog.
package version

// Version is the release version. Bumping it, ui/package.json's version
// and the changelog section happen in one commit.
const Version = "0.33.0"
