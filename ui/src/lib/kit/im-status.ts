// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The Interaction Model status codes a node answers a request with,
// by the name go-fabric gives them (contract/status.go:17-54 at v0.51.0,
// Matter Core §8.10.1), each with its i18n key under inventory.status. A
// status outside the map shows as hex.
export const IM_STATUS: Readonly<Record<number, string>> = {
  0x01: "failure",
  0x7e: "unsupported_access",
  0x7f: "unsupported_endpoint",
  0x80: "invalid_action",
  0x81: "unsupported_command",
  0x85: "invalid_command",
  0x86: "unsupported_attribute",
  0x87: "constraint_error",
  0x88: "unsupported_write",
  0x89: "resource_exhausted",
  0x8b: "not_found",
  0x8d: "invalid_data_type",
  0x8f: "unsupported_read",
  0x92: "data_version_mismatch",
  0x94: "timeout",
  0x9c: "busy",
  0x9d: "access_restricted",
  0xc3: "unsupported_cluster",
  0xc6: "needs_timed_interaction",
  0xca: "failsafe_required",
  0xcb: "invalid_in_state",
  0xcc: "no_command_response",
  0xcf: "dynamic_constraint_error",
  0xd0: "already_exists",
};

/** statusHex is a status as two hex digits, "0x86". */
export const statusHex = (s: number) => "0x" + s.toString(16).toUpperCase().padStart(2, "0");

/** imStatusName is the status's protocol name ("UNSUPPORTED_ATTRIBUTE"); undefined outside the map. */
export const imStatusName = (s: number) => IM_STATUS[s]?.toUpperCase();

/** imStatusText is the status for a sentence: "UNSUPPORTED_ATTRIBUTE (0x86)", its digits alone outside the map. */
export const imStatusText = (s: number) => (IM_STATUS[s] ? `${imStatusName(s)} (${statusHex(s)})` : statusHex(s));
