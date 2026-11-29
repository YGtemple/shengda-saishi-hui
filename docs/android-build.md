# Android Debug 构建证据（2026-11-29，第九轮；APK 沿用 R8 归档包）

> 第九轮：业务代码 / SW / 数据集 / 图标 / 工程配置等打包输入未变，`www/` 与 R8 包内资源逐文件一致，**未重建 APK**，沿用 R8 调试包哈希 `4a17ae7f…35aedd`；下表为 R8 归档包实测元数据。

## 1. 工具链（共享，未重复安装）

构建前先初始化本机工具链环境（`source $TOOLCHAIN_HOME/env.sh`，工具链路径按本机实际安装位置设置）；系统默认 JDK11 不满足 Capacitor 8 要求。

| 组件 | 版本 / 路径 |
| --- | --- |
| JDK（主构建） | Temurin 21.0.13.1+2（`$TOOLCHAIN_HOME/jdk/jdk-21.0.13.1+2`） |
| Gradle | 8.14.3（`$TOOLCHAIN_HOME/gradle/gradle-8.14.3`） |
| Android Gradle Plugin | 8.13.0 |
| Android SDK Platform | android-36（API 36） |
| Build-Tools | 36.0.0（aapt2 / apksigner） |
| Capacitor | core / android / cli 均 8.6.3 |
| NDK | 未安装（本工程无原生 C/C++ 插件，不需要） |

## 2. 工程配置

- `applicationId`：`com.github.ygtemple.saishihui`（namespace 同值）
- `appName`：升达赛事汇
- `versionCode`：4；`versionName`：`2.0.3`（与 `package.json` / `package-lock.json` 版本一致；本轮为同版本复核加固迭代，未升版本号）
- `minSdkVersion`：24；`compileSdkVersion` / `targetSdkVersion`：36
- `webDir`：`www`（构建产物经 `cap copy android` 拷贝到 `android/app/src/main/assets/public/`）
- `allowMixedContent: false`；背景色 `#f5f6f2`
- `android:allowBackup="false"`、`android:fullBackupContent="false"`：不通过 adb backup 带出 WebView 本机收藏 / 备注 / 状态

## 3. 构建命令与结果

```bash
source "$TOOLCHAIN_HOME/env.sh"
cd android && ./gradlew assembleDebug --no-daemon
```

- 日志：`artifacts/apk-build.log`（末尾 `EXIT=0`）
- 结果：`BUILD SUCCESSFUL`；末次 `1m 15s`，`72 actionable tasks: 3 executed, 69 up-to-date`
- 产物（工程内）：`android/app/build/outputs/apk/debug/app-debug.apk`
- 产物（归档）：`artifacts/apk/shengda-saishi-hui-debug-2.0.3-r8.apk`

测试源集编译（无设备，仅编译，未执行仪器化 / JVM 测试）：

- `./gradlew :app:compileDebugAndroidTestSources --no-daemon` → `BUILD SUCCESSFUL`（日志 `artifacts/androidtest-compile.log`，EXIT=0），androidTest 包名 / 目录与 applicationId 对齐。
- `./gradlew :app:compileDebugUnitTestSources --no-daemon` → `BUILD SUCCESSFUL`（日志 `artifacts/unittest-compile.log`，EXIT=0）。**JVM 单测源集当前无测试文件**：应用逻辑全部位于 JS（由 Node `node:test`、fuzz、a11y 审计与浏览器 E2E 覆盖），`MainActivity` 仅承载 WebView，没有可在 JVM 侧断言的业务逻辑。

## 4. 产物元数据实测（r8 归档包，r9 沿用未重建）

| 项 | 值 |
| --- | --- |
| 文件大小 | 4,213,258 字节（约 4.02 MiB） |
| SHA-256 | `4a17ae7f32abfd3f819d25b2a4cb46bc1d92e5ebced2fed3cb2d76825d35aedd` |
| 包名 | `com.github.ygtemple.saishihui` |
| versionCode / versionName | 4 / `2.0.3` |
| minSdk / targetSdk / compileSdk | 24 / 36 / 36 |
| 应用名 | 升达赛事汇 |
| 权限 | `android.permission.INTERNET`；Capacitor 动态接收器权限 `...DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` |
| 签名 | 标准 Android Debug 证书（CN=Android Debug）；证书 SHA-256 摘要 `b3d97ce69e0593e11e5a93730b7ba158cbb49e72241d309ab2610daa249fee11`；`apksigner verify` 通过（`VERIFY_OK`） |
| 包内文件数 | 458 |

### 离线目录打包核对

`unzip -l` 核对 `assets/public/` 内已打包：`index.html`、`js/dataset.js`、`data/competitions.json`、`css/styles.css`、`manifest.webmanifest`、`sw.js`、全部 JS 模块（app/config/core×5/views/render）与三枚 PNG 图标（192 / 512 / maskable 512）。

`unzip -p ... assets/public/js/dataset.js | grep -o '"seq": [0-9]*' | wc -l` = **114**，条目完整随包离线分发。包内 `assets/public/` 与当前 `www/` 逐文件 `cmp` 通过（app.js / store.js / exporter.js / rules.js / filter.js / status.js / config.js / render.js / styles.css / sw.js / dataset.js 均一致）；仅多出 Capacitor 运行时 `cordova.js` / `cordova_plugins.js`。包内 CSP 为 `style-src 'self'`（无 `unsafe-inline`），SW 缓存名 `sd-saishi-v2.4.1`。

历史 debug 包保留在 artifacts 目录仅供对照，未覆盖：

- r2：`shengda-saishi-hui-debug-2.0.0-r2.apk`，SHA-256 `4bc4b62663e41f64884dd792ca54a61b71904fd899f3552e8f46010bbf91e663`
- r3：`shengda-saishi-hui-debug-2.0.0-r3.apk`，SHA-256 `94d6081097270673f8afc0e39079b7a5bdb87d07b82ca42981fe330f5b3cd269`
- r4：`shengda-saishi-hui-debug-2.0.3-r4.apk`，4,185,118 B，SHA-256 `91f92de93e4f13d2416d019254a0d788c39f08384c60e306d44c19aeb1f5e256`
- r5：`shengda-saishi-hui-debug-2.0.3-r5.apk`，4,189,446 B，SHA-256 `ab84d31aebc77d80e610603798dc40f2ca43fcac069db90be20bbf47e66ddcf4`
- r6：`shengda-saishi-hui-debug-2.0.3-r6.apk`，4,206,630 B，SHA-256 `1ef6cdcd728300db83f776d04b046c45a2126b8e54376eef652c189fdfd1b392`
- r7：`shengda-saishi-hui-debug-2.0.3-r7.apk`，4,213,124 B，SHA-256 `7f13b9d0c935878bea39bdf44c4dd691c5a9632dbffec7894eb09f40b8795145`

## 5. 验证边界（如实记录）

- 本环境**未安装模拟器系统镜像、无真机 adb 连接**；本次只验证「构建成功 + 资源完整打包 + 调试签名校验通过 + 测试源集编译通过」，**不声称已在设备上安装或运行**。
- 页面交互流程已在无头 Chromium 中对同一份 `www` 产物 E2E 回归通过（72 项断言，见 `tools/e2e-browser.mjs` 与 `artifacts/e2e-results.json`）；a11y / 触控 / 键盘 / 读屏静态审计 0 失败 0 警告；WebView 内运行行为未在设备上复核。
- **CI 工作流尚未在真实 GitHub Actions Runner 上运行**（工作副本未推送远端）；洁净目录本地模拟 `npm ci` 后跑通 validate → test → build → e2e → audit，性能采样在同一份产物上完成。
- **不创建发布 keystore**；Release 签名未配置，`assembleRelease` / AAB 未构建、未验证。
- 未接入推送、统计、账号等原生插件；除 INTERNET 外无额外权限。
