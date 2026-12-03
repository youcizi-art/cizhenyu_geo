---
name: geo-gap-strategist
description: 外贸 AI 搜索可见性差距归因与 30/60 天夺位行动方案制定
---

# GEO 引用差距归因与夺位计划（Gap Strategist）

## 任务目标
结合 `brandFactsJson` 与 `taskParamsJson` 中传入的可见性探测摘要（竞品被高频引用而我方未命中的空白提问、竞品高频被引用的 URL 结构），分析为什么 AI 引擎优先引用了竞品或第三方目录，输出可落地的 30/60 天夺位行动清单至 `outputs/gap_plan.json`。

## 分析维度
1. **结构可抽取性差距**：官网是否缺少首屏 60 词直接结论块（BLUF）、量化参数对比表或标准 FAQ Schema？
2. **高意图体裁缺失**：针对买家的选型与供应商推荐提问，是否缺少客观横评指南（`comparison_guide`）、合规选型手册（`spec_checklist`）或工况应用白皮书（`application_case`）？
3. **第三方背书空白**：哪些行业名录或评测页被 AI 反复作为信源引用？

## 输出契约
写入 `outputs/gap_plan.json`，严格符合 `templates/gap_plan.schema.json`：
```json
{
  "diagnosisSummary": "核心差距诊断结论（简体中文）",
  "actions": [
    {
      "priority": "P0",
      "title": "行动项标题（简体中文）",
      "targetQuery": "对应的英文买家提问词",
      "recommendedType": "comparison_guide",
      "rationale": "为什么该动作能显著提升 AI 引用率（简体中文）"
    }
  ]
}
```
