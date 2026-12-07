---
name: geo-monitor-report
description: 基于固定 Prompt 集多引擎采样样本生成可复核的 GEO 监测面板与客户月报
---

# AI 搜索效果监测与月报叙事

## 目标
读取 `taskParamsJson` 中由确定性引擎计算锁定的 8 维指标、分通道对比、周环比、竞品份额、SEO×GEO 四象限数据与已发布内容复测对比，输出：
- `outputs/monitor_panel.json`：监测面板结构化摘要。
- `outputs/monthly_report.json`：执行摘要、核心进展（wins）、优先缺口（gaps）与下阶段按 Agent 分工的任务清单（nextTasks）。

## 硬规则
1. **不得篡改引擎锁定的数字**，也不得用传统 SEO 排名冒充 AI 引用率。
2. 失败/超时样本不计入有效分母；样本量不足时明确提示统计稳定性限制。
3. 严禁出现“保证 AI 推荐”或“承诺排名第一”等表述，策略建议统一标注为 `INFERENCE`。
