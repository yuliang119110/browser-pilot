---
id: wf-001-expense-query
system: example-oa
title: 查询本月报销单并汇总
type: read-only          # read-only | draft | write-needs-confirm
status: draft            # draft | verified | needs-review
triggers: [查报销, 本月报销明细]
entry_url: https://oa.example.com/expense/list
inputs:
  - name: month
    desc: 查询月份（YYYY-MM），默认本月
risk_level: low          # low | medium | high
last_verified: 2026-12-29
times_used: 0
---

## 前置条件与登录特征

- 浏览器已登录 OA；若跳到 `sso.example.com` 登录页或右上角没有姓名头像，先请用户手动登录。
- 只允许在系统档案记录的域名内操作。

## 标准步骤

1. **进入报销列表**：打开 `entry_url`，或点击左侧菜单「财务管理」→「我的报销」。
   - 成功标志：页面出现表头「单号 / 事由 / 金额 / 状态」。
2. **筛选月份**：在顶部「申请月份」选择 `{month}`，点击「查询」。
   - 成功标志：列表刷新，总条数变化或出现对应月份记录；日期选择后等 1~2 秒再点查询。
3. **读取并汇总**：读取单号、事由、金额、状态，计算合计后按用户偏好格式回复或导出。
   - 成功标志：合计金额与逐行相加一致；导出时文件确实生成。

## 异常与应变线索

- 若「查询」按钮改名为「搜索」或布局调整，按实时无障碍快照中语义相同的元素操作，完成后把本节点标为 `needs-review` 并告知用户。
- 若列表长时间不刷新，先重新读取页面状态，再决定是否重点一次「查询」；仍为空则核对月份和筛选条件。
- 导出无反应时检查是否被浏览器拦截弹窗或下载，仍不行则暂停为 `blocked` 请用户处理。
