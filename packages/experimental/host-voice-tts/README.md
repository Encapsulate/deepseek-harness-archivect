---
description: "Proxy loopback speech synthesis onto the Web page origin."
kind: "package-reference"
---

# @deepseek-ai/dsh-experimental-host-voice-tts

English | [中文](README.zh.md)

## Summary

The Web client is commonly served over HTTPS by a LAN proxy while a local
synthesis sidecar listens on plain HTTP loopback. Fetching it directly would be
mixed content, so this package claims one Web-server prefix and forwards to
`127.0.0.1:<port>`.

## Use this package

Mount it after the Web server exists. `POST /api/voice-tts/speak` with
`{"text": "..."}` returns `audio/wav`; `GET /api/voice-tts/health` reports
sidecar readiness. A stopped sidecar yields 503 so the client can stay silent.

## Known Limitations and Deferred Work

- The sidecar contract is fixed: one JSON field in, WAV bytes out.
- Requests are capped at 4000 characters and one configurable deadline.
