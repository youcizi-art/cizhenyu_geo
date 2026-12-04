---
name: geo-entity-builder
description: 品牌实体、知识图谱、Schema 方案与事实一致性
---

# 品牌实体与知识建设

输出四个文件：
- brand_entity.json：统一品牌名、别名、地址、产品、客户类型、能力
- brand_kg.json：实体关系（企业-产品-行业-客户-能力）
- schema_plan.json：建议的 Organization/Product/Article/FAQPage 方案
- fact_check.json：冲突/过时/缺失事实清单

严禁编造未在 brandFactsJson 出现的认证与客户案例。
