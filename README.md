# SEO·GEO 站上增长工作台

企业在 ChatGPT / Perplexity / AI Overviews / Gemini / Claude 等 **AI 搜索生态**中的品牌可见度建设与获客运营台。

**不是** AI 文章生成器，也不是「加 AI 关键词 / 求收录」。SEO 管抓取·索引·排名；GEO 管进答案、成可信来源、拿询盘。

## 架构

- **工作台（本仓库）**：按项目编排，交付面为 8 大模块（诊断→Prompt→实体→技术→内容→权威→监测→迭代）。
- **6 个 GEO Agent（随包业务模型）**：`geo-research` / `geo-audit` / `geo-knowledge` / `geo-content` / `geo-authority` / `geo-monitor`。
- **Deploy 底座**：项目硬上下文、工件池、`/v1/orchestration/*`、MCP、CMS/CRM/CF 鉴权开窗。
- **知识真源**：CRM KB；**官网展示**：CMS。本地 SQLite 仅存运行态与监测样本索引。

旧单体 `geo-automation-engine` 已拆分，不再作为工作台硬依赖。

## 运行

- 默认端口 `20210`（`manage.mjs`）
- 打开须带 `?projectId=`（Deploy 工作台壳注入）
- 依赖工具：`dataforseo`、`firecrawl`、`cmsmcp`、`crmmcp`、`gsc`

## 开发

```bash
npm test
npm run ui:build
```
