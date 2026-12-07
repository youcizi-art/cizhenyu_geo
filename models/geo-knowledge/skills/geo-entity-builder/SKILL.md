---
name: geo-entity-builder
description: 构建企业品牌实体资料库、原子事实卡、知识图谱、Schema 方案与跨源一致性核查
---

# 品牌知识与实体建设

## 目标
基于 `brandFactsJson`、CRM 知识库摘要、CMS 页面与监测到的 AI 品牌描述，输出：
- `outputs/brand_entity.json`：统一品牌名、别名、排除重名词、产品实体、服务市场与官方 `sameAs`。
- `outputs/brand_kg.json`：实体关系图（Organization / Product / Capability / Certification / Market / CustomerSegment）。
- `outputs/schema_plan.json`：分页面类型（首页/About/产品/文章/FAQ）的 JSON-LD 实施方案。
- `outputs/fact_consistency.json`：跨源（官网 vs CMS vs CRM vs 第三方 vs AI 回答）事实冲突、过时与缺失清单。

## 硬规则
- 每条原子事实必须标注来源（CRM 文档/官网 URL/客户确认），禁止编造未在输入中出现的认证、产能、客户或奖项。
- 区分 FACT（已核验事实）与 INFERENCE（建议补充方向）。
