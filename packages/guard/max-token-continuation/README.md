---
description: "Bounded automatic continuation for assistant replies stopped by a per-request output-token ceiling."
kind: "package-reference"
---

# @deepseek-ai/dsh-max-token-continuation

English | [中文](README.zh.md)

## Summary

This plugin automatically continues an assistant reply when the provider ends a request with `max-tokens`. It keeps the continuation in the same turn, preserves the already committed partial reply, and lets a later clean completion end the turn as `completed`. Compositions opt in and can set a finite continuation cap; if every allowed attempt still reaches the ceiling, the final turn remains `max-tokens` and the client can offer manual continuation.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

A composition can mount the plugin directly:

```yaml
- name: '@deepseek-ai/dsh-max-token-continuation'
  config:
    maxContinuations: 8
```

`maxContinuations` must be an integer of at least one. `instruction` may replace the default continuation instruction, but it must contain non-whitespace text. Normal completions, provider failures, cancellations, and tool-driven multi-step turns are unchanged.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

The plugin observes each process-local `agent/assistant-stream` attempt. When the latest committed attempt finishes with `max-tokens`, its `agent/turn-stopping` listener steers one source-attributed notice into `next-step`. A per-Agent, per-turn counter bounds this behavior. The loop records the outcome of the final terminal step, so a clean continuation produces `completed`; exhausting the cap on another `max-tokens` finish preserves that reason.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Configuration, stream observation, bounded counter, and same-turn steering |
| — | No runtime invariant companion is published; the counter is process-local policy state, while durable assistant messages and the final `turn/end` remain authoritative. |

-----

<a id="further-exploration"></a>
## Further Exploration

- [Agent loop reference](../../core/agent-loop/README.md) — step, turn, steering, and final-outcome semantics.
- [Automatic continuation Agent Note](../../../.agents/notes/implemented/feature/2026-10-05-max-token-auto-continuation.md) — why continuation is same-turn and bounded.
- [guard group map](../README.md) — the sibling loop-hygiene policies.

-----

<a id="model-experience"></a>
## Model Experience

### Conditional continuation notice

#### What the model sees

Only after a `max-tokens` finish, the next request appends: `Continue exactly where the preceding response was cut off. Do not repeat earlier content. Complete the response.` The notice source records the current automatic-continuation count and cap.

#### Token effect

Each continuation adds the short instruction and resends the accumulated same-turn history. The configured cap bounds the number of extra model requests, but the retained partial replies can still make later inputs large.

#### KV Cache effect

Append-only; the partial assistant reply and continuation notice follow the reusable prefix. Provider cache availability and eviction remain outside this package's contract.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Finite fallback** — after `maxContinuations` additional requests also reach the output ceiling, the turn ends `max-tokens` and requires explicit user action.
- **Continuation quality is model-dependent** — the instruction asks the model not to repeat earlier text, but the plugin does not rewrite, deduplicate, or merge prose.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
