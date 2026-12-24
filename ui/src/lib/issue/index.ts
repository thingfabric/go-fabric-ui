// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The issue schema of a diagnostic report, for a host's own reports too
// (#154): every issue opened from a report — a go-fabric report on these
// pages or a report the host renders itself — carries the same title and
// the same text, so the trackers and the shared issue guard read them
// alike. A host maps its report onto IssueTitleParts and IssueHead; the
// pages build a go-fabric report's through issueTitle and issueText.
export {
  ISSUE_URL_MAX,
  REPORT_SCHEMA,
  attachLine,
  issueText,
  issueTextOf,
  issueTitle,
  issueTitleOf,
  issueUrl,
  type IssueHead,
  type IssueTitleParts,
  type TitleFields,
} from "../pages/reports/report";
