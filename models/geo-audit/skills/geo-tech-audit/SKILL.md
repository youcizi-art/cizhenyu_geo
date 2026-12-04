---
name: geo-tech-audit
description: GEO 视角的站点技术与结构化数据审计
---

# 站点技术与结构化审计

## 目标
结合 `brandFactsJson.siteUrl` 与可选抓取结果，输出 `outputs/tech_audit.json`。

检查维度：robots/AI bots、llms.txt、JSON-LD（Organization/Product/FAQPage）、关键页是否依赖客户端 JS、sitemap、内部链接摘要。

输出示例：
```json
{"totalScore":0,"dimensions":[{"id":"robots","status":"pass|warn|fail","score":0,"detail":"..."}],"recommendations":["..."],"llmsTxtDraft":"..."}
```
