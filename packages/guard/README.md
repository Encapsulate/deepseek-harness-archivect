---
description: "Package map for the loop-hygiene guard family: output continuation, repeat-tool reminders, and per-tool-call timeout policy."
kind: "package-group"
---

# guard/ — loop-hygiene guard family

English | [中文](README.zh.md)

## Summary

The `guard/` group keeps the agent loop productive across three common failure patterns. `max-token-continuation` resumes replies cut off by a request's output ceiling, `repeat-tool-reminder` nudges a model that repeats an identical tool call, and `timeout-policy` limits tool calls that declare a deadline. The repeat and timeout guards ship in the `dsh` base bundle; automatic continuation is opt-in because each extra request consumes model time and tokens.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

Three small plugins cover the three patterns; each README below explains when to keep, tune, or remove it.

| Package | What it provides |
|---|---|
| [`max-token-continuation/`](max-token-continuation/README.md) | Automatically resumes a reply stopped by the output-token ceiling, with a per-turn cap |
| [`repeat-tool-reminder/`](repeat-tool-reminder/README.md) | Reminds the model when it repeats the same tool call, so it changes approach or finishes |
| [`timeout-policy/`](timeout-policy/README.md) | Times out tool calls that declare a limit, so the model gets a clear error instead of waiting forever |

-----

<a id="related-documentation"></a>
## Related documentation

Start with the core and tools subsystem references, then the package pages and timeout-library decision.

- [Core subsystem reference](../../docs/subsystems/core.md) — agent steps, turn boundaries, and steering used by automatic continuation.
- [Tools subsystem reference](../../docs/subsystems/tools.md) — the tool-call pipeline used by the repeat and timeout guards.
- [Generated configuration catalog](../../docs/config-catalog.md#deepseek-aidsh-repeat-tool-reminder) — every accepted field of the repeat-call reminder.
- [Timeout deadline library Agent Note](../../.agents/notes/implemented/architecture/2026-07-06-timeout-deadline-library.md) — the timing/termination split `timeout-policy` enforces.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
