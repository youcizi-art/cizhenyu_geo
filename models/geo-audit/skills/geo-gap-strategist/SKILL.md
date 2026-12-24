---
name: geo-gap-strategist
description: GEO visibility gap attribution and diagnosis report generation matching rule-engine report shapes
---

# GEO gap strategist + isomorphic diagnosis report

## Goal
Using `brandFactsJson` and `taskParamsJson`, run live tools and write `outputs/diagnosis_report.json` in the **same JSON shape** as the workbench rule-engine reports:

- When `taskParams.diagnosisKind === "site"` (or mode is single/site without daily): output a **SiteDiagnosisReport** (`totalScore`, `grade`, `categories[]`, `recommendations[]`, `evidence` object, `strengths`, `gaps`, `funnel`, `risks`, …).
- When `taskParams.diagnosisKind === "daily"`: output a **DailyDiagnosisReport** (`summary`, `kpis`, `alerts`, `sources[]`) for the requested `days` window (7 or 28).

Also write `outputs/gap_plan.json` when useful for opportunity actions.

## Hard constraints from taskParams
1. Honor `mode` (`single` | `site`) for site diagnosis.
2. Honor `days` (`7` | `28`) and `includePaidDfs` for daily diagnosis.
3. Never invent crawl results, metrics, backlinks, DR, or rankings without tool evidence.
4. Mark unavailable tools/sources honestly (`unconfigured` / `limitations[]`). Do not claim cross-LLM Q&A visibility (AEO).

## SiteDiagnosisReport contract (diagnosis_report.json)
```json
{
  "mode": "single",
  "targetUrl": "https://example.com",
  "hostname": "example.com",
  "totalScore": 72,
  "grade": { "code": "B", "label": "良好", "tone": "info", "verdict": "…" },
  "priorityAction": "…",
  "strengths": ["…"],
  "gaps": ["…"],
  "funnel": [{ "key": "…", "label": "…", "score": 70, "desc": "…" }],
  "risks": [{ "key": "…", "name": "…", "score": 40, "level": "medium", "topIssue": "…" }],
  "categories": [
    {
      "key": "crawl",
      "name": "可抓取性",
      "enName": "Crawlability",
      "weight": 1,
      "score": 80,
      "passCount": 3,
      "warnCount": 1,
      "failCount": 0,
      "items": [
        { "key": "robots", "label": "robots.txt", "status": "pass", "value": "200", "score": 100, "tip": "…", "priority": "P2" }
      ]
    }
  ],
  "recommendations": [
    { "priority": "P0", "category": "…", "categoryKey": "…", "itemKey": "…", "title": "…", "action": "…", "status": "fail" }
  ],
  "evidence": {
    "targetUrl": "https://example.com",
    "finalUrl": "https://example.com/",
    "statusCode": 200,
    "ttfbMs": 120,
    "htmlSizeKb": 80,
    "effectiveWords": 900,
    "title": "…",
    "description": "…",
    "h1": "…",
    "htmlLang": "en",
    "schemaTypes": ["Organization"],
    "robotsFound": true,
    "sitemapFound": true,
    "llmsFound": false,
    "ogImage": "",
    "imgCount": 4,
    "tableCount": 1,
    "listCount": 6
  },
  "limitations": ["optional honest gaps"]
}
```

## DailyDiagnosisReport contract (diagnosis_report.json)
```json
{
  "siteUrl": "https://example.com",
  "days": 7,
  "summary": { "redCount": 1, "yellowCount": 2, "greenCount": 1, "connectedCount": 3, "totalSources": 7 },
  "kpis": [{ "key": "clicks", "label": "GSC clicks", "value": "120", "sub": "vs prior 7d" }],
  "alerts": [
    { "level": "red", "module": "GSC", "title": "…", "detail": "…", "actionLabel": "", "actionTab": "" }
  ],
  "sources": [
    { "id": "gsc", "name": "Google Search Console", "status": "ok", "summary": "…", "data": null }
  ],
  "limitations": []
}
```

## gap_plan.json
Match `templates/gap_plan.schema.json` (`diagnosisSummary`, `actions[]`).
