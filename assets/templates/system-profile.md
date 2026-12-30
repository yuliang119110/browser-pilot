---
system: example-oa
name: 示例 OA
domains: [oa.example.com, sso.example.com]
entry_url: https://oa.example.com/
login_markers:
  - 域名跳转到 sso.example.com
  - 页面标题含「统一登录」
  - 出现扫码登录或密码输入框
roles: [普通员工]
updated_at: 2026-12-29
---

## 菜单与常用入口

- 财务管理 → 我的报销：报销单列表与查询（节点 `wf-001-expense-query`）。
- 待办中心 → 我的待办：审批与待处理事项。

## 登录与权限

- 登录方式：SSO 扫码或账号密码，由用户本人在浏览器完成。
- 会话过期表现：任意菜单点击后跳回统一登录页。
- 权限差异：普通员工看不到「系统管理」菜单；审批人入口未验证。

## 注意事项

- 只允许在 `domains` 列出的域名内输入数据和操作。
- 导出按钮偶尔被浏览器拦截弹窗，先提示用户允许本站弹窗。
