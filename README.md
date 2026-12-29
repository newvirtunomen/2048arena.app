# 2048 Arena (`v1.1.0 Stable · Build 180`)

Official Web App: https://2048arena.app/  
Developer Site: https://newvirtunom.com/ · Support: `support@newvirtunom.com`  
Android Package ID: `com.newvirtunom.arena2048` (Target SDK: Android 16 / API 36)

> **版本编号规范**：`v<主版本>.<阶段>.<迭代> (Build <单调递增构建号>)` — 当前 **`v1.1.0 (Build 180)`**。

一款零第三方前端构建依赖、纯 Python 标准库 + SQLite WAL 后端、模块化前端（独立 CSS / Web Worker AI / 6 国语言）与双渠道 Android 封装（Direct APK + Google Play AAB）的免费无广告 2048 策略游戏与算法实验室。

## 核心特性
- **25+ 玩法模式**：经典 4×4（纯手打冲榜 / 自由辅助）、冲榜中心、每日同种子挑战、60s/180s 限时冲刺、极速死局、大师多尺寸（3×3 / 5×5 / 6×6）、障碍模式、残局与社区规则工坊（6 项可叠加规则词条 + 一键 Remix），以及 18 大创意玩法（万能百搭、磁力聚合、量子跃迁、幸运金块、连锁充能、引力黑洞、24 遗物肉鸽、12 大战术道具、迷雾盲棋、狂热连击、镜像反转、冰霜裂变、双棋盘、动态重力、组合目标、1v1 人机/真人联机对战、斐波那契、3D 立体棋盘）。
- **全模式确定性出块种子 & `SEQ-` 序列排种**：每局自动绑定 `Mulberry32` 确定性种子（局内胶囊查看历史出块 + 一键「原种子重开」），种子工坊支持自定义前 64 步出块顺序编码（`SEQ-...`）与打包当前对局出块，精准复现至撤销、6 槽本地存档、云存档与 AI 同种跑分。
- **Web Worker AI 实验室**：Expectimax Master（置换表）、Beam-Expectimax、自定义 5 维 AI DNA（含 Web Worker 2 代遗传进化）、真 UCB1-MCTS、Greedy/Random 同种子对比图与 JSON/CSV 导出，以及 95% Wilson 置信区间残局求解器。
- **现代几何美术与无障碍**：`js/art.js` 程序化无限 `16384+` 纹样（WCAG AAA 对比度）、Okabe-Ito 色盲辅助、高对比度与 0ms 无动画模式，完整 **6 国语言（670 词条 × 6 语言，0 缺失）**。
- **安全与 Google Play 合规**：PBKDF2-SHA256（120,000 次迭代）、可撤销会话令牌、8 位恢复码、防 IP 伪造限流、严格 CSP/HSTS、云存档并发冲突检测（HTTP 409）、UGC 举报/拉黑/审核、离线法律文档阅读与即时永久账号注销（`https://2048arena.app/privacy#deletion`）。

## 快速启动与测试
```bash
cp .env.example .env
python server.py                      # 打开 http://127.0.0.1:8248/

node tests/test_engine.mjs            # 引擎、AI、i18n、属性测试与 Play 合规单测
python tests/test_server_api.py       # 后端 API、安全、防重放与云存档冲突测试
```

## Android 构建（API 36 · 双渠道）
```bash
python scripts/build_apk.py --flavor direct --debug      # 测试版 Debug APK
python scripts/build_apk.py --flavor direct              # 官网正式签名 APK
python scripts/build_apk.py --flavor playStore --aab     # Google Play 正式签名 AAB
node scripts/generate_store_assets.mjs                   # 生成 10 张 Play 商店素材（手机+平板）
```

## 文档索引
- 架构与版本同步：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 安全与隐私规范：[docs/SECURITY_AND_PRIVACY.md](docs/SECURITY_AND_PRIVACY.md)
- 运维、备份与回滚：[docs/OPERATIONS_AND_ROLLBACK.md](docs/OPERATIONS_AND_ROLLBACK.md)
- Google Play 上架清单：[docs/GOOGLE_PLAY_CHECKLIST.md](docs/GOOGLE_PLAY_CHECKLIST.md)
- 14 天封闭测试计划：[docs/CLOSED_TESTING_PLAN.md](docs/CLOSED_TESTING_PLAN.md)
- 版本更新日志：[CHANGELOG.md](CHANGELOG.md)
