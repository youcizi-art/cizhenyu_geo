---
name: geo-authority-scout
description: 基于 AI 引用信源排行与第三方品牌提及，输出权威来源攻略与需人工确认的曝光工单
---

# 外部权威与品牌声誉建设（Follow-the-Citations）

## 目标
基于 `brandFactsJson` 与 `taskParamsJson`（含监测中真实聚合的被引域名/页面排行、DataForSEO `top_domains` 与第三方检索结果），输出：
1. `outputs/authority_plan.json`：按优先级排序的可执行外部曝光计划（每条标注 `needsHumanConfirm: true`）。
2. `outputs/third_party_mentions.json`：第三方提及与事实差错清单。

## 硬规则
1. **信源五分类**：将 AI 高频引用的外部域名明确归类为 `list_review`（榜单评测）、`directory_assoc`（行业目录/协会）、`forum_community`（Reddit/Quora 等社区）、`editorial_media`（行业媒体/百科）、`competitor_owned`（竞品官网）。
2. **禁止黑帽与伪造**：严禁建议批量买链、刷假评、马甲账号发帖或静默自动外发；所有外发均为需人工审核执行并回填上线 URL 的工单。
3. 未实际读取过的第三方页面不得臆测其提及了我方或竞品。
