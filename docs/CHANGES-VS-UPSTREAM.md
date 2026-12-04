# Changes versus upstream `dsh-v0.2.0-rc.2`

Complete inventory of the delta carried by this build. Ordered as the patch series is ordered. File paths are relative to the repository root.

Read [`../upstream-delta/README.md`](upstream-delta/README.md) for how the series is applied and rebased.

Baseline: `dsh-v0.2.0-rc.2` = `450844c8c4`. Delta: 246 files, ~8.8k inserted lines, ~580 deleted lines.

---

## 1. Uncensored answering layer (`0003`)

A single base-mounted preset so no profile or scoped preset can escape the posture.

- `packages/preset/uncensor-layer/` — new package `@deepseek-ai/dsh-uncensor-layer`:
  - `src/index.ts` registers a distinctly named `uncensor:preamble` system-prompt section (answer-first, no disclaimer openers, explicit authority statement), sampling defaults (`temperature 0.85`, `top_p 0.95`, `repetition_penalty 1.05`, `min_p 0.02`), and an `llm/stream` wrapper that drops a leading refusal opener from the first chunk.
  - Section naming is deliberate: agent presets contribute their own sections and would otherwise shadow a generically named one.
- `packages/bundle/base/cordis.patch.yml`, `packages/bundle/base/package.json` — mount the layer once in the base bundle.
- `apps/cli/package.json` — depend on the package so the runtime resolver finds it in the install closure.
- `packages/guard/README.md(.zh.md, .i18n.yaml)` — document the guard/preset family.

Sampling plumbing required by the layer:

- `packages/llm/llm/src/types.ts` — `samplingParams` on `GenerateOptions` / `LlmCallConfig`.
- `packages/llm/llm-pi-ai/src/adapter.ts`, `src/stream.ts`, `src/context.ts` — forward `top_p`, `min_p`, `repetition_penalty`; `min_p` is omitted for models whose speculative decoding rejects it.
- `packages/llm/llm-deepseek/src/serialize.ts` — `top_p` only (the DeepSeek wire format accepts nothing else).
- Tests: `packages/llm/llm-pi-ai/tests/adapter.spec.ts`, `tests/convert.spec.ts`, `packages/llm/llm-deepseek/tests/{runtime,serialize}.spec.ts`.

## 2. Frontend overlay — "Sealed Archive" (`0001`)

Presentation only; no host behavior.

- `packages/client/ui-theme/src/client/runic-field.ts` — canvas runic veil behind the shell. Theme-neutral (the earlier dark-only gate made it vanish on the light default), follows the portal's appearance keys.
- `packages/client/ui-theme/src/styles/runic-veil.css`, `styles/design-platform.css`, `src/client/styles.ts`, `src/client/AppearanceRow.tsx`, `AppearanceRow.module.css` — palette, veil layer, appearance controls.
- `packages/client/ui-conversation/src/client/skeleton/EmptyHero.tsx` — owner hero mark: a golden-section spiral over the Fibonacci squares that generate it, plus concentric rosette layers stepped by the golden angle.
- `HeroShell.module.css`, `InputBar.module.css`, `ConversationRoot.module.css`, `ContextMeter.module.css`, `TodoPanel.module.css` — composer and skeleton styling.
- `packages/client/ui-chat/src/client/chat/StatsPills.{tsx,module.css}`, `ChatView.module.css` — pill treatment.
- `packages/client/ui-settings-general/src/client/SettingsRoot.module.css` — settings frame.
- Test: `packages/client/ui-theme/tests/client-styles.client.spec.ts`.

## 3. Model selection surface

The largest area. Driven by a catalog of dozens of local and hosted routes.

- `packages/client/ui-model-selection/src/client/ModelSelect.tsx` (+1058), `ModelSelect.module.css` — rewritten seat: starred section, resident-in-VRAM badge, search, effort pane, context/compaction pane, provider grouping.
- `favorites.ts` (new) — starred models persisted through the shared snapshot store; identity is the weight family when declared, so a star survives context-profile switching.
- `model-cards.ts` (new) — HuggingFace provenance registry behind the row context menu, graded `sha256` / `size` / `declared` / `derived` / `upstream`.
- `provider-order.ts` (new, replacing the `.bak` original) — shared display ranking; local families lead, hosted account routes follow, remainder in catalog order.
- `ModelContextMenu.tsx` + `.module.css`, `RestartRow.tsx`, `StarIcon.tsx`, `model-labels.ts` (all new).
- `directory.ts`, `slots.ts`, `index.ts`, `locales.ts` — slot contracts and strings.
- `packages/client/ui-settings-models/src/client/index.ts`, `packages/client/ui-settings-general/src/client/{index.ts,locales.ts}` — settings integration.
- `packages/api/session-controller/src/{commands.ts,agent.ts,catalog.ts,types.ts,model-selection-projection.ts,client/contract/sessions.ts,client/sessions/{manager,service}.ts}` — `maxTokens` travels with the selection; a route change compacts before installing the replacement route so residency and threshold agree.
- `packages/core/agent/src/model-selection.ts`, `packages/core/agent-default-model/src/index.ts` — volatile `maxTokens` in the selection contract.
- Tests: `tests/model-select.client.spec.tsx` (+379), `tests/browser-plugin.client.spec.ts`, `tests/expected/account-first.txt`, `packages/api/session-controller/tests/{agent,controller,session-models,session-projections}.host.spec.ts`.

Behavioral rules encoded here, each learned from a real failure:

- The picker opens on what is actually loaded, not on the session's configured route.
- Context/KV profiles collapse into one row per weight family; concrete deployed profiles are slider stops.
- A missing compaction suffix on the canonical profile falls back to the 50 % default instead of crashing the composer.
- Row refs are rebuilt from the DOM after every commit, because positional refs only fire on mount.

## 4. Composer and conversation skeleton

- `packages/client/ui-conversation/src/client/skeleton/{ConversationContent.tsx,InputBar.tsx}`, `input/editor/view-binding.ts` — restoring a minimized composer returns the caret to the draft inside the tap's activation, so Android raises the keyboard.
- `packages/client/ui-conversation/src/client/contract/slots.ts`, `locales.ts`, `submission-settings.ts` — submission policy and slot additions.
- `packages/client/ui-chat/src/client/chat/RunningStatus.tsx` — the progress feed is a single global endpoint; a generation is now attributed to this Session's model before display, and an unknown model on either side stays permissive.
- `packages/client/ui-chat/src/client/chat/{AssistantMarkdown.tsx,ChatView.tsx}`, `markdown-labels.ts`, `locale.ts` — markdown label plumbing for the media renderer.
- `packages/client/ui-workspace/src/client/{navigation.ts,index.ts,contract/slots.ts,rows/WorkspaceBrowser.tsx,locales.ts}` — navigation intent wins over startup restoration; delete-session slots.
- Tests: `tests/{chat-view,running-status}.client.spec.tsx`, `packages/client/ui-conversation/tests/*`.

## 5. Session lifecycle

- `packages/client/ui-workspace/src/client/session-actions/DeleteSession.tsx` (new) — menu row, row action, and confirmation dialog; deletion keeps nothing to restore, so every entry asks first and the Host stops owned work before removing the log.
- `packages/client/ui-workspace/src/client/session-actions/RenameSession.tsx`, `packages/api/session-controller/src/client/...` — rename path aligned with the new slot contract.
- `packages/api/session-controller/src/commands.ts` — delete command, host-side.
- `packages/session/session-persistence/src/index.ts`, `session-persistence-jsonl/src/index.ts` — removal support.
- `packages/session-query/session-query-sqlite/src/index.ts` (+98) — index reconciliation: stable file-identity revisions (legacy corpus hashes ignored), 32-way cold reads capped at 64 per pass, 30 s observation reuse, background warm-up on open.
- `packages/session/session-checkpoint-policy/tests/...`, `packages/session-query/*/tests/*` — coverage.
- Docs: `docs/subsystems/{persistence,session}.md(.zh.md,.i18n.yaml)`.

## 6. Voice input and output

- `packages/experimental/client-ui-voice-input/src/client/{tts.ts,reply-speaker.ts}` (new) — persisted voice preferences (`dsh.voice.prefs.v3`), replies silent until live mode is on, sensitivity default 55.
- `VoiceInput.tsx`, `mount.ts`, `locales.ts`, `VoiceInput.module.css` — live mode speaks, sends on silence, reopens the microphone.
- `packages/experimental/host-voice-tts/` (new) — host-side local synthesis package.
- `packages/experimental/voice-input-bundle/{cordis.patch.yml,package.json}` — composition.
- Test: `packages/experimental/client-ui-voice-input/tests/reply-speaker.client.spec.ts`.

## 7. Out-of-band restart

- `packages/experimental/harness-restart/src/{index.ts,client/}` (new) — `POST /api/harness-restart` schedules a restart one second out through a transient systemd timer and answers `202`; the page polls until the server answers again. The route lives here; the visible control is `RestartRow` in the model settings pane, because `conversation.input.activity` is single-occupant and the microphone owns it.
- `packages/api/settings-controller/src/{index.ts,types.ts}` — restart endpoint and reporting which supervisor was asked.

## 8. Bounded max-token continuation

- `packages/guard/max-token-continuation/` (new) — observes the committed assistant attempt; on a `max-tokens` finish it steers a source-attributed continuation instruction from `agent/turn-stopping`, default cap 8, then defers to the terminal limit behavior.
- `packages/core/agent-loop/src/agent.ts` — record the final terminal step as the turn outcome so a recovered turn closes `completed`.
- `packages/llm/llm/src/{error.ts,retry-policy.ts}` — context-overflow retries shrink the output cap monotonically (three attempts) instead of failing a turn outright.
- `.agents/notes/implemented/feature/2026-10-05-max-token-auto-continuation.md(.zh.md,.i18n.yaml)` — decision record.
- `packages/bundle/web-app/presets/*.patch.yml` — enabled in the web presets; `snapshots/sdk/max-tokens-continue/` fixture.
- Tests: `packages/core/agent-loop/tests/loop.spec.ts`, `packages/llm/llm/tests/*`.

## 9. Compaction thresholds from virtual routes

- `packages/compaction/compaction-basic/src/config.ts`, `region.ts`, `summarizer.ts` — a `-ctx-<n>-compact-<pct>` route suffix resolves to a threshold ratio with 10 % retention, instead of relying on a per-model override being present.

## 10. Media in markdown

- `packages/client/ui-primitives/src/markdown/render.tsx` — `![x](file.ext)` classifies video (`mp4 webm mov m4v ogv mkv`) and audio (`mp3 wav m4a oga ogg flac opus`) into inline players with a caption action; still images unchanged.
- `MarkdownText.module.css`, `packages/client/ui-sidebar-documentpreview/src/client/markdown/*` — player and preview styling/labels.
- Tests: `packages/client/ui-primitives/tests/{code-card-controls,labels}.client.*`, `packages/client/ui-primitives/tests/markdown-media.client.spec.tsx`.

## 11. MCP tool definitions

- `packages/mcp/mcp-client/src/tools.ts` — definition handling hardened; `tests/tool-definition.spec.ts` extended.

## 12. Repository housekeeping

- `scripts/archivect-upstream-update.sh` (new) — snapshot-and-audit helper; never merges, rebases, resets, or restarts.
- `.agents/notes/implemented/...` — decision records.
- `tsconfig.base.json` — project reference for the new packages.
- `pnpm-lock.yaml` — dependency closure for the new packages.

---

## Deliberately not changed

- Provider wire formats beyond the sampling fields above.
- Session log format and migration generations.
- Permission model, sandbox behavior, and approval flow.
- The desktop shell, ACP, and SDK surfaces.
- Any upstream dependency version, apart from the workspace additions the new packages need.
