/**
 * Browser half: the restart control renders inside the model menu's
 * runtime-settings pane (`RestartRow` in ui-model-selection), because
 * `conversation.input.activity` is a single-occupant slot and the microphone
 * owns it. ui-model-selection is a release package, so it cannot depend on this
 * experimental one; it calls the same-origin route directly and probes it on
 * mount. This module therefore claims no slot.
 * @module @deepseek-ai/dsh-experimental-harness-restart/client
 */

import type { Context } from '@deepseek-ai/cordis'

/** No client service is consumed while the control lives in another package. */
export const inject: readonly string[] = []

/**
 * Keep the client contribution inert; the slot registration moved out.
 * @param _ctx - Client runtime (unused until a slot is reclaimed here).
 */
export function apply(_ctx: Context): void {}
