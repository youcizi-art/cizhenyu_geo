---
name: geo-prompt-fanout
description: 外贸 B2B 买家多角色 AI 搜索提问裂变（Persona Query Fan-Out）
---

# 海外买家多角色 AI 提问裂变（Persona Fan-Out）

## 任务目标
读取 `brandFactsJson`（品牌、行业、主营产品、认证资质、出口目标国、竞品）与 `taskParamsJson`（目标国家列表、单次生成数量），模拟真实海外 B2B 买家在 ChatGPT / Perplexity / Google AI Overviews 中的**自然对话式无品牌搜索词（Non-Branded High-Intent Prompts）**，输出至 `outputs/prompts_fanout.json`。

## 角色与决策阶段规范
1. **买家角色（`persona`）必须覆盖**：
   - `procurement`：海外采购总监 / 供应链经理（关注 MOQ、交期、离岸价格区间、工厂验厂资质、替代供应商推荐）
   - `engineer`：研发 / 质量工程师（关注技术参数对比、ISO/CE/UL/RoHS 合规认证、工况寿命、选型标准）
   - `distributor`：区域进口批发商 / OEM 贴牌商（关注 OEM/ODM 定制能力、区域独家代理、包装定制与售后备件）
2. **决策阶段（`stage`）**：
   - `discovery`（品类探索与行业标准）
   - `comparison`（供应商横评与参数选型）
   - `shortlist`（资质核验与询盘前短名单筛选）
3. **语言要求**：
   - 提问词 `promptText` 必须使用地道的目标市场采购英文（或目标国商务语言），**严禁把客户自身品牌名塞进无品牌拉新提问词中**（除非明确标记为 `stage: "brand_audit"` 的品牌口碑核查题，占比不超过 15%）。

## 输出契约
必须写入合法的 UTF-8 JSON 到 `outputs/prompts_fanout.json`，严格符合 `templates/prompts_fanout.schema.json`：
```json
{
  "strategySummary": "简述本次针对哪些出口国与产品线完成了提问矩阵布局（中文）",
  "prompts": [
    {
      "promptText": "Who are the most reliable ISO 9001 certified CNC machining suppliers for aerospace aluminum parts shipping to Germany?",
      "persona": "procurement",
      "stage": "shortlist",
      "country": "DE",
      "tags": ["CNC Machining", "ISO 9001"]
    }
  ]
}
```
