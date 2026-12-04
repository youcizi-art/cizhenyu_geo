# SEO·GEO 站上增长工作台 — 配置与使用指南

欢迎使用**磁帧鱼 SEO·GEO 站上增长工作台**（技术 id：`geo`）。Deploy 提供底座与桥接；**知识真源在 CRM**；**展示内容在 CMS → 前台站点**。

## 一、快速上手闭环

1. **Deploy 登录**：打开磁帧鱼客户端，登录 **CMS** 与 **CRM**；确保工具箱已安装 `cmsmcp`、`crmmcp`、`dataforseo`、`firecrawl`。
2. **从工作台按项目打开**：在 Ops「工作台」先选运营项目，再打开本工具（无项目不可打开）。
3. **连接与资料**：填写官网、CMS siteKey；填写 **CRM 站点 ID（site_id）**（知识库按站点隔离）。
4. **关键词库**：总览「获取关键词库」走 Deploy 通用编排（`/v1/orchestration/ensure-artifact`，tag=`keyword-pool`）；没有工件时由 Manifest `modelBindings` 指定的 `m3-keyword-pool-construction` 代跑。日常在本工作台操作，业务模型页为底层/高级入口。
5. **知识库**：在「知识库」页检索/写入文档（经 crmmcp 直达 CRM）。权限跟随当前 CRM 登录账号，工作台不做额外拦权。
6. **客户问题与 AI 可见性**：裂变买家提问（可注入词库种子）→ 检测品牌是否被 AI 引用。
7. **内容任务**：针对缺口生成双优文案（成文前注入 KB 证据）→ 质量门禁 → 经 cmsmcp 写入 CMS（含 `_geo.short_answer`）→ revalidate 前台；7 天后复测。
8. **SEO 监测**：总览刷新 GSC Top 查询/页面 + DataForSEO 词量；可将 GSC 词导入问题库；追踪页可生成 30/60 天夺位计划。
9. **发布可选**：正式发布时可勾选「CMS→CRM 知识库同步」。

## 二、依赖说明

| 依赖 | 作用 |
|------|------|
| Deploy bridge | 项目、业务模型、MCP 中转（`capabilities.bizModels`） |
| m3-keyword-pool-construction | 底层关键词池建设 → 项目工件 `keyword-pool` |
| crmmcp | 知识库 search / documents_save / sync_from_cms |
| cmsmcp | 草稿/发布/revalidate |
| gsc | Search Console 查询词与页面 |
| dataforseo / firecrawl | 词量、SERP 引用与网页抓取 |
| geo-automation-engine | 随包业务模型 Skill |

## 三、常用命令

```bash
npm start
npm run status
npm stop
npm run ui:build
npm test
```
