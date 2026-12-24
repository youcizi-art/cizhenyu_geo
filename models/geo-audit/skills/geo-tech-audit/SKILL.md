---
name: geo-tech-audit
description: Multi-page AI extractability and site technical audit (search vs training crawlers, JS cloaking, Schema vs body consistency)
---

# Site technical and AI readability audit

## Goal
Using `brandFactsJson` and `taskParamsJson` (site crawl summaries, robots matrix, CMS page list, GSC/Bing signals), produce `outputs/tech_audit_plan.json` with live tool evidence only.

## Hard rules
1. **Strictly separate two crawler classes**:
   - Retrieval/citation crawlers (`OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, `Claude-SearchBot`, `Googlebot`, `Bingbot`): blocking them directly blocks AI search citations — mark as P0 blockers.
   - Training-control crawlers (`GPTBot`, `Google-Extended`, `ClaudeBot`): affect training authorization only; describe impact objectively without claiming they control live search citations.
2. **Do not overstate `llms.txt`**: treat it as an optional navigation aid; never claim it alone determines AI indexing or ranking.
3. **Page-level AI extractability**: check homepage, About, primary product pages, and core articles for client-side JS cloaking, missing above-the-fold BLUF, missing quantitative tables, or JSON-LD contradicting visible copy.
4. **No fabrication**: never invent status codes, crawl results, scores, backlinks, DR, or rankings. If data is missing, mark `UNKNOWN` and list the gap in `limitations` / notes.
5. Prefer live tools (`firecrawl`, `gsc`, `dataforseo`, `crawl4ai`) over assumptions. Record each tool call outcome as evidence when feeding the companion diagnosis report.
