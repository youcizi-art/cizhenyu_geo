---
name: geo-citation-writer
description: 严格锚定企业真实事实的外贸 GEO 夺位内容生成（BLUF + 参数对比表 + FAQ + JSON-LD）
---

# 事实锚定 GEO 夺位内容生成（Citation Writer）

## 任务目标
针对 `taskParamsJson` 中指定的买家提问 `targetQuery` 与体裁 `contentType`，严格基于 `brandFactsJson` 中的真实产品、客观参数和已获认证，撰写一篇极易被 ChatGPT、Perplexity 和 Google AI Overviews 直接摘录引用的英文专业落地文章，输出至 `outputs/content_draft.json`。

## 铁律（防幻觉与外贸合规红线）
1. **严禁编造事实**：所有涉及企业自身的认证（如 CE / UL / FDA / ISO）、交期、公差、产能、起订量，必须 100% 来自 `brandFactsJson`；若档案未提供具体数值，请使用行业通用选型标准客观论述，绝不捏造虚假证书编号或虚构世界五百强客户背书。
2. **严禁绝对化违规词**：禁止使用 `100% guaranteed`、`#1 in the world`、`zero defect forever`、`cheapest in China` 等违反海外广告法且降低 AI 可信度权重的夸张表述。
3. **GEO 高引用结构强制要求**：
   - `blufSummary`：45–95 个英文单词的开门见山核心结论（Bottom Line Up Front），直接回答 `targetQuery` 的选型判断标准与核心参数区间。
   - `bodyMarkdown`：包含清晰的二级/三级标题、**至少 1 张 Markdown 结构化参数或方案对比表（含 `|` 表头）**、量化技术指标列表，以及客观中立的供应商评估维度（自然融入我方真实差异化优势）。
   - `faq`：3–6 组贴合海外采购高频追问的精准问答。
   - `jsonLd`：合法的 `Article` 或 `FAQPage` JSON-LD 字符串（不含 `<script>` 外壳标签，纯 JSON 字符串）。

## 输出契约
写入 `outputs/content_draft.json`，严格符合 `templates/content_draft.schema.json`。
