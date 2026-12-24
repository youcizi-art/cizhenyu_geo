---
name: geo-gap-strategist
description: GEO visibility gap attribution and 30/60-day capture action planning
---

# GEO citation gap attribution and capture plan (Gap Strategist)

## Goal
Combine `brandFactsJson` with `taskParamsJson` (visibility probes, competitor citation URLs, optional prior rule-engine summary). Explain why AI engines cite competitors or third-party directories, and write a concrete 30/60-day action list to `outputs/gap_plan.json`. Also produce `outputs/diagnosis_report.json` when this step is enabled.

## Analysis dimensions
1. **Structural extractability gap**: missing BLUF (≈60-word opening answer), quantitative comparison tables, or standard FAQ Schema?
2. **High-intent format gap**: missing `comparison_guide`, `spec_checklist`, or `application_case` for buyer selection / supplier queries?
3. **Third-party endorsement gap**: which industry directories or review pages are repeatedly cited as sources?

## Hard rules
1. Never invent backlinks, DR, rankings, or crawl outcomes without tool evidence.
2. If DataForSEO / GSC / Firecrawl is unavailable, say so in `limitations[]` — do not fabricate numbers.
3. Scope is on-site SEO/GEO technical readiness and content/citation gaps. Do **not** claim cross-LLM Q&A visibility (AEO).
4. Prefer English for agent-facing fields in JSON keys and instruction text; brand names in business data may remain as-is.

## Output contracts

### `outputs/gap_plan.json` (must match `templates/gap_plan.schema.json`)
```json
{
  "diagnosisSummary": "Core gap diagnosis (concise)",
  "actions": [
    {
      "priority": "P0",
      "title": "Action title",
      "targetQuery": "Buyer query in English when applicable",
      "recommendedType": "comparison_guide",
      "rationale": "Why this action improves AI citation likelihood"
    }
  ]
}
```

### `outputs/diagnosis_report.json` (required fields)
```json
{
  "summary": "Executive summary grounded in tool evidence",
  "evidence": [
    { "tool": "firecrawl", "action": "scrape", "urlOrQuery": "https://example.com", "finding": "Observed fact" }
  ],
  "issues": [
    {
      "priority": "P0",
      "category": "crawlability",
      "title": "Issue title",
      "evidenceRef": "evidence[0]",
      "action": "Concrete fix"
    }
  ],
  "recommendations": ["Prioritized next steps"],
  "limitations": ["Missing tools, auth failures, or pages not fetched"]
}
```

Missing `summary`, `evidence`, `issues`, `recommendations`, or `limitations` is a failed run. Empty `evidence` is not allowed when tools were available; if no tool succeeded, explain that only in `limitations` and still fail honestly rather than inventing findings.
