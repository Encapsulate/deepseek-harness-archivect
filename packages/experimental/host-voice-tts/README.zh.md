---
description: "将回环语音合成代理到 Web 页面来源。"
kind: "package-reference"
---

# @deepseek-ai/dsh-experimental-host-voice-tts

[English](README.md) | 中文

## 摘要

Web 客户端通常由局域网代理以 HTTPS 提供，而本地合成边车监听明文 HTTP 回环地址。直接请求会构成混合内容，因此本包占用一个 Web 服务器前缀并转发到 `127.0.0.1:<port>`。

## 使用本包

在 Web 服务器存在之后挂载它。以 `{"text": "..."}` 调用 `POST /api/voice-tts/speak` 返回 `audio/wav`；`GET /api/voice-tts/health` 报告边车就绪状态。边车停止时返回 503，客户端据此保持静音。

## 已知限制与后续工作

- 边车契约固定：输入一个 JSON 字段，输出 WAV 字节。
- 请求上限为 4000 个字符，并受一个可配置的截止时间约束。
