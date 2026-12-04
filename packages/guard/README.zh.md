---
description: "循环卫生 guard 家族的包映射：输出续写、重复工具提醒与单次工具调用超时策略。"
kind: "package-group"
---

# guard/：循环卫生 guard 家族

[English](README.md) | 中文

## 概述

`guard/` 组针对三种常见失败模式保持 agent loop（智能体循环）高效。`max-token-continuation` 会续写因单次请求输出上限而截断的回复，`repeat-tool-reminder` 会提醒重复相同工具调用的模型，`timeout-policy` 会限制声明了截止时间的工具调用。重复与超时 guard 随 `dsh` 基础组合包启用；自动续写需要显式选择，因为每次附加请求都会消耗模型时间与 token。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

三个小插件分别覆盖三种模式；下文每个 README 都说明何时保留、调优或移除它。

| 包 | 提供什么 |
|---|---|
| [`max-token-continuation/`](max-token-continuation/README.zh.md) | 在逐轮次上限内自动续写因输出 token 上限而停止的回复 |
| [`repeat-tool-reminder/`](repeat-tool-reminder/README.zh.md) | 在模型重复完全相同的工具调用时提醒它，使其改变方法或结束任务 |
| [`timeout-policy/`](timeout-policy/README.zh.md) | 为声明了限时的工具调用设置超时，让模型得到清晰错误而不是无限等待 |

-----

<a id="related-documentation"></a>
## 相关文档

先从核心与工具子系统参考入手，再查看各包页面及超时库决策。

- [核心子系统参考](../../docs/subsystems/core.zh.md)——自动续写使用的 agent 步骤、轮次边界与 steering。
- [工具子系统参考](../../docs/subsystems/tools.zh.md)——重复与超时 guard 使用的工具调用流水线。
- [生成配置目录](../../docs/config-catalog.zh.md#deepseek-aidsh-repeat-tool-reminder)——重复调用提醒的每个受支持字段。
- [超时截止时间库 Agent Note](../../.agents/notes/implemented/architecture/2026-07-06-timeout-deadline-library.zh.md)——`timeout-policy` 所执行的时序／终止拆分。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
