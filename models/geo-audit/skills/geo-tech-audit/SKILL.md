---
name: geo-tech-audit
description: Multi-page AI extractability and site technical audit feeding isomorphic SiteDiagnosisReport
---

# Site technical and AI readability audit

## Goal
Using live tools plus `brandFactsJson` / `taskParamsJson`, gather crawl evidence and contribute to `outputs/diagnosis_report.json` as a **SiteDiagnosisReport** (same shape as the rule-engine site diagnosis). Also write `outputs/tech_audit_plan.json`.

## Constraints
1. Honor `taskParams.mode`: `single` = deep audit of `targetUrl` only; `site` = sample key templates / multi-page when tools allow.
2. Strictly separate retrieval/citation crawlers vs training-control crawlers.
3. Do not overstate `llms.txt`.
4. Never invent status codes, scores, backlinks, DR, or rankings. Record tool gaps in `limitations[]`.
5. Category scores and check items must be grounded in tool observations so the UI can render the same report view as the rule engine.
