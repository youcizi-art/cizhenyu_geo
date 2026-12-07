---
name: geo-tech-audit
description: 多页 AI 可抽取性与站点技术审计（区分检索爬虫与训练爬虫、JS 遮蔽、Schema 与正文一致性）
---

# 站点技术与 AI 可读性审计

## 目标
基于 `brandFactsJson` 与 `taskParamsJson` 中的站点抓取摘要、robots 矩阵、CMS 页面清单与 GSC/Bing 数据，输出 `outputs/tech_audit_plan.json`。

## 审计硬规则
1. **严格区分两类爬虫**：
   - 检索/引用爬虫（`OAI-SearchBot`、`ChatGPT-User`、`PerplexityBot`、`Claude-SearchBot`、`Googlebot`、`Bingbot`）：拦截会直接阻断 AI 搜索引用，列为 P0 阻断项。
   - 训练控制爬虫（`GPTBot`、`Google-Extended`、`ClaudeBot`）：仅影响模型训练授权，不直接决定实时搜索引用，客观说明其影响即可。
2. **禁止夸大 `llms.txt`**：`llms.txt` 仅作为辅助导航目录，不得宣称其决定 AI 收录或排名。
3. **页面级 AI 可抽取性**：检查首页、About 页、主力产品页与核心文章页是否存在客户端 JS 遮蔽、缺失首屏核心结论（BLUF）、缺失量化参数表或 JSON-LD 与可见正文矛盾。
4. 禁止编造未观测到的状态码或抓取结果，无数据时明确标注 `UNKNOWN`。
