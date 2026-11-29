# 升达赛事汇 · shengda-saishi-hui

面向郑州升达经贸管理学院学生的校园赛事 / 公共考试**只读目录**：按学院分区与赛事级别浏览 114 条条目，直达官方通知入口。零运行时依赖、离线优先，提供 Web/PWA 与 Capacitor Android debug 包。

> 边界：本站不做在线报名、材料上传、学分认定或证书核验，不搬运全国平台海量赛事，不运营 UGC 社区；是否计入第二课堂 / 双创学分，以学校教务处与学院当年规定为准。

## 目录结构

```
├── data/
│   ├── competitions.json      # 唯一数据源（114 条，规范化 schema）
│   ├── schema.json            # 条目字段与枚举定义
│   └── baseline/              # main 分支原始快照（只读证据，不修改）
├── src/
│   ├── index.html             # 页面壳
│   ├── css/styles.css         # 样式（响应式 + 无障碍）
│   ├── icons/                 # PWA / 启动器 PNG 图标（192 / 512 / maskable）
│   └── js/
│       ├── app.js             # 主控：路由、状态、事件绑定
│       ├── config.js          # 站点配置占位（空串=未配置）
│       ├── core/              # 纯逻辑：rules/filter/status/store/exporter
│       └── views/render.js    # 转义渲染层
├── tools/                     # 基线导入、数据校验、构建、性能与 E2E 实测
├── tests/                     # node:test 单元、完整性与 SW 预缓存测试
├── www/                       # 构建产物（静态站 / PWA 资源）
└── android/                   # Capacitor 8 Android 工程
```

## 环境准备

- **Node.js ≥ 20**：运行测试、校验、构建与全部浏览器脚本（零第三方运行时依赖）。
- **Chromium**（无头）：`npm run e2e`、`perf:browser`、`perf:network` 需要；默认 `/usr/local/bin/chromium`，可用环境变量 `CHROMIUM_BIN` 覆盖。
- **Python 3 + Pillow**：仅开发期重新生成 PNG 图标时需要（`npm run icons`），**不是运行时依赖**，不进入 `www/` 与 APK。安装：`python3 -m pip install -r tools/requirements-dev.txt`。
- CI：`.github/workflows/ci.yml` 设计为 push / PR 时跑 `validate` → `test` → `build` → 无头 Chromium `e2e` → `audit`，性能 / 弱网采样非阻断；**该工作流尚未在真实 GitHub Actions Runner 上运行过**（工作副本未推送远端），已在洁净目录本地模拟跑通，推送后需首跑留绿灯记录。Android 仪器化测试与 release 构建不在流水线内（见下文边界）。

## 快速开始

```bash
npm test          # 单元 + 数据完整性 + SW 预缓存 + 注入 fuzz 测试（75 项）
npm run validate  # 数据集 schema 与基线口径校验
npm run build     # 生成 www/（内联数据集，离线可用）
npm run perf      # Node 侧解析/筛选/排序耗时、产物体积与回归预算实测
npm run perf:browser   # 无头 Chromium 浏览器侧加载/交互/内存采样
npm run perf:network  # 慢 3G 节流冷加载与 SW 二次命中采样
npm run e2e       # 浏览器端到端回归（搜索/筛选/详情/收藏/导入/转义/离线/PWA）
npm run audit     # 可访问性 / 触控目标 / 键盘焦点静态审计（无头 Chromium）
npm run evidence:check  # 核对 artifacts/ 门禁快照与证据清单一致（防陈旧）
npm run icons     # 由 tools/gen-icons.py 重新生成 PNG 图标（需 Pillow）
```

本地预览：在 `www/` 下起任意静态服务器（如 `python3 -m http.server`），经 http:// 访问；ES Module 不支持 `file://` 直开。

## 证据归档与复现入口

- `artifacts/` 目录留存本轮本地门禁快照：`e2e-results.json`（浏览器 E2E）、`a11y-audit.json`（可访问性审计）、`perf-node.json` / `perf-browser.json` / `perf-network.json`（三段性能采样与回归预算），以及清单 `evidence-manifest.json`。该目录不进入 `www/` 与 APK 打包（构建只拷贝 `src/`）。
- `tools/evidence-check.mjs` 按清单交叉核对：数据集 SHA-256 / 体积 / 条目数 / 状态与级别分布、Node 用例数、E2E 通过与失败数、a11y 控件与可聚焦数、三段预算 `passed`、www 体积与文件数；任一硬不一致退出码 1。APK 二进制不随仓库分发，存在时额外核对哈希与体积，缺失时仅告警。
- 复现顺序：`npm run validate` → `npm test` → `npm run build` → `npm run e2e` → `npm run audit` → `npm run perf` / `perf:browser` / `perf:network` → `npm run evidence:check`。洁净目录验证：剔除 `node_modules` / `www` / Android 构建产物 / `.gradle` / `.git` 后 `npm ci`，再依次跑上述命令；**`artifacts/` 目录必须保留**——`evidence:check` 启动即读取其中的清单与门禁快照，排除会导致 ENOENT 退出 1。
- 逐条数据复核台账、实现报告与独立评审件存于对应 Agent 的 artifacts 目录；仓库内清单只记录终态汇总，不替代逐条证据。APK 归档哈希以清单 `apk` 字段为准；打包输入未变时沿用既有 debug 包哈希，不重复构建。

## 数据与核验纪律

- 数据源由 `tools/import-baseline.mjs` 从 `data/baseline/` 原始快照生成；`tests/integrity.test.js` 逐条比对 TSV。
- 每条目带 `link.status`：`ok`（基线已归档官方文件）/ `archive`（官方页面存档）/ `listed`（官方渠道收录）/ `broken`（基线链接不可达）。
- 链接状态以 2026-10-10 基线自报值为底；第五轮（2026-11-29）联网复核了原 15 条 `broken` / 待核实条目，11 条在取得可引用来源后回填 `checkedAt` 与证据，4 条查不到可靠来源、`checkedAt` 仍为 `null` 并保留不可达；第六轮（2026-11-29）对 4 条未决身份条目与 5 条间接来源条目做终核与来源层级归档，身份字段与基线 TSV 锁定，证据冲突记入台账留人工终核。不得把 `broken` / `待核实` 条目标记为可用。
- 级别口径依据《郑州升达经贸管理学院学生参加校外学科、技能竞赛获奖奖励办法》（达院字〔2017〕111 号）第五条；最终获奖级别认定以主办单位文件和获奖证书为准。
- `orgTier`（主办层级：部委 / 省级厅局 / 全国学会 / 行业组织 / 企业 / 校内 / 其他）为主办单位性质的补充归类，仅作参考，不替代获奖级别认定；为空表示基线未归类。

## 功能

- 关键词搜索（多词 AND，匹配名称 / 简称 / 主办单位 / 分区）
- 级别（国家级 / 省级 / 校内 / 行业级 / 待核实）、类型（竞赛 / 考试）、分区、链接状态筛选；名称排序
- 详情：基本信息（含主办层级）、简介、晋级路径（仅有证据条目）、级别判定依据与收录证据、来源与核验状态、截止状态提示
- 本机收藏、备注与跟进状态（想参加 / 准备中 / 已报名 / 已参赛，localStorage，不上传、不要求登录）；支持按跟进状态、「只看有备注」筛选；目录导出 JSON / CSV
- 收藏备份导入提供两种明确语义：
  - **合并导入**（默认）：保留本机已有收藏、备注与状态，仅补充备份中缺失的条目，本机已有值不被覆盖；
  - **覆盖导入**：用备份替换本机全部收藏、备注与状态，执行前需**两次确认**，任一取消即中止、本机数据不动；备份含未知 id / 非法类型条目或不是合法 JSON 时，UI 在弹确认窗前即中止导入，不执行替换（防误清）。
- 空态、加载失败态、非法路由回退；响应式布局；焦点可见、aria 标签、跳转链接、减弱动画适配
- PWA：manifest（192 / 512 PNG + maskable + SVG）+ Service Worker 预缓存应用壳、全部本地核心模块、数据集与图标；断网可重载应用壳

## Android

- Capacitor 8.6.3，`webDir = www`；debug 包产物与证据见 `docs/` 与 artifacts。
- `android:allowBackup="false"`、`fullBackupContent="false"`，不通过 adb backup 带出 WebView 本机收藏 / 备注。
- 本环境未安装模拟器系统镜像、无真机连接；**只验证构建成功、资源打包完整、调试签名通过与 androidTest 源集编译，不声称实机安装/运行**。
- 应用逻辑全部位于 JS（由 Node 单测 / fuzz 与浏览器 E2E 覆盖）；Android 侧 `MainActivity` 仅承载 WebView，无 JVM 业务逻辑可测，故未保留无意义的 JVM 算术桩单测。
- Release 签名未配置，**不创建发布 keystore**，未验证 `assembleRelease` / AAB。

## 安全与隐私

- 所有进入页面的数据字段经 `escapeHtml` 转义；外链仅允许 http/https；`rel="noopener noreferrer nofollow"`；`tests/fuzz.test.js` 覆盖 XSS 语料、畸形 JSON、非法类型与超长查询串的转义 / 不抛错 / 不写入非法条目。
- CSP：`default-src 'self'`、`script-src 'self'`、`style-src 'self'`（内联脚本与内联样式均已外置，未保留 `unsafe-inline`），无第三方 CDN / 字体 / 统计脚本。
- 不采集个人信息，不存密钥；收藏、备注与跟进状态仅在本机 localStorage，**明文存储、未加密**：任何能访问本机浏览器 / 设备的人都可读取，请勿在备注里写身份证号、手机号、账号密码等敏感信息；清除浏览器数据即丢失，跨设备只能靠手动导出 / 导入 JSON 备份。

## 已知限制

- 基线数据不含具体报名日期，应用不提供倒计时（避免延期误导），截止时间一律引导至官方通知。
- 联网复核后仍有 4 条 `broken` 与 3 条 `待核实` 条目需后续人工核实；复用同一门户域名的链接未逐条展开到具体通知页；第六轮留档 4 条主办 / 级别口径冲突待人工终核。
- 跟进状态只是个人标记，本站不登记报名动作、不设截止提醒；收藏 / 备注 / 状态清除浏览器数据即丢失，跨设备需手动导入备份。

## 故障排查

- **导入备份被中止**：备份含目录之外的赛事 id、非文字备注或非法状态值时，覆盖导入在任何确认窗前中止，本机收藏 / 备注 / 状态不改动；请确认 JSON 由本站「导出收藏备份」生成。
- **本机收藏 / 备注 / 状态丢失**：这些数据只在本机存储，清浏览器数据、卸载应用或换浏览器后删除；只能从之前导出的 JSON 备份手动恢复。
- **页面空白 / 数据加载失败**：先重新加载；持续出现则清除本站站点数据后联网重开。
- **离线打不开**：需首次联网打开一次激活 Service Worker 预缓存；之后断网可重载应用壳与目录。
- **存储配额不足**：浏览器本地存储受限时本机标记可能保存失败，浏览目录不受影响；页面底部会显示非阻断的「本机保存失败」状态提示（`role="status"` / `aria-live="polite"`），说明未保存风险与恢复方式，释放存储后点「重试保存」，探针写入成功即消除；重要条目先导出 JSON 备份。

## 性能预算

`npm run perf` / `perf:browser` / `perf:network` 除多次采样外，输出 `budget.passed` 与逐条阈值核对（条目数、产物体积、中位耗时、JS heap、缓存命中比例、控制台错误数）；预算为容器回归基准，不替代低端真机测量。
