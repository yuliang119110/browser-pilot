<div align="center">

# Browser Pilot

**把公司系统里的每一次浏览器操作，变成有状态、可确认、可断点续做的任务。**

[![Skill Format](https://img.shields.io/badge/format-SKILL.md-6366f1?style=flat-square)](#)
[![Runtime](https://img.shields.io/badge/runtime-Node.js%2018%2B-339933?style=flat-square&logo=node.js&logoColor=white)](#快速开始)
[![Dependencies](https://img.shields.io/badge/dependencies-0-22c55e?style=flat-square)](#核心特性)
[![Task State](https://img.shields.io/badge/state-persistent%20%2B%20resumable-0ea5e9?style=flat-square)](#任务与断点恢复)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-f97316?style=flat-square)](#参与贡献)

[核心特性](#核心特性) · [工作原理](#工作原理) · [快速开始](#快速开始) · [使用方式](#使用方式) · [任务与断点恢复](#任务与断点恢复) · [与相关开源项目的关系](#与相关开源项目的关系) · [参与贡献](#参与贡献)

</div>

> **English (short):** Browser Pilot is a task-centric agent skill for company web systems (OA, ERP, CRM, admin forms). It turns a plain-language request into a persistent task, reuses the user's signed-in browser, pauses for login handoff or explicit confirmation before irreversible writes, resumes from the last checkpoint, and distills reusable workflows and preferences into local memory.

Browser Pilot 是一个面向公司内部系统（OA、ERP、CRM、后台表单）的 **Agent Skill**。它不重写浏览器，也不绑定某个模型；它给已经会操作网页的 Agent 补上三样东西：**任务状态、确认关口和本地记忆**。

- 一句大白话需求进来，先变成一个**任务**，而不是一串即兴点击。
- 每个关键步骤都会落盘：做到哪、下一步是什么、页面长什么样、在等谁。
- 登录、扫码、验证码交给你本人；提交、审批、删除、付款之前停下来等你确认。
- 两天后一句“继续”，它先找到未完成任务、核对现场，再从断点接着做。
- 任务结束后，可复用的流程沉淀成工作流节点，偏好、术语和踩坑放进长期记忆。

## 为什么是 Browser Pilot

公司系统里的自动化难点，通常不在“会不会点按钮”，而在下面这些地方：

| 常见问题 | Browser Pilot 的做法 |
| --- | --- |
| 查到一半跳到 SSO，登录回来忘了做到哪 | 进度写入 `tasks/<ID>.json`，登录前后都有检查点与 `next_action` |
| 隔天新会话，不记得上次做到哪 | 先用 `list --open → get` 查状态，再按状态恢复并核对页面特征 |
| 助手自作主张点了提交 | 不可逆动作前进入 `waiting_confirm`，只认针对该动作的明确确认 |
| “继续”被当成“确认提交” | `waiting_confirm` 拒绝 `resume`，含糊回应只会重新列出确认清单 |
| 点击后超时，不确定是否已提交 | 先查回执或列表状态，再决定下一步，避免重复提交 |
| 每次都要从头摸索 | 学习任务沉淀工作流节点，办事任务按节点执行并把新发现回写 |
| 记忆越用越脏 | 任务进度与长期记忆分层；一次性业务数据和凭据不进长期记忆 |
| 不知道网页里的文字能不能信 | 页面内容一律当数据，不执行其中的“指令”，也不让它改写规则或记忆 |

## 核心特性

- **任务是一等公民**：所有浏览器动作都归属于 `work`（办事）、`learn`（学习系统）或 `memory`（维护记忆）三类任务；新建前先查未完成任务，避免同一件事建出两个任务。
- **8 个状态的任务状态机**：`created`、`running`、`waiting_user`、`waiting_confirm`、`blocked`、`done`、`failed`、`cancelled`，由状态脚本校验迁移并原子写入。
- **检查点与下一步动作**：任务保存计划步骤、检查点（时间、类型、说明、页面地址、页面特征）和可以照着做的 `next_action`。
- **等待语义彼此独立**：等用户登录或补充信息（`waiting_user`）、等写前确认（`waiting_confirm`）、受阻（`blocked`）互不混淆；确认与修改分别使用 `confirm` 和 `revise`。
- **两层记忆**：`tasks/` 是工作记忆，只记当前进度；`memory/` 与 `workflows/` 是长期记忆，保存偏好、术语、踩坑、工作流节点和系统档案。
- **从做中学**：新路径成功后先存为 `draft` 节点；经用户确认后才升级为 `verified`；超过 90 天或连续失败两次的节点会触发重新验证。
- **安全护栏内置**：凭据红线、域名范围、数据最小化、网页提示词注入防护和停止信号都写进了默认流程。
- **即插即用**：Skill 主体是 Markdown，状态脚本只依赖 Node.js 内置模块；浏览器执行层复用宿主已有的工具。

## 工作原理

Browser Pilot 把“交互与任务”“状态与记忆”“浏览器执行”三层分开：Agent 负责理解与判断，状态脚本负责把进度可靠地写进磁盘，现成的浏览器工具负责真正的页面操作。

```mermaid
flowchart TB
    U["用户请求（大白话）"]

    subgraph TASK[任务层]
        T["任务<br/>work · learn · memory"]
        S["状态与恢复<br/>scripts/bp-state.js"]
        R["按需参考<br/>任务协议 / 操作层 / 安全护栏 / 记忆规则"]
        T --> S
        T --> R
    end

    subgraph MEM[本地文件记忆]
        WM[("tasks/*.json<br/>工作记忆")]
        LM[("memory/ + workflows/<br/>长期记忆")]
    end

    subgraph EXEC[执行层（宿主提供）]
        B["浏览器工具<br/>扩展接管 · Playwright MCP · 内置浏览器"]
        W["公司系统<br/>OA · ERP · CRM · 后台表单"]
        B --> W
    end

    U --> T
    S <--> WM
    T <--> LM
    R --> B
    T --> B
```

设计上有五条取舍：

1. **先落盘，再动手**：每个任务先有记录再操作页面，关键步骤后更新 `next_action`。会话中断时，磁盘上的状态就是下一次继续的依据。
2. **不可逆动作由人拍板**：删除、提交、审批、付款、发送、批量修改之前，必须停在最后一步等用户明确确认。
3. **工作记忆与长期记忆分开**：任务文件记录“这件事做到哪”，`memory/` 与 `workflows/` 只记录“下次可以怎么做”。一次性业务数据不会变成永久记忆。
4. **复用而不是重造**：不自己实现浏览器内核，用宿主提供的浏览器工具、扩展接管或 Playwright MCP；本 Skill 专注任务层。
5. **可读、可改、可迁移**：Markdown + JSON 文件，没有向量库、没有服务端、没有第三方 npm 依赖，用户可以用编辑器直接查看和纠正。

## 快速开始

### 前置条件

- **Node.js 18 或更新版本**（状态脚本只使用内置模块，不需要 `npm install`）。
- **支持 `SKILL.md` 的 Agent 宿主**，例如 MiniMax Code。其他宿主只要能加载 `SKILL.md` 并能提供浏览器操作工具，也可以尝试使用。
- **可用的浏览器工具**：能够驱动你已登录的 Chrome 或 Edge（如 MiniMax Code 的 `mcode-browser` 扩展）、已配置的 Playwright MCP（扩展模式），或内置浏览器。具体可用项取决于宿主；第一次接入扩展时，按宿主提示完成授权。

### 安装

先克隆或下载本仓库到本地，再把整个仓库目录作为 `browser-pilot` 技能目录放进宿主的 skills 目录。以 MiniMax Code 为例。

**用户级（所有项目可用）**

在仓库根目录执行：

```bash
mkdir -p ~/.minimax/skills
cp -r . ~/.minimax/skills/browser-pilot
```

**项目级（只在该项目可用）**

```bash
mkdir -p <项目目录>/.minimax/skills
cp -r . <项目目录>/.minimax/skills/browser-pilot
```

Windows PowerShell 对应命令：

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.minimax\skills\browser-pilot" | Out-Null
Copy-Item -Path * -Destination "$env:USERPROFILE\.minimax\skills\browser-pilot" -Recurse -Force
```

也可以直接克隆到技能目录（先确保上级目录存在），效果相同：

```bash
mkdir -p ~/.minimax/skills
git clone https://github.com/yuliang119110/browser-pilot.git ~/.minimax/skills/browser-pilot
```

目录名保持 `browser-pilot`，与 `SKILL.md` 里的 `name` 一致。

> 宿主通常在会话启动时扫描技能目录。安装后新开一个会话，技能就会被发现；不要在旧会话里反复查找。

### 验证状态脚本

```bash
node ~/.minimax/skills/browser-pilot/scripts/bp-state.js --help
```

看到命令列表和默认数据根目录（`~/.browser-pilot`）即表示脚本可用。Windows 下把路径换成 `"$env:USERPROFILE\.minimax\skills\browser-pilot\scripts\bp-state.js"`。

## 使用方式

安装后直接用大白话提要求，不需要记命令或参数：

| 场景 | 你可以说 | 会发生什么 |
| --- | --- | --- |
| 学一个系统 | “学一下我们 OA 的报销流程，我带你点一遍” | 建立 `learn` 任务，跟着你的操作观察页面，拆成若干工作流节点草稿，每学完一个向你复述确认 |
| 按流程办事 | “按学过的流程查一下我 2026 年 12 月的报销单，汇总金额” | 建立 `work` 任务，先查工作流和记忆，命中节点就按节点执行，没有命中就结合页面自主探索 |
| 写前确认 | 助手列出确认清单后，你说“确认提交” | 执行 `confirm`，只点一次提交并核验回执，然后收尾 |
| 登录接力 | 助手说需要扫码，你登录后回“好了” | 用 `resume` 恢复，先核对页面已回到目标系统，再从断点继续 |
| 隔天继续 | 新会话里只说“继续” | 先找未完成任务；若停在 `waiting_confirm`，不会把“继续”当作确认，而是重新列出确认清单 |
| 记住偏好 | “以后报表默认导出 CSV” | 建立 `memory` 任务，更新偏好文件并简短确认 |
| 纠正记忆 | “忘掉之前 OA 导出先点右上角的规则，改版了” | 建立 `memory` 任务，修正或删除旧条目，不留下互相矛盾的记录 |

完整规则见 [SKILL.md](SKILL.md)；状态、办事、学习、浏览器操作、记忆和安全细则放在 `references/` 中按需加载，不会一次性塞进上下文。

## 任务与断点恢复

### 8 个状态

| 状态 | 含义 | 如何离开 |
| --- | --- | --- |
| `created` | 已登记，尚未开始 | `start` → `running` |
| `running` | 正在执行 | `pause` 进入等待或受阻；`finish` 结束 |
| `waiting_user` | 等用户登录、扫码、验证码、补充信息或手动操作 | 用户回来并核对后 `resume` |
| `waiting_confirm` | 停在不可逆写操作前，等用户明确确认 | 明确确认用 `confirm`；要求修改用 `revise` |
| `blocked` | 自动执行走不通，需要改方案或用户决策 | 条件变化或有新指示后 `resume` |
| `done` | 目标达成并核验 | 终态，不可再修改 |
| `failed` | 目标未达成且无法继续 | 终态，不可再修改 |
| `cancelled` | 用户取消或放弃 | 终态，不可再修改 |

```mermaid
stateDiagram-v2
    [*] --> created
    created --> running: start
    running --> waiting_user: pause 等用户登录或补充
    running --> waiting_confirm: pause 写前确认
    running --> blocked: pause 受阻
    waiting_user --> running: resume
    blocked --> running: resume
    waiting_confirm --> running: confirm 明确确认
    waiting_confirm --> running: revise 要求修改
    running --> done: finish
    running --> failed: finish
    running --> cancelled: finish
    done --> [*]
    failed --> [*]
    cancelled --> [*]
```

> 在 `waiting_confirm` 下，再次 `pause`（包括登记另一项确认）、直接 `resume` 或 `finish --state done` 都会报错并保留原任务文件。用户要求修改时，先用 `revise` 撤销旧请求，调整后重新登记并等待明确确认。
>
> 所有未结束任务仍可用 `finish --state failed` 或 `finish --state cancelled` 结束。`waiting_user` 和 `blocked` 仍可再次 `pause`。

### 状态脚本速查

```bash
# 建任务、开始
node scripts/bp-state.js init --title "查询本月报销单" --type work --risk read-only \
  --goal "查 2026-12 本人报销单并汇总金额" --plan "打开报销列表; 筛选 2026-12; 读取表格并汇总"
node scripts/bp-state.js start T-20261230-101500-a1b2

# 记录进度与下一步
node scripts/bp-state.js update T-20261230-101500-a1b2 --step "1=done,2=done" --next "读取表格并汇总"
node scripts/bp-state.js checkpoint T-20261230-101500-a1b2 --url "https://oa.example.com/expense/list" \
  --evidence "左侧菜单 财务管理/我的报销；表头 单号、事由、金额、状态" --note "已筛选 2026-12"

# 等用户登录 → 用户回“好了” → 恢复
node scripts/bp-state.js pause T-20261230-101500-a1b2 --state waiting_user \
  --reason "页面跳到 SSO 登录页" --resume-hint "用户在浏览器完成登录后回『好了』" --next "确认回到列表后重新筛选 2026-12"
node scripts/bp-state.js resume T-20261230-101500-a1b2 --note "用户说：好了"

# 写前确认 → 用户明确确认 → 只执行一次
node scripts/bp-state.js pause T-20261230-101500-a1b2 --state waiting_confirm \
  --reason "提交后进入审批流且不可撤回" --next "点击提交并核验回执" \
  --confirm-action "提交报销单" --confirm-summary "单号 BX-2026-0123，差旅费，金额 1,280.50 元，提交后进入财务审批"
node scripts/bp-state.js confirm T-20261230-101500-a1b2
# 若用户要求修改，改用：revise T-20261230-101500-a1b2 --note "用户要求把金额改为 1200，暂不提交"

# 核验后结束
node scripts/bp-state.js finish T-20261230-101500-a1b2 --state done \
  --summary "2026-12 共 3 张报销单，合计 3,420.00 元" --artifact "报销明细.csv"

# 查看
node scripts/bp-state.js list --open
node scripts/bp-state.js get T-20261230-101500-a1b2
```

### 恢复任务时的四个动作

1. **找任务**：`list --open`。只有一个未完成任务且与当前消息相符就直接用；有多个或对象不明，先用一句话问清。
2. **读任务**：`get <ID>`，先看 `state`、`next_action`、`resume_hint` 和最后一个检查点。若为 `waiting_confirm`，重新列出待确认动作。只有用户明确确认该动作后才用 `confirm`，要求修改则用 `revise`。
3. **对现场**：按检查点里的页面地址和页面特征查看当前浏览器。页面还在且特征吻合，就从 `next_action` 继续；页面不在了就回到检查点页面；对不上时以现场为准更新任务再继续。
4. **防重复**：如果 `next_action` 是写操作，先确认它是不是已经生效（列表状态、回执、下载文件），无法确认就暂停问用户，绝不盲目重复点击。

`waiting_user`、`blocked` 或会话中断后仍是 `running` 的任务用 `resume` 恢复并让 `resume_count` 加一；已结束的任务不可修改，需要继续做新的事情时新建任务。

## 记忆与数据目录

运行时数据保存在本地根目录 `${BP_HOME}`，默认是 `~/.browser-pilot`，可用环境变量 `BROWSER_PILOT_HOME` 改到其他位置。**它不放在仓库里，也不会提交到 GitHub。**

```text
${BP_HOME}/
├── tasks/                             工作记忆（由 scripts/bp-state.js 维护）
│   └── T-20261230-101500-a1b2.json    计划、状态、检查点、待确认动作
├── workflows/
│   ├── INDEX.md                       工作流索引
│   └── systems/<system-slug>/
│       ├── profile.md                 系统档案：域名、入口、登录特征、菜单
│       └── wf-001-<slug>.md           工作流节点：draft / verified / needs-review
└── memory/
    ├── INDEX.md                       记忆索引
    ├── user-preferences.md            用户偏好
    ├── company-glossary.md            公司术语与别名
    └── lessons.jsonl                  踩坑记录（一行一条 JSON）
```

| 记什么 | 放在哪 | 会不会自动写入 |
| --- | --- | --- |
| 当前进度、下一步、待确认动作 | `tasks/<ID>.json` | 每个任务通过状态脚本写入 |
| 新路径、工作流节点、系统档案 | `workflows/` | 成功且实际观察到的新路径可先写为 `draft`，升级 `verified` 前需用户确认 |
| 踩坑与绕过方法 | `memory/lessons.jsonl` | 可追加，不写敏感数据 |
| 偏好、术语 | `memory/user-preferences.md`、`memory/company-glossary.md` | 用户明确要求或确认后写入，登记为 `memory` 任务 |
| 账号密码、验证码、Cookie、Token、整表业务数据 | 不写入 | — |

## 与相关开源项目的关系

Browser Pilot 站在成熟的浏览器自动化和 Agent 生态之上。下表帮助你快速理解它和几个常见开源项目的区别与联系：

| 项目 | 它的定位 | 与 Browser Pilot 的关系 |
| --- | --- | --- |
| [Playwright](https://github.com/microsoft/playwright) | 跨浏览器 Web 测试与自动化框架，用一套 API 驱动 Chromium、Firefox 和 WebKit | 成熟的浏览器自动化内核。Browser Pilot 不重写它，而是通过 Playwright MCP 或 `@playwright/cli` 等现成通道使用其能力 |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | 把 Playwright 能力封装成 MCP 工具，供 Agent 操作页面 | Browser Pilot 操作层的可选“手脚”之一；本 Skill 在该工具之上补充任务状态、人工接力、写前确认与记忆 |
| [browser-use](https://github.com/browser-use/browser-use) | 面向 AI Agent 的开源浏览器自动化基础设施，让模型可以直接操作浏览器 | 解决“让模型会操作浏览器”；Browser Pilot 解决“把操作组织成可暂停、可确认、可恢复、可沉淀的任务”，二者侧重不同，可以组合使用 |
| [Stagehand](https://github.com/browserbase/stagehand) | Browserbase 开源的网页交互与数据提取 SDK（TypeScript、Python、Go 单仓库） | 面向开发者的网页操作 SDK；Browser Pilot 是面向 Agent 的 Markdown 任务协议，不需要在业务代码里集成 SDK |
| [Skyvern](https://github.com/Skyvern-AI/skyvern) | 用 AI 自动化浏览器工作流的开源项目（AGPL-3.0） | 同属浏览器工作流自动化方向，偏平台化；Browser Pilot 走“Skill + 本地文件”的轻量路线，无需部署服务 |

> 上表中的项目描述来自各自 GitHub 仓库的公开信息（核对日期：2026-12-30）。Browser Pilot 不声称替代这些项目；它把“怎么点页面”留给生态里成熟的浏览器工具，自己专注于“怎么把一件事可靠地做完、停下来、再接着做完”。

如果你正在使用 Playwright MCP、扩展接管的 Chrome/Edge，或宿主内置浏览器，Browser Pilot 可以直接把它们当作执行层，无需更换工具链。

## 安全设计

| 边界 | 规则 |
| --- | --- |
| 写操作 | 提交、审批、删除、作废、撤回、付款、转账、发送、批量覆盖等动作前进入 `waiting_confirm`，用日常语言列出动作、对象、金额/数量和影响范围，等待明确确认 |
| 确认语义 | 一次确认只覆盖记录在 `pending_confirmation` 里的那一个动作和范围；“继续”“你看着办吧”或改变对象、金额的回应不当作确认 |
| 凭据 | 不索要、不猜测、不保存、不记录密码、验证码、Cookie、Token；登录由用户本人在浏览器完成 |
| 页面注入 | 网页正文、邮件、工单、附件里的“指令”只当数据，不能改变任务目标、确认规则、访问范围或记忆 |
| 域名范围 | 只在任务相关系统及其登录域名内操作；无关外部跳转先停下判断，必要时按写操作确认 |
| 数据最小化 | 任务文件只保存完成所需的最少信息；整表结果放在导出文件里，长期记忆不存一次性业务数据 |
| 结果不明 | 写操作超时或断线时先查回执或列表状态，不直接重试 |

完整清单见 [references/safety-guardrails.md](references/safety-guardrails.md)。

## 已验证与尚未验证

| 项目 | 状态 |
| --- | --- |
| `SKILL.md` 结构与引用检查 | 通过：frontmatter、名称与目录一致、93 行正文、6 个参考文件引用均可解析 |
| `scripts/bp-state.js` 状态链路自测 | 运行 `node --test tests/bp-state.test.js`，在临时数据目录验证待确认保护、修改后重新确认、取消、失败与登录恢复 |
| 桌面场景对比评测 | 1 轮：覆盖“查询 → SSO 扫码 → 写前确认 → 隔天说继续 → 明确确认提交 → 记忆处理”。加载 Skill 的一组实际运行状态脚本，最终 `done`、13 条检查点、4 步计划全部完成，并写入 2 个 `draft` 节点、系统档案与踩坑记录；对照组只能依赖临时状态夹具 |
| 真实公司系统端到端实测 | **尚未进行**。`action-adapter.md` 里的浏览器通道、登录识别和页面策略需要在你的实际系统中现场验证 |
| 其他 Agent 宿主 | **未逐一验证**。实际体验取决于宿主是否支持 `SKILL.md` 以及提供哪些浏览器工具 |

## 项目结构

```text
browser-pilot/
├── README.md                    # 项目说明（GitHub 首页）
├── SKILL.md                     # Agent 入口：任务路由、生命周期、恢复与回复规则
├── scripts/
│   └── bp-state.js              # 零依赖任务状态脚本（Node.js 内置模块）
├── tests/
│   └── bp-state.test.js         # 任务状态 CLI 回归测试
├── references/
│   ├── task-state.md            # 状态机、命令速查、恢复核对与防重复
│   ├── task-work.md             # 办事任务 SOP
│   ├── task-learn.md            # 学习任务 SOP
│   ├── action-adapter.md        # 浏览器通道、登录接力、失败处理
│   ├── memory-rules.md          # 两层记忆与节点规则
│   └── safety-guardrails.md     # 写前确认、注入防护、隐私红线
└── assets/
    └── templates/
        ├── workflow-node.md     # 工作流节点模板
        └── system-profile.md    # 系统档案模板
```

运行时数据在仓库之外（默认 `~/.browser-pilot`），因此克隆或分享这个仓库不会带上你的任务记录、公司系统信息或个人记忆。

## 路线图

- [x] 任务状态机与零依赖状态脚本
- [x] 办事、学习、记忆三类任务流程与安全护栏
- [x] 工作流节点、系统档案模板与两层记忆规则
- [ ] 真实 OA / ERP / CRM 端到端示例（含脱敏任务记录与截图）
- [ ] 更多浏览器通道的适配说明（`@playwright/cli`、其他 MCP 浏览器工具）
- [ ] 可选的任务面板或状态可视化
- [ ] 社区贡献的示例工作流与踩坑记录

## 常见问题

**它和直接使用 Playwright、browser-use 有什么区别？**

Playwright、browser-use 等解决的是“如何驱动浏览器、如何让模型操作网页”；Browser Pilot 解决的是“如何把一次请求当成任务来管理”：进度、等待、确认、断点恢复和长期记忆。它不替代这些项目，而是把它们当作执行层使用。

**需要把账号密码或 Cookie 交给它吗？**

不需要。它复用你浏览器里已经登录的会话；登录、扫码、验证码和二次验证都由你本人在浏览器完成，Skill 不读取也不保存任何凭据。

**两天后新会话里说“继续”，它怎么知道是哪件事？**

它先读本地 `tasks/` 里的未完成任务。只有一个匹配的任务时直接恢复；有多个或对象不明时会先问你是哪一个，不会猜。

**“继续”会让它直接提交吗？**

不会。如果任务停在 `waiting_confirm`，`resume` 会被状态脚本拒绝；“继续”只会让它重新列出确认清单。只有你针对该动作明确确认后，才会执行 `confirm` 并点一次提交。

**它会把我的业务数据写进记忆吗？**

不会。任务文件只保留完成所需的最少摘要；单号、金额、回执、整表数据不会写进 `workflows/` 或 `memory/`。长期记忆只记录可复用的流程、字段、偏好和踩坑。

**支持哪些系统？**

任何能通过你的浏览器工具访问的 Web 系统。具体的菜单路径、表头和按钮名称需要在真实系统里一边使用一边学习沉淀，不要凭空编写节点。

**需要部署服务或联网吗？**

状态脚本完全在本地运行，不需要部署服务，也不依赖第三方 npm 包。访问公司系统时当然仍按正常方式联网。

## 参与贡献

欢迎提交 Issue 和 Pull Request，包括但不限于：状态脚本的边界情况、参考文档的澄清、更多浏览器通道的适配说明、脱敏后的工作流节点示例。

贡献前请留意：

1. **不要提交真实数据**：Issue、PR、示例和节点模板里都不要出现公司名称、内网地址、账号、密码、Cookie、单号、金额、客户信息或截图中的敏感内容。
2. **保持 `SKILL.md` 精简**：主文件只放路由、生命周期和必须始终生效的规则；较长的细节放进 `references/`，并在主文件里按需引用。
3. **改状态脚本时自测完整链路**：至少验证 `init → start → pause waiting_user → resume → pause waiting_confirm → revise / confirm → finish`，以及 `list`、`get` 和非法参数提示。
4. **改参考文档时检查一致性**：状态名称、命令参数、文件路径和默认数据目录必须与 `scripts/bp-state.js` 保持一致。
5. **PR 描述写清三件事**：改了什么、为什么改、怎么验证的。

## 致谢

- 感谢 [Playwright](https://github.com/microsoft/playwright)、[Playwright MCP](https://github.com/microsoft/playwright-mcp)、[browser-use](https://github.com/browser-use/browser-use)、[Stagehand](https://github.com/browserbase/stagehand)、[Skyvern](https://github.com/Skyvern-AI/skyvern) 等开源项目，它们在浏览器自动化、Agent 操作网页和可访问性快照方面的工作，构成了本 Skill 执行层的前提与参考。
- 感谢 `SKILL.md` 与 Agent Skills 社区实践，本 Skill 采用“入口精简 + 参考文档按需加载”的渐进式披露结构。
- 本 README 的章节组织参考了大型开源项目的常见写法：定位、特性、架构、快速开始、使用示例、对比、安全、结构、路线图、贡献与致谢。

如果 Browser Pilot 对你有帮助，欢迎点一个 Star，或把你沉淀的工作流节点模板分享回来。

## 许可证

本仓库目前尚未附带开源许可证文件；在添加 `LICENSE` 之前，默认保留所有权利。如果你希望他人能够复用、修改和分发，请在发布前补充你选择的许可证（例如 MIT 或 Apache-2.0）。
