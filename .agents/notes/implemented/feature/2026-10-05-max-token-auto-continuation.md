# Agent Note: Bounded automatic continuation after output-token limits

Status: implemented

## Problem

A provider can end an otherwise valid assistant reply with `max-tokens`. The loop safely commits the partial text, but closing the turn at that point makes the human notice the failure and submit a manual “continue” prompt. Raising the request ceiling only makes the interruption less frequent; it does not remove this recovery chore.

## Decision

Opt-in compositions enable `@deepseek-ai/dsh-max-token-continuation`. The plugin observes the committed assistant attempt and, when its finish reason is `max-tokens`, steers a source-attributed continuation instruction into the same turn from `agent/turn-stopping`. Its schema defaults to eight automatic continuations and then defers to the existing terminal `max-tokens` behavior.

The agent loop records the final terminal step as the turn outcome. A continuation that later finishes normally therefore closes the turn as `completed`; a continuation that exhausts the configured cap while still hitting the ceiling closes it as `max-tokens`. Partial assistant messages remain separate durable messages, preserving exact provider output and audit history.

## Alternatives considered

**Only increase `maxTokens`.** This reduces frequency but cannot guarantee completion, and it makes every route trade memory and latency for an issue that still recurs on sufficiently long output.

**Require the human to submit “continue.”** This preserves explicit control but turns a recoverable request boundary into a recurring user task and breaks unattended runs.

**Continue without a cap.** This most closely resembles an unlimited reply but allows a pathological model to keep one turn alive indefinitely. A configurable finite cap keeps the default autonomous while preserving a terminal fallback.

**Merge continuation prose into the previous assistant message.** Rewriting durable provider output would obscure request boundaries and complicate replay. Separate messages preserve the session log and give the next request the exact committed history.

## Consequences

Enabled compositions recover most output-limit finishes without user action, and successful recovery no longer renders a misleading terminal limit warning. Each continuation resends the accumulated context and can add substantial latency and token use, which is why the base bundle does not enable the policy globally. After the cap, the prior manual recovery path remains available. Loader-composition and agent-loop tests pin the same-turn behavior, cap, source attribution, and final reason.
