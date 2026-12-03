# 磁帧鱼外贸 GEO 自动优化平台 (`cizhenyu-geo`)

面向外贸 B2B 独立站的一站式 **GEO（Generative Engine Optimization）智能工作台**，遵循磁帧鱼工具协议 `protocolVersion: 1` 与随包业务模型协议。

## 核心架构特性

- **零外部运行时依赖后端**：基于 Node.js 22+ 原生 `node:sqlite` 与 `node:http`，安装轻量、启动迅速（默认端口 `20210`）。
- **随包无头 AI 业务模型 (`models/geo-automation-engine`)**：安装工具时自动同步至磁帧鱼业务模型库，提供买家多角色提问裂变、引用差距归因、事实锚定内容生成与站点结构化资产定制四大专项 Skill。
- **双模 AI 可见性探测**：既支持选配 OpenRouter / Perplexity 多引擎并发探测，也自动兼容本机 `free-token` 轮换网关与 `DataForSEO` 搜索引用探测。
- **确定性技术审计与质量门禁**：内置 6 维独立站 AI 就绪度扫描器（自动生成 `llms.txt` 与复合 JSON-LD）以及 5 维外贸合规与防幻觉质量门禁（Quality Gate）。
- **Payload CMS 直发与 7 天复测闭环**：通过 Deploy 本机能力桥联动 `cmsmcp` 推送草稿或正式发布刷新缓存，并自动安排周期巡检与发布后效果复测。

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
