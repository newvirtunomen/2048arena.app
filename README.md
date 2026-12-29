# 2048 Arena (`v2.0.0 — Arena Evolution · Build 200`)

Official Web App: https://2048arena.app/  
Developer Site: https://newvirtunom.com/ · Support: `support@newvirtunom.com`  
Android Package ID: `com.newvirtunom.arena2048` (Target SDK: Android 16 / API 36)

> **单一版本源**：[version.json](version.json) (`v2.0.0 · Build 200 — Arena Evolution`)，通过 `node scripts/sync_version.mjs --check` 自动校验 Web / PWA / Android / Chrome Extension / Server 全平台版本一致性。

一款免费、无广告、轻量化、隐私友好的全栈 2048 综合策略平台——集休闲玩法、专业竞技、WebAssembly + SIMD 人工智能、12 万局强化学习研究、策略学院、无代码创意工坊与跨平台离线体验于一体。

## 六大核心产品模块
1. **Home（首页）**：智能继续游戏、一键经典与每日挑战、当前赛季与 8 段位概览、基于本地隐私历史的模式推荐、最近游玩与新手 3 步交互指引。
2. **Play（游戏中心 · 7 大分类 33+ 玩法）**：`Classic`、`Speed`、`Strategy`、`Adventure`、`Puzzle`、`Custom`、`Multiplayer`，支持收藏、最近游玩、全文搜索、分类筛选与模式横向对比。
3. **Arena（竞技场 2.0）**：**8 段位 Glicko-2 天梯**（Bronze → Silver → Gold → Platinum → Diamond → Master → Grandmaster → Legend，含定级赛、评级历史与赛季软重置）、配置化杯赛（Daily Cup / Weekly Championship / Monthly Tournament）、**异步同种子幽灵对决**（非剧透进度里程碑 + 自动结算 + 一键再战）、1v1 实时对战、BO3/BO5 系列赛、延时观战、服务端确定性回放校验（`POST /api/replay/verify`）、比赛令牌 TTL 与人工申诉复核。
4. **Academy（策略学院 2.0）**：12 节互动课程（含 AI 演示）、20 关全验证残局库（含 4 关 BFS 严格最优解与每日残局）、12 项专项训练、**5 章节 20 关单人战役（Campaign）**、**限时/限命残局连闯（Puzzle Rush + 独立排行榜）** 与自适应学习计划。
5. **Lab（AI 实验室 2.0）**：**4 级性能档**（`Eco / Balanced / Performance / Research`，按设备自动适配）、真实 **WebAssembly (`arena_engine.wasm`, 32.63M NPS) + SIMD v128 (`arena_simd.wasm`)** 引擎、实时 **AI 教练 2.0**（4 方向预期盘面、短期/长期价值对比、显式认识论声明与赛后弱点报告）、**12 万局 N-Tuple 强化学习平台**（内置 359.8 KB `Standard-6x4-TC-120k` 100% 2048 / 70% 4096；按需无损加载 3.32 MB `Pro-5Tuple-TC-120k` 87% 4096 / 23% 8192）、公平独立预算 AI 锦标赛（CSV/JSON 导出）与 AI DNA 2.0。
6. **Workshop（创意工坊 2.0）**：无代码声明式规则编辑器（零任意用户脚本）、点击摆块**残局编辑器**（BFS 严格证明 vs AI 蒙特卡洛估计明确标注）与统一社区内容 Hub（10 类内容检索、版本、Remix 溯源、举报与拉黑）。

## 核心基础设施亮点
- **全功能回放 2.0 (`js/replay_studio.js`)**：支持 `0.25× / 0.5× / 1× / 2× / 4× / 8×` 播放、拖动进度条、关键事件跳转、SVG 得分曲线、操作方向分布、逐帧 AI 推荐对比、任意步分叉练习、分享编码与服务端回放校验。
- **数据中心 2.0 & 统一账户中心**：无限 IndexedDB 生涯记录（严格隔离 `manual / ranked / assist / ai / sandbox`）、纯无障碍 SVG 趋势/分布图与可解释公式能力指标、通知中心、隐私可见性、活跃设备会话管理、游客数据无损迁移、离线变更队列（`offline_queue`）与云存档冲突可视化对比器。
- **安全、国际化与运维**：完整 **6 国语言（825 词条 × 6 语言 = 4,950 条，0 缺失）**、PBKDF2-SHA256、CSP (`'wasm-unsafe-eval'`)、沙盒防污染校验、SQLite 显式迁移 `v1–v6`、D1/D7/D30 真实留存（严格剔除 Bot 与测试数据）与零重启热开关 `Feature Flags`。

## 快速启动与测试
```bash
cp .env.example .env
python server.py                          # 启动本地服务 http://127.0.0.1:8248/

node scripts/sync_version.mjs --check     # 单一版本源一致性校验
node tests/test_engine.mjs                # 52 项引擎、WASM/SIMD、AI、i18n 与架构测试
python tests/test_server_api.py           # 67 项后端 API、安全、回放验证、竞技与迁移测试
node scripts/build_wasm_engine.mjs        # 重新编译并校验 WASM + SIMD 二进制
node scripts/train_ntuple_100k.mjs        # 12 核离线训练 12 万局 N-Tuple 检查点
```

## Android 构建（API 36 · 双渠道）
```bash
python scripts/build_apk.py --flavor direct --debug      # 测试版 Debug APK
python scripts/build_apk.py --flavor direct              # 官网正式签名 APK
python scripts/build_apk.py --flavor playStore --aab     # Google Play 正式签名 AAB
```

## 文档索引
- 技术架构与模块边界：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- v2.0.0 API 文档：[docs/API_V2.md](docs/API_V2.md)
- 安全与隐私规范：[docs/SECURITY_AND_PRIVACY.md](docs/SECURITY_AND_PRIVACY.md)
- 运维、备份与回滚指南：[docs/OPERATIONS_AND_ROLLBACK.md](docs/OPERATIONS_AND_ROLLBACK.md)
- v2.0.0 发布说明：[docs/RELEASE_NOTES_V2.md](docs/RELEASE_NOTES_V2.md)
- 完整变更日志：[CHANGELOG.md](CHANGELOG.md)
