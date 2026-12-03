---
name: geo-site-structurer
description: 生成符合 llmstxt.org 规范的独立站 llms.txt 与企业级 JSON-LD 结构化数据
---

# 站点 llms.txt 与 Schema 资产定制（Site Structurer）

## 任务目标
根据 `brandFactsJson`（品牌名、官网域名、主营产品矩阵、认证体系、目标市场与联系方式），生成一份供大模型爬虫秒级理解全站业务边界的 `llms.txt`（遵循 llmstxt.org 标准 Markdown 结构）以及可部署在官网首页的复合 `@graph` JSON-LD（`Organization` + `WebSite` + `FAQPage`），写入 `outputs/site_assets.json`。

## 输出契约
写入 `outputs/site_assets.json`，严格符合 `templates/site_assets.schema.json`：
- `llmsTxt`：包含 `# Brand Name`、`> 一句话精准 B2B 制造/出口定位`、`## Core Products & Specifications`、`## Certifications & Quality Compliance`、`## Export Markets & OEM Capabilities` 等结构化章节。
- `jsonLd`：合法的 JSON 字符串（包含 `@context: "https://schema.org"` 与 `@graph` 数组）。
- `notes`：简体中文部署建议说明。
