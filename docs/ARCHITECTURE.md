# Architecture of the Archivect delta

Upstream's [architecture.md](architecture.md) is the map of DSH itself and remains authoritative. This page only describes where the custom layers attach and why they attach there.

## Principle

Add layers, do not edit the spine. Every custom capability is a Cordis plugin mounted from a bundle or a client slot contribution. Where a spine change was unavoidable — sampling parameters on the call contract, `maxTokens` in the selection — it was made additive and typed, so upstream consumers keep compiling.

## Attachment points

### Server side

| Layer | Mounted by | Contract touched |
|---|---|---|
| `@deepseek-ai/dsh-uncensor-layer` | `packages/bundle/base/cordis.patch.yml` | `systemPrompt` sections, `llm/stream` |
| `@deepseek-ai/dsh-max-token-continuation` | web presets, opt-in | `agent/turn-stopping` |
| `@deepseek-ai/dsh-experimental-harness-restart` | settings controller route | `POST /api/harness-restart` |
| `@deepseek-ai/dsh-experimental-host-voice-tts` | voice bundle | local synthesis host service |

The uncensor layer is mounted in the **base** bundle, not a preset, so scoped presets cannot shadow it. Its preamble section carries a unique id (`uncensor:preamble`) because preset sections are ordered by name and a generic one loses.

### Client side

| Surface | Contribution |
|---|---|
| `ui-theme` | runic veil canvas, palette, appearance row |
| `ui-conversation` | hero mark, composer, skeleton CSS |
| `ui-model-selection` | seat, favorites, provenance menu, restart row |
| `ui-workspace` | delete/rename session actions |
| `ui-primitives` | media players in markdown |

Client contributions go through declared slots (`conversation.input.activity`, `sidebar.workspaces.session.menu.item`, …). Slot occupancy is single-writer; that constraint is why the restart control sits in the model settings pane rather than the activity bar the microphone owns.

## Data flow of the two riskiest paths

**Model selection.** `ModelSelect` resolves a catalog row → the session controller validates the route and, when the provider or model changes, compacts *before* installing the replacement so the threshold and the new context window agree → the selection (now carrying an optional `maxTokens`) is projected into the agent. Resident-VRAM state is read, never assumed.

**Session deletion.** Menu or row action → confirmation overlay → host command stops owned work → persistence removes the log → the SQLite query index reconciles on its next pass. Reconciliation compares file identity only; legacy corpus hashes are ignored so a migration does not rewrite the index.

## Failure containment

- Uncensor and continuation layers degrade to upstream behavior when their config is absent.
- The restart route answers before the process dies; the browser reconnects rather than waiting on a dead socket.
- Media classification only ever produces a player for a known extension; anything else stays an image or a link.
- Compaction falls back to the configured default when a virtual route suffix does not parse.

## Testing posture

The delta extends 40 spec files rather than adding parallel suites, so upstream expectations and custom behavior stay in one place. Coverage gates are per-file at 100 % on `packages/*/*/src`; new files meet it.
