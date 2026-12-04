# 磁帧鱼 SEO·GEO 站上增长工作台 (`cizhenyu-geo`)

面向外贸 B2B 独立站的 **SEO / GEO 一体化运营工作台**（技术 id 仍为 `geo`）。Deploy 提供底座与桥接；**知识真源在 CRM**（chatonline）；**展示内容在 CMS**（payload → Astro 前台）。

## 核心架构特性

- **零外部运行时依赖后端**：基于 Node.js 22+ 原生 `node:sqlite` 与 `node:http`（默认端口 `20210`）；本地只存运行态，不自建知识库正文仓。
- **CRM 知识库打通**：经 `crmmcp` 检索/写入知识文档；成文前注入 KB 证据；权限跟随 CRM 登录账号。
- **CMS 展示发布**：经 `cmsmcp` 写入文章等集合，对齐 `_geo.short_answer`（BLUF）与正文；发布后 revalidate 前台。
- **随包业务模型 (`geo-automation-engine`)**：提问裂变、差距归因、夺位内容、站点结构化 Skill。
- **双模 AI 可见性 + 技术体检 / 质量门禁**：LLM/DataForSEO 探测、llms.txt/Schema 审计、防幻觉门禁与 7 天复测。
- **SEO 监测**：总览可刷新 GSC/词量；与 GEO 同台，不另造 SEO 平台。
- **按项目编排业务模型**：打开工作台必须带运营项目；优先读项目工件（如 `keyword-pool`），缺失时代跑底层模型 `m3-keyword-pool-construction`（日常在本工作台操作，业务模型页为底层/高级入口）。

## 常用开发命令

```bash
# 启动 / 查看状态 / 停止常驻后台服务
npm start
npm run status
npm stop

# 构建前端工作台（ui/ -> public/）
npm run ui:build

# 运行自动化测试套件
npm test
```
