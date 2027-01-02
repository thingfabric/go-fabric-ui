// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The scan chunk for the pages that read QR codes. Its file name changes
// with its content, so a page opened before the server was updated asks for
// a file that is gone; that is no failure of the camera or the photograph.

/** The scan's code could not be loaded. */
export class ScanOutdatedError extends Error {
  constructor(options?: ErrorOptions) {
    super("the scan chunk could not be loaded", options);
    this.name = "ScanOutdatedError";
  }
}

export async function loadScan(): Promise<typeof import("../../scan")> {
  try {
    return await import("../../scan");
  } catch (cause) {
    throw new ScanOutdatedError({ cause });
  }
}
