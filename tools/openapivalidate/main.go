// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Command openapivalidate loads an OpenAPI 3 document and validates it, so
// a contract that a consumer's validator would refuse (issue 131: an
// unquoted comma in a flow mapping that makes an extra sibling key) fails
// make contract-check here first.
package main

import (
	"context"
	"fmt"
	"os"

	"github.com/getkin/kin-openapi/openapi3"
)

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: openapivalidate <openapi.yaml>")
		os.Exit(2)
	}
	doc, err := openapi3.NewLoader().LoadFromFile(os.Args[1])
	if err != nil {
		fmt.Fprintf(os.Stderr, "openapivalidate: %s: %v\n", os.Args[1], err)
		os.Exit(1)
	}
	if err := doc.Validate(context.Background()); err != nil {
		fmt.Fprintf(os.Stderr, "openapivalidate: %s: %v\n", os.Args[1], err)
		os.Exit(1)
	}
	fmt.Printf("openapivalidate: %s is a valid OpenAPI %s document\n", os.Args[1], doc.OpenAPI)
}
