// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// What a page says when a request failed.
import { ApiError, isNoAnswer } from "../api/client";
import type { Translate } from "../i18n";
import { formatDate } from "../kit/dates";
import { errorText } from "../store.svelte";

/** iso as a time where it is today, else with its date. */
export function timeText(t: Translate, at: string | number): string {
  const d = new Date(at);
  return formatDate(t, d, d.toDateString() === new Date().toDateString() ? "time" : "datetime");
}

/** Whether err says that the device sleeps and nothing was sent to it (node_asleep, 0.31.0). */
export function isAsleep(err: unknown): err is ApiError {
  return err instanceof ApiError && err.problem?.code === "node_asleep";
}

/** A failed request in the page's words where it has some, else in the server's. */
export function problemText(t: Translate, err: unknown): string {
  if (isNoAnswer(err)) return t(err.write ? "request.no_answer_write" : "request.no_answer_read");
  if (isAsleep(err)) {
    const next = err.problem?.next_check_in;
    return next ? t("controller.asleep.refused_until", { time: timeText(t, next) }) : t("controller.asleep.refused");
  }
  return errorText(err);
}
