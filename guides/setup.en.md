# SEO·GEO Site Growth Workbench — Setup

The **Cizhenyu SEO·GEO workbench** (tool id: `geo`) runs on Deploy’s bridge. **Knowledge lives in CRM**; **customer-facing content lives in CMS → frontend**.

## Quick workflow

1. Sign in to **CMS** and **CRM** in Deploy; install `cmsmcp`, `crmmcp`, `dataforseo`, `firecrawl`.
2. Set CMS `siteKey` and CRM knowledge `site_id` under Connections.
3. Use **Knowledge** to search/save documents via `crmmcp` (permissions follow the CRM login; no extra ACL in the workbench).
4. Build buyer questions → run AI visibility checks.
5. Generate dual SEO/GEO drafts (KB evidence injected) → quality gate → publish via `cmsmcp` (`_geo.short_answer` + body) → revalidate → 7-day recheck.
6. SEO analytics UI is a **placeholder** this phase (GSC/volume next).

## Commands

```bash
npm start
npm run status
npm stop
npm run ui:build
npm test
```
