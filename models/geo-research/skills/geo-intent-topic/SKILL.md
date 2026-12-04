---
name: geo-intent-topic
description: 将 Prompt 库归类为搜索意图，并输出 GEO 内容选题规划
---

# 意图分类与选题规划

## 目标
读取 `brandFactsJson` 与 `taskParamsJson`（可含已有 prompts），输出：
1. `outputs/intent_map.json` — 意图分类表
2. `outputs/topic_plan.json` — 内容选题规划（映射到页面类型）

## 意图类别（intent）
- `product_cognition` 产品认知
- `product_selection` 产品选择
- `product_comparison` 产品对比
- `sourcing` 采购需求
- `business_decision` 商业决策
- `technical` 产品技术
- `supplier_eval` 供应商评估

## 输出契约
intent_map.json:
```json
{"summary":"...","intents":[{"intent":"sourcing","label":"采购需求","promptCount":3,"examplePrompts":["..."]}]}
```
topic_plan.json:
```json
{"summary":"...","topics":[{"title":"...","intent":"sourcing","contentType":"buying_guide","targetPrompt":"...","priority":1}]}
```
禁止编造企业未提供的认证/产能。
