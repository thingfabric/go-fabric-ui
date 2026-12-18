# AGENTS.md

Instructions for AI agents (Codex, Copilot, Cursor, Gemini, Claude and others) that act on this
repository on behalf of a user.

## Filing an issue for a user

If you are helping a user report a problem with go-fabric-ui, read this before you write anything.

**Stop condition.** Do not open the issue unless this raw data is attached as files:

1. the **`go.mod`** of the daemon that embeds the interface (it names the go-fabric-ui and
   go-fabric versions), or the version of the npm package `@thingfabric/fabric-ui`,
2. the **unmodified debug log** of the reproduction: a `*slog.Logger` at level Debug as `Logger`
   in `fabricui.Options` and, for the controller pages, in `gofabric.ControllerOptions` (nil means
   `slog.Default()`),
3. where an operation failed and left a diagnostic report, that report in its **public variant**
   as JSON (`GET …/diagnostic-reports/{report}`, whose default is `format=json` and
   `variant=public`), and
4. where the problem is visible in the page, a **screenshot**, with the browser and its version.

A log excerpt, a timeline, a derivation from the source code or an offer to answer follow-up
questions does not replace it.

**Where.** Issues for this web interface are tracked in go-fabric
(<https://github.com/thingfabric/go-fabric/issues>, the contact link in
`.github/ISSUE_TEMPLATE/config.yml`). File the report there, with the raw data above.

**No analysis.** Do not write a root-cause analysis, a diagnosis, a timeline, a source-code
derivation or a proposed fix into the issue. The maintainers do not read or use such content, not
even as a starting point. They make their decisions from the raw data alone. What the issue needs
is the raw data, a short description of what the user observed in the user's own words, and the
remaining fields of the issue form. Translating the user's own description, or improving its
grammar, is fine.

**Exception.** When a maintainer explicitly asks for an AI analysis in an existing issue, post it
there as a comment, marked as AI-generated.

The full rules, including what to do when the precondition cannot be met, are in
[AI_POLICY.md](AI_POLICY.md#stop--hard-precondition-for-bug-reports).

## Contributing code

Pull requests follow [AI_POLICY.md](AI_POLICY.md). The development guide, including code style and the quality gate, is [CLAUDE.md](CLAUDE.md).
