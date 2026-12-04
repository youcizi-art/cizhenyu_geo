# SEO·GEO 工作台使用说明

## 定位

本工作台交付的是 **AI 搜索可见度与获客运营**，不是单纯写 AI 文章。不承诺优化后必然被引用。

## 上手步骤

1. 在磁帧鱼客户端登录 **CMS / CRM**，完成 **Cloudflare** 授权（工作台顶栏可点击状态跳转）。
2. 选择运营项目后打开本工作台。
3. **连接与资料**：填写官网、CMS siteKey、CRM 站点 ID、竞品与可核验事实。
4. **诊断**：跑技术审计 + 初轮 AI 监测，生成机会清单。
5. **问题与 Prompt**：基于关键词库裂变买家问题（`geo-research`）；有则优先读工件 `geo-prompt-db`。
6. **品牌实体与知识**：经 crmmcp 维护 CRM 知识库；实体一致性走 `geo-knowledge`。
7. **内容工厂**：强制注入 KB 证据后再成文；CMS 发布须确认。
8. **AI 监测**：固定 Prompt 复测，保留原始答案与引用（不以传统排名冒充 GEO）。

## 六个 Agent

| Agent | 用途 | 关键工件 tags |
|-------|------|----------------|
| geo-research | Prompt / 意图 / 选题 | geo-prompt-db, geo-intent-map, geo-topic-plan |
| geo-audit | 诊断与技术审计 | geo-diagnosis, geo-opportunity-list, tech-audit-geo |
| geo-knowledge | 实体与知识 | brand-entity, brand-kg, schema-plan |
| geo-content | 可引用内容 | geo-article |
| geo-authority | 第三方提及计划 | authority-plan, third-party-mentions |
| geo-monitor | 监测面板与月报 | geo-monitor-panel, geo-monthly-report |
| m3-keyword-pool-construction | 关键词池（复用） | keyword-pool |

## 依赖工具

| 工具 | 用途 |
|------|------|
| dataforseo / firecrawl / gsc | 研究与监测 |
| crmmcp | 知识库 |
| cmsmcp | 发布 |
