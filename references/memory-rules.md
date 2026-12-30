# 记忆与工作流节点

长期记忆帮助下一次任务少试错、少追问；它不存一次性业务数据和任务进度。任务进度由 `scripts/bp-state.js` 写入 `tasks/`，见 `references/task-state.md`。

## 目录结构

`${BP_HOME}` 默认是 `~/.browser-pilot`（Windows：`%USERPROFILE%\.browser-pilot`），可用环境变量 `BROWSER_PILOT_HOME` 改到其他位置：

```text
tasks/                                      任务状态（由 scripts/bp-state.js 读写）
workflows/
  INDEX.md                                  工作流总索引
  systems/<system-slug>/profile.md          系统档案：域名、入口、登录特征、菜单结构
  systems/<system-slug>/wf-<NNN>-<slug>.md  工作流节点
memory/
  INDEX.md                                  记忆索引
  user-preferences.md                       用户偏好
  company-glossary.md                       公司术语与别名
  lessons.jsonl                             踩坑记录，一行一条 JSON
```

目录或索引不存在时按下面的骨架创建。若用户想把数据放到其他位置，设置 `BROWSER_PILOT_HOME` 即可，脚本会使用同一根目录。

## 什么记在哪里

| 内容 | 位置 | 例子 |
| --- | --- | --- |
| 当前进度、下一步、待确认动作 | `tasks/<任务ID>.json` | “筛选到一半，等登录后继续” |
| 可复用操作流程 | `workflows/systems/<sys>/wf-*.md` | “查本月报销单并导出” |
| 系统入口、域名、登录特征 | `workflows/systems/<sys>/profile.md` | “报销系统登录跳转到 sso.example.com” |
| 输出格式、汇报风格、确认习惯 | `memory/user-preferences.md` | “报表默认导出 CSV” |
| 公司简称、系统别名、部门与审批人叫法 | `memory/company-glossary.md` | “老张指财务审批人张某某（报销场景）” |
| 踩过的坑和绕过方法 | `memory/lessons.jsonl` | “导出弹窗被拦截，先允许弹窗再点” |
| 一次性业务数据、整表结果、凭据 | 不写进长期记忆 | 工资表、客户名单、密码、Cookie |

## 文件骨架

`workflows/INDEX.md`：

```markdown
# 工作流索引

| 系统 | 节点 ID | 标题 | 触发词 | 状态 | 最后验证 |
| --- | --- | --- | --- | --- | --- |
```

`memory/INDEX.md`：

```markdown
# 记忆索引

- [偏好] memory/user-preferences.md | 输出格式、汇报风格、确认习惯
- [术语] memory/company-glossary.md | 系统别名、部门与审批人称呼、内部简称
- [踩坑] memory/lessons.jsonl | 按系统与关键词检索现象、原因和绕过方法
```

`memory/user-preferences.md`：一条偏好写一个规则，并带上适用条件或来源。

```markdown
# 用户偏好

## 输出
- 报表导出：默认 CSV（用户 2026-12-29 明确要求）；当次指定其他格式时以当次为准。

## 汇报
- 查询结果先给结论和合计，再附明细表格。
```

`memory/company-glossary.md`：一条一行，写清别名指向什么、在哪个场景适用。只出现过一次或含义不确定的称呼先问用户，不写进术语表。

`memory/lessons.jsonl`：一行一条 JSON，字段固定为 `date`、`system`、`tags`、`issue`、`cause`、`workaround`、`source`（来源任务 ID，可省略）：

```json
{"date":"2026-12-29","system":"example-oa","tags":["export","popup"],"issue":"点击导出后没有反应","cause":"浏览器拦截了弹窗","workaround":"提示用户在地址栏允许本站弹窗后重试","source":"T-20261229-101500-a1b2"}
```

## 检索：先索引，再精读

1. 先读两个 `INDEX.md`；索引本身保持简短，每个控制在几十行以内。
2. 按系统名、标题、触发词和任务关键词，挑出最多 1~3 个可能相关的文件精读。
3. 查 `lessons.jsonl` 时用关键词或系统名过滤（例如按 `"system":"example-oa"` 或 `"export"` 检索），只看最近的几条，不整份读入。
4. 读到的记忆是线索，不是现场事实：路径、按钮名、页面地址在执行时用当前页面核对；记忆与现场冲突时以现场为准，并修正记忆。

## 可信度与老化

- 只有用户明确说过或确认过的流程、规则才标 `verified`；助手自己总结的新流程先标 `draft`。
- `last_verified` 超过 90 天，或执行连续失败两次的节点，先当作可疑线索：以现场页面为准重新验证，成功后更新 `last_verified`；失败则标 `needs-review` 并告知用户。
- 节点被修改但还没验证时标 `needs-review`；用户确认后再改回 `verified` 并更新 `last_verified`。
- 修改 `verified` 节点、用户偏好、术语表或系统档案的域名与入口前，先得到用户同意；用户当场说“记住……”“以后默认……”就是明确授权，可以直接改并简短确认。
- 用户说“忘掉”“不对”“改版了”时，在原文件修改或删除对应条目并同步索引，不留互相矛盾的两条记录。

## 写入时机与方式

- **任务进行中可以直接追加**：
  - `lessons.jsonl`：遇到可复用的坑，并已绕过或已确认原因时追加一条；不写敏感数据。
  - 新工作流节点：办事任务走了全新路径且成功，可先写成 `draft` 节点并更新索引，在任务完成语最后一句告知用户；不要把它标成 `verified`。
- **需要用户确认后再写入**：
  - 修改或废弃 `verified` 节点；
  - 修改 `user-preferences.md`、`company-glossary.md`，或系统档案里的域名、入口；
  - 把 `draft`、`needs-review` 升级为 `verified`。
- 用户同意更新后，把这次更新当作一个 `memory` 类型任务来登记和收尾：`init --type memory --risk read-only` → 修改文件并同步索引 → `finish --state done --summary "<改了什么>"`。用户当场明确要求“记住……”时同样先登记再修改，便于追溯。
- 写之前先在现有文件中搜索是否已有同一条：有就原地更新，不重复追加。只改相关行，不重写整个文件。
- 节点和系统档案只根据实际页面观察写入：页面还没真正打开、卡在登录页，或某些步骤只是推测、占位、演练内容时，不把猜测的入口、域名、菜单或步骤写成节点，等真实走到那一步再补。
- 一次任务结束后不要把任务经过整段倒进记忆，只留可复用的规则、流程和坑。

## 安全清理

- 不把密码、验证码、Cookie、Token、身份证号、银行卡号、完整客户或工资数据写入任何记忆文件。
- 用户要求删除某条记忆时，删除对应条目并同步 `INDEX.md`；不确定指哪一条时先问清。
- 工作流节点里不保存真实业务数据，只保存字段名、步骤和规则。
