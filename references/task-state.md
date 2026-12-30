# 任务状态与断点恢复

本文件定义任务记录、状态迁移和恢复规则。所有状态变更都通过 `scripts/bp-state.js` 完成；数据根目录 `${BP_HOME}` 默认是 `~/.browser-pilot`（Windows：`%USERPROFILE%\.browser-pilot`），可用环境变量 `BROWSER_PILOT_HOME` 覆盖。

## 概念

| 术语 | 含义 |
| --- | --- |
| 任务 | 一次有明确目标和验收标准的工作单元。一个用户请求通常对应一个任务；请求里有多个独立目标时拆成多个任务。 |
| 状态 | 任务当前所处阶段，取值见下表。 |
| 检查点 | 任务过程中的一条进度记录：时间、类型、说明、页面地址、页面证据、下一步动作。 |
| 下一步动作 | 字段 `next_action`，恢复任务后紧接着要执行的具体动作，写成可以直接照做的短句。 |
| 待确认动作 | 字段 `pending_confirmation`，停在不可逆写操作前时记录的动作、摘要和影响范围。 |
| 工作记忆 | `tasks/` 里的任务文件，保存当前进度和恢复线索；它不是长期记忆，不跨任务复用。 |

## 状态取值

| 状态 | 含义 | 进入方式 | 是否可恢复 |
| --- | --- | --- | --- |
| `created` | 已登记，尚未开始 | `init` | 否；用 `start` 开始 |
| `running` | 正在执行 | `start`、`resume`、`confirm`、`revise` | 是；会话中断后仍在 `running` 可用 `resume` |
| `waiting_user` | 等用户登录、扫码、验证码、补充信息或手动操作 | `pause --state waiting_user` | 是；用户回复后用 `resume` |
| `waiting_confirm` | 停在不可逆写操作前，等用户明确确认 | `pause --state waiting_confirm` | 是；明确确认用 `confirm`，要求修改用 `revise` |
| `blocked` | 自动执行走不通，需要改方案或用户决策 | `pause --state blocked` | 是；条件变化或有新指示后用 `resume` |
| `done` | 目标达成并核验 | `finish --state done` | 否，已结束 |
| `failed` | 目标未达成且无法继续 | `finish --state failed` | 否，已结束 |
| `cancelled` | 用户取消或放弃 | `finish --state cancelled` | 否，已结束 |

`created`、`running`、`waiting_user`、`waiting_confirm`、`blocked` 是未结束状态；`done`、`failed`、`cancelled` 是结束状态。脚本会拒绝不合法的迁移，例如：

- `waiting_confirm` 拒绝所有 `pause`（包括重新登记待确认动作）、`resume` 和 `finish --state done`。命令以退出码 1 结束，任务文件保持原样，仍可通过 `list --open` 和 `get <ID>` 查看。
- 用户明确确认原动作后用 `confirm`。如需修改，先用 `revise` 撤销旧请求，调整后重新 `pause --state waiting_confirm` 并再次征求确认。用户取消或任务失败时仍可用 `finish --state cancelled` 或 `finish --state failed`。
- `created` 不能 `resume`，用 `start`。
- 已结束的任务不能再修改；用户要接着做新的事情时新建任务。

## 命令速查

下面只写子命令和参数；实际执行时在前面加上 `node "<skill-dir>/scripts/bp-state.js"`。Windows PowerShell 中给路径和含空格、中文、括号的参数加双引号。

| 命令 | 作用 | 关键参数 |
| --- | --- | --- |
| `init` | 新建任务，初始状态 `created` | `--title`（必填）、`--type work\|learn\|memory`（默认 `work`）、`--risk read-only\|draft\|write-needs-confirm`（默认 `read-only`）、`--goal`、`--system`、`--plan "步骤1; 步骤2"`、`--next` |
| `start <ID>` | `created → running` | `--note`、`--next` |
| `update <ID>` | 修改未结束任务的字段，不改状态 | `--title`、`--goal`、`--system`、`--risk`、`--next`、`--reason`、`--resume-hint`、`--step "2=done,3=skipped"`、`--add-step "<步骤>"`、`--ref "<引用>"`、`--artifact "<产出>"`（`--ref`、`--artifact` 可重复） |
| `checkpoint <ID>` | 向未结束任务追加检查点，不改状态 | `--kind`（默认 `progress`）、`--note`、`--url`、`--evidence`、`--next`；至少给一项 |
| `pause <ID>` | 除 `waiting_confirm` 外的未结束任务可暂停 | `--state waiting_user\|waiting_confirm\|blocked`（必填）、`--reason`（必填）、`--next`、`--url`、`--evidence`；`waiting_user` 可加 `--resume-hint`；`waiting_confirm` 必须加 `--confirm-action` 和 `--confirm-summary`，可选 `--confirm-impact` |
| `resume <ID>` | `waiting_user`、`blocked` 或中断后仍是 `running` 的任务 → `running`，恢复次数加一 | `--note "<用户说了什么>"`、`--next`、`--reason` |
| `confirm <ID>` | 仅 `waiting_confirm`：记录用户确认，`→ running`，清空待确认动作 | `--note`、`--next` |
| `revise <ID>` | 仅 `waiting_confirm`：用户要求修改，撤销旧待确认动作，`→ running` | `--note "<改什么>"`（必填）、`--next` |
| `finish <ID>` | 未结束任务可转为 `failed` 或 `cancelled`，除 `waiting_confirm` 外也可转为 `done` | `--state`（必填）、`--summary`（必填）、`--artifact`（可重复）、`--reason` |
| `get [<ID>]` | 输出任务 JSON；省略 ID 时取最近更新的未结束任务 | 无 |
| `list` | 列出任务 | `--open`、`--all`、`--limit N`、`--json` |

`--step "N=status"` 中序号从 1 开始，对应 `plan` 数组的顺序；`status` 可用 `pending`、`done`、`skipped`、`failed`，多个用逗号分隔。

## 一次完整流程的命令示例

```text
init --title "查询本月报销单" --type work --risk read-only --system example-oa --goal "查 2026-12 本人报销单并汇总金额" --plan "打开报销列表; 筛选 2026-12; 读取表格并汇总"
→ 输出任务 ID，例如 T-20261229-101500-a1b2

start T-20261229-101500-a1b2
update T-20261229-101500-a1b2 --step "1=done,2=done" --next "读取表格并汇总" --ref "workflow:wf-001-expense-query" --ref "memory:user-preferences#export"
checkpoint T-20261229-101500-a1b2 --url "https://oa.example.com/expense/list" --evidence "左侧菜单 财务管理/我的报销；表头 单号、事由、金额、状态" --note "已筛选 2026-12，列表加载完成"

# 需要用户登录时
pause T-20261229-101500-a1b2 --state waiting_user --reason "页面跳到 SSO 登录页" --resume-hint "用户在浏览器完成登录后回『好了』" --url "https://sso.example.com/login" --evidence "页面标题 统一登录；出现登录二维码" --next "确认回到报销列表页后，重新筛选 2026-12"
# 用户回“好了”后
resume T-20261229-101500-a1b2 --note "用户说：好了"

# 遇到不可逆写操作时
pause T-20261229-101500-a1b2 --state waiting_confirm --reason "点击提交后进入审批流且不可撤回" --next "点击『提交』并核验回执" --confirm-action "提交报销单" --confirm-summary "单号 BX-2026-0123，差旅费，金额 1,280.50 元，提交后进入财务审批"
# 用户回应后二选一：
#   A. 用户明确确认 → confirm
confirm T-20261229-101500-a1b2
#   B. 用户要求修改（如“先别提交，金额改成 1200”）→ revise，不要先 confirm
revise T-20261229-101500-a1b2 --note "用户要求把金额改为 1200，暂不提交" --next "回到表单修改金额为 1200，核对后重新 pause --state waiting_confirm"

# 修改后如仍需提交，重新登记并取得明确确认。执行已确认的动作并核验结果后再结束。
finish T-20261229-101500-a1b2 --state done --summary "2026-12 共 3 张报销单，合计 3,420.00 元" --artifact "报销明细.csv"
list --open
get T-20261229-101500-a1b2
```

## 任务记录字段

`get` 返回的 JSON 结构如下（示例只展示部分检查点）：

```json
{
  "id": "T-20261229-101500-a1b2",
  "title": "查询本月报销单",
  "type": "work",
  "goal": "查 2026-12 本人报销单并汇总金额",
  "system": "example-oa",
  "risk": "read-only",
  "state": "waiting_user",
  "state_reason": "页面跳到 SSO 登录页",
  "next_action": "确认回到报销列表页后，重新筛选 2026-12",
  "resume_hint": "用户在浏览器完成登录后回『好了』",
  "plan": [
    { "step": "打开报销列表", "status": "done" },
    { "step": "筛选 2026-12", "status": "pending" },
    { "step": "读取表格并汇总", "status": "pending" }
  ],
  "checkpoints": [
    {
      "at": "2026-12-29T02:15:03.000Z",
      "kind": "progress",
      "note": "已进入列表",
      "url": "https://oa.example.com/expense/list",
      "evidence": "表头 单号、事由、金额、状态"
    },
    {
      "at": "2026-12-29T02:16:40.000Z",
      "kind": "pause",
      "note": "页面跳到 SSO 登录页",
      "url": "https://sso.example.com/login",
      "evidence": "页面标题 统一登录；出现登录二维码",
      "next_action": "确认回到报销列表页后，重新筛选 2026-12"
    }
  ],
  "pending_confirmation": null,
  "confirmed_at": null,
  "last_confirmed": null,
  "refs": ["workflow:wf-001-expense-query", "memory:user-preferences#export"],
  "artifacts": [],
  "result": null,
  "resume_count": 0,
  "created_at": "2026-12-29T02:14:50.000Z",
  "updated_at": "2026-12-29T02:16:40.000Z",
  "finished_at": null
}
```

- `pending_confirmation`：等待写前确认时为 `{"action","summary","impact","requested_at"}`，其他状态为 `null`。
- `last_confirmed`：最近一次用户确认的动作快照（含 `confirmed_at`），供事后追溯。
- `result`：结束时写入 `{"summary","at"}`。
- `resume_count`：恢复次数，用于判断是否反复中断；短时间频繁恢复时检查浏览器连接或页面状态。
- `refs`：本次任务参考过的节点或记忆，写成 `workflow:<节点ID>`、`memory:<主题>`；`artifacts` 写产出文件名或路径。

不要手改 `tasks/*.json`，也不要删除或覆盖其他未结束任务的文件。任务文件里不存整张业务表格：导出文件放在工作区，任务只记路径、文件名和摘要。

## 怎么写好 next_action 和 checkpoint

- `next_action` 写“动作 + 对象 + 成功标志”，不写“继续任务”“查看情况”这类空话。例：“确认回到报销列表页后，在『申请月份』选择 2026-12，点『查询』，等总条数刷新后读取表格”。
- 检查点的 `evidence` 写恢复时用来辨认页面的稳定特征：页面标题、面包屑、菜单名、表头、关键按钮名、登录标识。不要写“加载中”、临时提示条、当前时间或鼠标位置。
- 在关键节点写检查点：进入目标页面；筛选或输入完成；弹窗/草稿填好；交出控制权前；写操作确认前后；出现异常暂停时。不需要每次点击都写，否则任务文件会变得又长又难读。
- 简单任务通常保留 3~6 条关键检查点就够；只有长流程、多系统串联或多次中断时才需要更多。检查点太多会让恢复时抓不住重点。

## 恢复核对与防重复

用户回来后，按 `SKILL.md` 的“恢复任务”顺序执行。核对现场时按下面三种情况处理：

| 现场情况 | 处理 |
| --- | --- |
| 页面地址与页面特征和最后检查点一致 | 从 `next_action` 继续，不重放已完成步骤 |
| 浏览器已关闭或标签页不在了 | 回到检查点记录的 `url`（没有就用节点入口），重新读取快照；若此前停在已填一半的表单，先确认能否恢复表单数据，不能恢复就从头填该步并更新检查点 |
| 地址或页面特征不一致（已退出登录、页面改版、跳回首页） | 已退出登录时请用户登录。若任务在 `waiting_confirm`，保留原请求，登录后重新核对并等待明确确认。其他执行中任务用 `pause --state waiting_user`。如遇改版，更新计划和 `next_action`，写一条 `kind=verify` 的检查点后再核对 |

如果 `next_action` 本身是写操作，先确认它是否已经生效：看列表状态、单号、回执、下载文件或提示消息。已经生效就走下一步；无法判断就暂停并向用户核对，避免重复提交、重复发送或重复扣款。

### 恢复时的用户话术

- 用户说“继续/好了/登录完了/刚才那个”：先匹配未完成任务，再用一句话告知：“找到了之前没做完的『查本月报销单』，现在接着从筛选月份开始。”
- 多个未完成任务都可能匹配：一句话问清，例如：“现在有两个没做完的事：『查本月报销单』和『导出上季度考勤』，你要接着做哪一个？”不自行挑一个。
- 用户发来全新请求，与未完成任务无关：按新任务处理，旧任务保持原状态；除非用户问起，否则不打断当前任务去念叨旧任务。
- 用户对 `waiting_confirm` 的回应含糊（如“你看着办吧”“应该没问题吧”）或改变了对象、金额、范围：不调用 `confirm`；含糊回应就重新说明摘要并等待，要求修改就 `revise` 后调整、重新确认，要求取消就 `finish --state cancelled`。
- 用户明确确认后，只执行 `pending_confirmation` 记录的那一个动作和范围；后续新的写操作重新确认。

## 多任务并行

- 允许多个未结束任务同时存在（例如一个等登录、一个等确认）；它们各自独立的文件，互不覆盖。
- 同一时刻只实际驱动一个任务；用户提出新的独立请求时新建任务，不把两个目标混进同一个任务。
- 两个任务都需要操作同一个浏览器窗口时，先完成或暂停当前正在驱动的那一个，再切换，不交叉点击。
