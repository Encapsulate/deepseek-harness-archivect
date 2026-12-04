# ops — machine-local glue for this workstation

Not part of the published DSH packages. These are the operator scripts that keep this box's model catalog
honest: what the picker offers, and which model a new chat opens on.

## `dsh-sync-vram-model`

Installed at `~/.local/bin/dsh-sync-vram-model` and run as `deepseek-harness.service`'s `ExecStartPre`: it
rewrites the `agent-default-model` entry of `~/.dsh-v020rc2/profiles/web/cordis.patch.yml` so a new chat
opens on whatever is actually resident on the GPU instead of on a stale pinned default.

The change in this branch: a Maya engine holding the card counts as resident. Before it, only a
`llama-server` process did, so a `maya-qwen4.service` worker (Qwen4-35B-A3B) left the default pointing at
DeepSeek. `current_maya_qwen4()` reads the V100 compute-process table and matches `/proc/<pid>/cmdline` for
`build-qwen4` + `--serve` above a 4 GiB floor, then pins `maya-qwen4-local/qwen4-35b-a3b-heretic`.

Install after editing:

    install -m 755 ops/dsh-sync-vram-model ~/.local/bin/dsh-sync-vram-model
    ~/.local/bin/dsh-sync-vram-model          # prints the provider/model it pinned

## `local-ai-portal/qwen4-residency.patch`

`~/local-ai-portal` is not a git repository, so its fix travels as a patch against
`portal_server.py`. Apply from that directory:

    patch -p1 < .../ops/local-ai-portal/qwen4-residency.patch
    python3 -m py_compile portal_server.py && systemctl --user restart local-ai-portal.service

Three hunks, all in the GPU-residency panel (`/api/model-residency`):

1. `GPU_ROUTES` gains `maya-qwen4-local` → `maya-qwen4.service`, port 8211.
2. The engine matcher learns the variant binary: `binary == "maya"`, `/build-qwen4/`, `maya-qwen4`. Before
   it, the panel skipped the process entirely and the header read *"No tracked model worker currently
   resident on GPU"* while the card was 31 GiB full.
3. The Maya name was hardcoded to `deepseek-v4.1-flash-1017-iq1_m` for **every** Maya pack; it now keeps
   that name only for the DeepSeek pack and otherwise names the row after the pack's own folder, with a
   display mapping for `Qwen4-35B-A3B-Heretic-Q8_0`.
