// Transport-level timeouts for the harness's global fetch.
//
// undici's Client defaults headersTimeout and bodyTimeout to 300_000 ms. Every
// local provider is fronted by a gateway that holds the request until the
// engine is serving (ctx-reload-gateway / *-on-demand-gateway, 600-1200 s), so
// a cold load that takes more than five minutes was aborted by Node's fetch
// with UND_ERR_HEADERS_TIMEOUT even though the provider's timeoutMs and
// streamIdleTimeoutMs are an hour. Long prefills after the headers arrive hit
// the same 300 s cap as UND_ERR_BODY_TIMEOUT.
//
// Loaded with `node --import <this file>` before the harness starts (see
// deepseek-harness.service.d/60-undici-long-timeouts.conf). The app's own
// timeoutMs / streamIdleTimeoutMs remain the authoritative limits; this only
// removes the transport default that sat below them.
//
// The import resolves through packages/util/http-proxy/node_modules, the same
// undici instance the harness already uses. setGlobalDispatcher publishes the
// dispatcher on globalThis (Symbol.for('undici.globalDispatcher.1')), which
// Node's built-in fetch reads, so no app code needs to change.
import { Agent, setGlobalDispatcher } from "undici";

const HOUR = 3_600_000;

setGlobalDispatcher(
  new Agent({
    headersTimeout: HOUR,
    bodyTimeout: HOUR,
  }),
);
