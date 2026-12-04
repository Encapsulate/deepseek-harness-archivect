# DeepSeek Harness — Archivect Build

A private, single-operator distribution of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) pinned to upstream tag `dsh-v0.2.0-rc.2`, carrying a deliberate set of owner-side changes: a themed frontend overlay, a model-selection surface built for a large local catalog, voice output, session lifecycle controls, and a global uncensored-answering layer.

Upstream is a general-purpose agent harness. This build is the one actually deployed on a workstation that runs dozens of local models across Ollama, llama.cpp-class engines, and hosted providers, behind an authenticated LAN portal. Everything here exists to make that specific job pleasant and predictable — not to fork the product's direction.

<p align="center">
  <img src="docs/media/model-seat.svg" alt="Composer model seat: starred section, resident-in-VRAM badge, effort and context panes" width="820">
</p>

---

## Contents

- [What this build is](#what-this-build-is)
- [What it does](#what-it-does)
- [Changes versus upstream](#changes-versus-upstream)
- [Architecture](#architecture)
- [Build and run](#build-and-run)
- [Operating model](#operating-model)
- [Upgrade policy](#upgrade-policy)
- [Repository layout](#repository-layout)
- [Status and caveats](#status-and-caveats)
- [License and credits](#license-and-credits)

---

## What this build is

| | |
|---|---|
| Base | upstream `dsh-v0.2.0-rc.2` (`450844c8c4`) |
| Custom commits | 3 (+ 1 working-tree overlay patch) |
| Delta size | 246 files, ~8.8k inserted lines |
| Runtime | Node ≥ 22.19, pnpm 11 |
| Deployment | local Web profile, loopback-bound, fronted by an authenticated portal |
| Visibility | private — no hosted service, no CI, no published artifacts |

It is a **snapshot fork**: the full source tree at the owner's working state, plus the delta as an ordered patch series under [`docs/upstream-delta/patches`](docs/upstream-delta/patches) so the changes can be reviewed, replayed, or rebased onto a newer tag without archaeology.

## What it does

**Uncensored answering, globally.** An `uncensor-layer` preset package contributes a preamble section, sampling defaults, and a stream wrapper that strips refusal openers. It is mounted once in the base bundle, so every profile and every model route inherits the same posture — including scoped agent presets that would otherwise shadow it.

**A model seat that scales to a real catalog.** The composer's model picker gained starred favorites that float into their own section, a "currently resident in VRAM" badge, full-catalog search, provider ordering that leads with local families, per-family context/compaction stops, and a context menu with model-card provenance. Selection lands on what is actually loaded, not on a stale session route.

**Voice in both directions.** Live voice mode speaks replies, sends on silence, and reopens the microphone; a local TTS host package synthesizes through the workstation's own engine. Replies stay silent until voice mode is switched on.

**Real session lifecycle.** Permanent deletion with confirmation (distinct from archiving), navigation guards that stop startup restoration from stomping an in-flight pick, and a rewritten SQLite session index with a warmed cache so search stays responsive over a large history.

**Recovery without a shell.** A restart control in the model settings pane schedules the Web server back up through a transient systemd timer and polls until it answers.

**Long outputs that finish.** An opt-in `max-token-continuation` guard steers a same-turn continuation when a provider stops at the output ceiling, capped at eight attempts, preserving each partial message in the log.

**Media in the transcript.** `![clip](file.mp4)` and `![take](file.flac)` render inline players with a caption action, sharing the existing image grammar.

**A theme, not a skin.** The Sealed Archive overlay — runic veil field, golden-section hero mark, restrained motion — is theme-neutral so it survives the light default and follows the portal's appearance keys.

Full inventory with file-level detail: [`docs/CHANGES-VS-UPSTREAM.md`](docs/CHANGES-VS-UPSTREAM.md).

## Changes versus upstream

Three commits plus one overlay patch, grouped:

| Area | Nature | Risk |
|---|---|---|
| Uncensor layer + sampling plumbing | new package, adapter/type changes | low — additive, no default route changes |
| Frontend overlay (theme, hero, composer) | client-only | low — presentation |
| Model selection, favorites, provenance | client + small API | medium — touches the selection contract |
| Voice input/output | new packages | low — opt-in at runtime |
| Session delete + query index | host-side | medium — destructive path, covered by tests |
| Restart control | new package + systemd timer | low — out-of-band |
| Max-token continuation | new guard, opt-in | low — composition-scoped |
| Compaction virtual routes | config resolution | medium — alters threshold derivation |
| Markdown media players | client-only | low — rendering only |

Every behavioral change ships with the upstream test suite's expectations updated alongside it; the delta adds or extends 40 spec files. The patch series is the authoritative record — read it before rebasing.

## Architecture

This build keeps upstream's Cordis plugin composition intact and adds layers rather than editing the spine:

```
bundle (web)  ─┬─ base plugins ──────────────────────────────── upstream
               ├─ uncensor-layer (preset, base-mounted) ─────── this build
               ├─ max-token-continuation (guard, opt-in) ────── this build
               ├─ harness-restart (host route) ──────────────── this build
               └─ host-voice-tts (local synthesis) ──────────── this build
client        ─┬─ ui-theme overlay (runic veil, palette) ────── this build
               ├─ ui-model-selection (seat, favorites, cards) ─ this build
               └─ ui-conversation / ui-chat (hero, status) ──── this build
```

Details, data flow, and the reasoning behind each seam: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Build and run

```bash
pnpm install --frozen-lockfile
pnpm run build
DSH_HOME=~/.dsh ./apps/cli/lib/bin.js web --no-open --port 3080
```

Requirements, profile bootstrap, and verification steps: [`docs/BUILD-AND-RUN.md`](docs/BUILD-AND-RUN.md). Services, ports, and the update lane: [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Operating model

Single operator, single machine. The Host runs with `DSH_PERMISSION_MODE=danger-full-access` behind an authenticated portal, because the alternative — approving every `bash` call on a workstation the agent is supposed to drive — defeats the purpose. Sessions, credentials, and provider profiles live outside the repo in `$DSH_HOME` and are never committed.

Two deployment lanes coexist:

- **`/deepseek-harness`** — this build. Pinned, custom frontend, upgraded deliberately.
- **`/DS/app`** — a clean upstream clone that auto-tracks the newest `dsh-v*` tag on its own service, home, and port, with rebuild + health check + rollback.

The second lane exists so upstream drift can be evaluated against real usage without risking the daily driver.

## Upgrade policy

Never fast-forward this tree. Rebase the patch series onto the target tag in a scratch worktree, run `pnpm run build` and the affected specs, then promote. [`UPSTREAM.md`](UPSTREAM.md) records the base and the procedure.

## Repository layout

```
apps/ packages/ native/ vendor/   upstream source (see UPSTREAM.md for the pin)
docs/ARCHITECTURE.md              how the custom layers attach
docs/CHANGES-VS-UPSTREAM.md       full inventory of the delta
docs/BUILD-AND-RUN.md             build, bootstrap, verify
docs/OPERATIONS.md                services, ports, update lanes
docs/upstream-delta/patches/      ordered patch series (authoritative)
patches/                          upstream pnpm dependency patches (unchanged)
docs/upstream/                    upstream READMEs, kept verbatim
```

## Status and caveats

- Preview software. Upstream `0.2` is still iterating on plugin APIs; this build inherits that instability and pins to avoid it.
- The model catalog in the profile is owner-specific (local GGUF routes, hosted Venice/DeepSeek providers). A fresh profile shows fewer models until providers are configured.
- `danger-full-access` means a misbehaving tool call can touch the whole workstation. That is the intended trade.
- The uncensor layer biases toward answer-first phrasing. It does not make a model omniscient; it removes hedging, not uncertainty.
- Windows/macOS packaging is inherited from upstream but untested here; only Linux is exercised.

## License and credits

MIT, per upstream — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). All original DSH architecture, packages, and documentation are the work of the DeepSeek Harness authors. This repository is a downstream customization and claims no ownership over the base.
