---
description: "为因单次请求输出 token 上限而停止的 assistant 回复提供有界自动续写。"
kind: "package-reference"
---

# @deepseek-ai/dsh-max-token-continuation

[English](README.md) | 中文

## 概述

当提供方以 `max-tokens` 结束请求时，本插件会自动续写 assistant 回复。续写保留在同一轮次中，已经提交的部分回复不会丢失，后续正常完成会让轮次以 `completed` 结束。组合需要显式启用并可设置有限续写次数；若所有允许的尝试仍达到上限，最终轮次保留 `max-tokens`，客户端可继续提供手动续写。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

组合可直接挂载此插件：

```yaml
- name: '@deepseek-ai/dsh-max-token-continuation'
  config:
    maxContinuations: 8
```

`maxContinuations` 必须是至少为一的整数。`instruction` 可替换默认续写指令，但必须包含非空白文本。正常完成、提供方故障、取消以及由工具驱动的多步骤轮次不受影响。

-----

<a id="understand-the-implementation"></a>
## 理解实现

插件观察每个进程内的 `agent/assistant-stream` 尝试。当最近提交的尝试以 `max-tokens` 完成时，其 `agent/turn-stopping` 监听器会把一条带来源的通知 steer 到 `next-step`。逐 Agent、逐轮次的计数器限制该行为。循环以最后一个终止步骤的结果记录轮次结果，因此正常续写会产生 `completed`；达到上限后再次出现 `max-tokens` 则保留该原因。

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 配置、流观察、有界计数器与同轮次 steering |
| — | 不发布运行时不变式伴生入口；计数器是进程内策略状态，而持久 assistant 消息与最终 `turn/end` 仍是权威记录。 |

-----

<a id="further-exploration"></a>
## 进一步探索

- [Agent loop 参考](../../core/agent-loop/README.zh.md)——步骤、轮次、steering 与最终结果语义。
- [自动续写 Agent Note](../../../.agents/notes/implemented/feature/2026-10-05-max-token-auto-continuation.zh.md)——为何续写保持在同一轮次且设置上限。
- [guard 组映射](../README.zh.md)——同组的循环卫生策略。

-----

<a id="model-experience"></a>
## 模型体验

### 条件续写通知

#### 模型看到什么

只有在 `max-tokens` 结束后，下一个请求才会追加：`Continue exactly where the preceding response was cut off. Do not repeat earlier content. Complete the response.` 通知来源会记录当前自动续写次数与上限。

#### Token 影响

每次续写都会添加简短指令，并重新发送同一轮次中累积的历史。配置的上限约束额外模型请求数，但保留的部分回复仍可能让后续输入变大。

#### KV Cache 影响

仅追加；部分 assistant 回复与续写通知位于可复用前缀之后。提供方缓存是否可用以及何时淘汰不属于本包约定。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **有限回退**——若 `maxContinuations` 次附加请求也都达到输出上限，轮次会以 `max-tokens` 结束并需要用户显式操作。
- **续写质量取决于模型**——指令要求模型不要重复较早文本，但插件不会重写、去重或合并正文。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
