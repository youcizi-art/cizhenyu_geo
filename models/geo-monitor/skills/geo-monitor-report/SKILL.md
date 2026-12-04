---
name: geo-monitor-report
description: 汇总 AI 搜索监测样本为面板与月报
---

# AI 搜索效果监测报告

输入 taskParamsJson 应含样本摘要（prompt、engine、mentioned、recommended、cited、competitors）。

输出：
- monitor_panel.json：提及率/推荐率/引用率/竞品对比/Prompt 覆盖率
- monthly_report.json：本月结论、缺口、下阶段任务

不得用传统 SEO 排名替代 GEO 指标。
