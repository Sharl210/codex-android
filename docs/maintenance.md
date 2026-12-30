# Codex Android 维护说明

## 浏览器归属与发布

2026-12-21 决策，采用第三套方案。浏览器是主应用的原生能力。Android 直接显示 Chromium WebContents，用户的触摸、滚动、缩放和输入由原生视图处理。AI 通过同一标签的 DevTools 目标观察和操作页面。界面刷新不依赖截图频率。截图只用于用户引用和工具请求。

主仓库维护内核版本、Android 宿主、工具服务、工作台和回归测试。它们从 main 经 GitHub Actions 构建成同一个签名 APK，随应用更新。浏览器不再作为 chrome-devtools-plugin 独立维护、打包或发布。插件仓库保留历史源码、许可和已发布版本供旧版追溯。GitHub、Android CLI 等其他插件仍由插件仓库提供。

- 内置插件清单、远端更新和已安装目录扫描均排除旧浏览器。升级不删除用户目录。旧插件的安装、启停和卸载不再控制 android_browser。
- core/host/tool-host.cjs 管理内建服务配置，保留用户自定义的同名配置。browser-host.cjs 管理书签和共享范围。chromium.cjs 管理页面、控制权和调试。桌面 Chrome 管道只用于测试。
- ChromiumPanel 仅在需要浏览器时启动内核。标签通过唯一标识关联，禁止用网址匹配。切换工具隐藏原生视图，切回只恢复所选标签。主动接手只阻止 AI 写入，允许继续观察。交还时不重放被拦截的动作。
- 网页不注入主应用 Android 桥。调试连接使用应用内部随机命名的 Unix 套接字。保留渲染进程沙盒。

## 内核更新与回归

build/tools/embed_chromium.py 固定 Chromium 官方 Android ARM64 快照、下载范围和 SHA-256。发布前手动运行 .github/workflows/chromium-check.yml 比较官方最新修订、ContentShell APK 下载范围、摘要和原生库，确认有更新后固定输入。更新时同步检查资源包编号、工具栏资源、子进程服务、Java 接口、最低系统版本、许可声明及 x86_64 测试快照。应用版本名使用数字分段，带后缀的版本可能导致 Chromium 启动断言。ContentShell 是 Chromium 的嵌入宿主，不提供完整的 Chrome 产品服务。

Android 17 的原生渲染进程依赖两个 NativeOnlySandboxedProcessService、各自的库名与入口，以及应用的预加载声明。构建机需安装 `platforms;android-37.0`，也可通过 MANIFEST_JAR 指向该平台的 android.jar。此依赖只用于 aapt2 链接，保持 minSdk、targetSdk 和 Java 编译依赖不变。签名后由 build/tools/verify_chromium.py 对照本次打包的 ContentShell 检查最终清单。更新内核时同时验证 Android 17 的原生服务和旧系统的 Java 服务。冷启动后从右侧栏输入网址按回车，确认首个网页正文可见、连续跳转成功、渲染进程处于隔离状态。仅打开空侧栏无法覆盖进程启动。

发布前分别验证全新安装和带旧插件的覆盖升级。检查同网址双标签隔离、输入与选取、断开调试后手动浏览、接手交还、侧栏重开、后台恢复、书签和网站数据。比较冷启动、单标签、多标签及关闭后的进程数、PSS 和 SwapPss。实际帧率以设备呈现数据为准。回退时使用经过验证的整套内核与宿主，递增应用版本重新签发，勿用旧插件覆盖。


## 已核对的运行时更新

26.51215.54 沿用 Codex CLI 0.180.0、Marketplace 扩展 26.51218.102019 与 Android ARM64 Chromium 快照 1784081。构建输入、扩展 chunk 适配、宿主资源索引、运行时清单、APK 内置资源和更新检查版本需同时更新。Chromium revision 与 ContentShell APK SHA-256 来源记录在 `build/tools/embed_chromium.py`。启动正常路径不得遍历完整 Web 资源树，APK 标记与核心哨兵文件用于普通启动判断，升级或哨兵缺失仍进入资源修复流程。Android 根目录保持只读，避免依赖 `/proc/self/fd` 根句柄，枚举时逐条过滤系统伪文件系统和受保护凭据。路径定位由真机 file-location、SSH 与 Linux stat 提供类型，目录返回 mtimeMs。先确认目标行存在再切换视图，排序偏好按工作区保存。改动路径跳转后用 tests/file-layout.test.cjs 检查复选框、按钮等宽和文件首尾居中。

本版宿主运行时保留上游扩展所需的 app-data-worker.js，其余上游删除和重构未直接合入，仍以 fork 的终端、SSH、Linux 沙盒和浏览器实现为准。
