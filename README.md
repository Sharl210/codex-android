<div align="center">
  <img src="docs/assets/logo.png" width="80" height="80" alt="Codex for Android">
  <h1>Codex for Android</h1>
  <p><strong>在手机上和 AI 一起写代码、跑测试、看网页。</strong></p>
  <p>Android 9+　·　ARM64　·　内置 Debian 13 与 Chromium　·　无需 Root</p>
  <p>
    <a href="https://github.com/Sharl210/codex-android/releases/latest"><strong>⬇ 下载最新版 APK</strong></a>　
    <a href="https://github.com/Sharl210/codex-android/releases">版本记录</a>　
    <a href="docs/releases/v26.51215.56.md">本次更新</a>
  </p>
  <p><a href="LICENSE"><strong>MITNC-1.0 · MIT + NO CLAUDE</strong></a></p>
  <p>原作 <a href="https://github.com/Yhoanes/codex-android"><strong>Yhoanes / codex-android</strong></a>　·　此分支由 <a href="https://github.com/Sharl210/codex-android">Sharl210</a> 维护</p>
</div>

## 📱 从一个项目开始

1. 在 [Releases](https://github.com/Sharl210/codex-android/releases/latest) 的 **Assets** 中下载 `Codex-v*.apk`，安装到 ARM64 手机或平板。首次启动会准备运行环境。
2. 登录或配置模型服务，选择手机上的项目文件夹。可用模型和额度取决于所用服务。
3. 打开对话，试试把下面这段话发给 AI。想看执行过程，可以随时打开右侧栏的终端。

> 把当前项目复制到 Linux 沙盒，在里面安装依赖、运行测试。用一个我能看到的终端展示过程，只把测试报告导出到原项目。

**升级已有版本**　同签名的旧版可以直接覆盖安装，保留已有沙盒。左侧栏「自动化」下方的 **设置** 可以直接打开常规设置，应用从本仓库的 GitHub Releases 检查更新。

## 🧭 两侧工具栏

**左侧管理项目和对话。** 切换项目、搜索对话记录、设置自动化任务或管理 SSH 主机。长对话可以拨动左侧刻度预览提问，点卡片跳到原文。

**右侧跟进具体操作。** 打开工具时，主对话仍在原处。

| 工具 | 常用操作 |
| --- | --- |
| 🖥️ 终端 | 新建多个标签，滚动查看输出，复制选区。AI 可以单次执行命令，也能在同一个终端里接着工作。 |
| 📂 文件 | 切换位置、预览和管理文件，将路径添加到对话。文件夹可以直接导入，导出到系统目录时打包为 ZIP。 |
| 🌐 浏览器 | 在内置 Chromium 里打开多个网页，切换手机或桌面模式，选取元素发给 AI。支持历史、书签和长按标签休眠。 |
| 💬 侧聊 | 沿用当前对话的上下文追问细节，主对话留给原任务。 |

**与 AI 轮流操作**　共享终端或网页后，可以点「接手」自己操作。此时 AI 仍可观察和回复，不能改动这个标签。点「交还 AI」即可继续协作，无需重新共享。

## 🐧 三种工作环境

终端的 **＋** 和文件浏览器的位置菜单按相同顺序排列。

| 位置 | 适用场景 |
| --- | --- |
| **真机** | 查找手机文件、处理项目原件、核对最终交付物。使用 Android 自带的系统环境和应用提供的 `pkg` 工具链。 |
| **Linux 沙盒** | 在手机上用 Debian 13、Bash、glibc 和 `apt` 编译、测试、做实验。首次使用自动初始化，之后保留文件和软件包。 |
| **SSH 主机** | 在左侧「SSH 管理」保存主机后，按名称打开远程终端或浏览远程目录。 |

在 **设置 → Linux 沙盒** 可搜索已安装的软件包，查看磁盘占用和运行内存，修改环境变量与起始目录。沙盒通过 PRoot 提供独立的用户空间，与 Android 共用内核。需要独立内核、内核模块或完整系统启动流程的软件可能无法运行。

<details>
<summary><strong>📦 文件传输、任务恢复与沙盒重置</strong></summary>

真机和沙盒之间的单文件直接传输，目录用未压缩的 tar 流边打包边传，按目标环境设置文件权限。手动和 AI 发起的任务共用队列，AI 任务默认在通知栏显示进度。点击通知或打开文件浏览器的传输列表，就能查看详情。

- **取消任务**会尽量撤销当前任务未提交的改动，然后继续下一项。
- **中断任务**会停止当前任务并清空等待队列。异常退出后，重新打开应用可选择继续或丢弃剩余队列。
- **重置沙盒**需要三次确认。重置会清除沙盒内的文件、后装软件包和设置，请先导出要保留的内容。

</details>

## ✨ v26.51215.56

- **跨项目预览**　点击对话「已读取」下带下划线的真机文件名，侧栏按实际路径打开文件。链接带有行号时会定位到对应行，当前对话仍留在原项目。
- **根目录浏览**　普通权限不足时，文件浏览器可通过系统 Root 授权列出目录和预览文件，根目录保持只读。

## v26.51215.55

- **侧边聊天**　主对话首轮还在生成、刚中断或历史分批加载时，也能带着已有内容打开侧聊。
- **从通知返回对话**　点击「Codex 运行中」通知正文，回到正在进行的主对话。多条对话同时运行时，优先回到离开前查看的那条。

## v26.51215.54

- **按路径找文件**　打开文件浏览器右上角的「⋯ → 跳转到路径…」。输入文件路径会展开所在目录，目标文件居中高亮。勾选「相对路径」后，从当前目录开始查找。
- **排列方式**　支持按修改时间从新到旧、从旧到新，或按文件名 A–Z、Z–A 排列。真机项目、Linux 沙盒和 SSH 主机各自记住选择。
- **启动体验**　常规启动跳过整套 Web 资源的重复扫描。先显示原生界面，再准备 WebView，减少启动时的空白和意外焦点框。

## v26.51215.47

- **逐条编辑消息**　同一轮连续发送多条消息时，点击铅笔只编辑选中的那条。重发会替换对应回复并移除后续消息。
- **紧凑终端标签**　标签按名称收宽，真机、ROOT 和 Linux 使用短名称，SSH 保留主机名。长按休眠和单独关闭仍在原位。

## 终端与任务

- **真机、Linux 沙盒和 SSH**　每种环境都支持一次性命令和持久终端。普通真机与 Root 共用一组入口，按设置切换。
- **命令回显**　工具卡片显示原命令和任务 ID，持久命令还可按标签、实例和序号对应到每次执行。
- **后台任务**　默认等待 120 秒，超时转后台继续运行。可在右上角「子代理 → 后台任务」查看实时输出或停止任务。
- **终端标签**　长按休眠可暂停画面刷新，后台命令继续运行。点标签唤醒，点标签旁的 × 单独关闭。
- **对话选字**　从消息左边缘开始选字，或把选区拖过时间轴，均保留系统选区。

<details>
<summary><strong>🛠️ 源码、构建与扩展</strong></summary>

```bash
git clone https://github.com/Sharl210/codex-android.git
cd codex-android
bash build.sh --help
```

应用使用 ARM64 Codex CLI 和 Node.js 扩展宿主。Chromium 随应用一起更新，其他 MCP 服务和插件可在设置中管理。构建使用 Shell 脚本和 Android SDK 工具，无需 Gradle。

正式版包名为 `com.ce.ide`，开发版 `com.ce.dev` 可并行安装。正式流水线使用 Android Build Tools 34.0.0 和平台 37.0，固定 Codex CLI 0.180.0 和扩展 26.51218.102019，签名后校验 APK 内容。

[构建与测试流程](.github/workflows/fork-apk.yml) · [真机工具链](env/README) · [Chromium 维护说明](docs/maintenance.md) · [签名证书指纹](config/fork-signing.sha256)

</details>

## 许可与致谢

**[Yhoanes](https://github.com/Yhoanes/codex-android)** 是 Codex for Android、ARM64 Android 宿主、VS Code 扩展桥接、ce-box 运行时与原生 ARM64 MCP 插件生态的原作者。本仓库是社区维护的衍生版本。

仅限非商业用途。修改和再分发须保留原作者署名、原仓库链接以及完整的 [LICENSE](upstream/LICENSE) 和 [NOTICE](NOTICE)。商业使用须事先取得原作者的书面许可。

本分支有权授权的原创贡献从 v26.51215.39 起采用 [MIT + NO CLAUDE 1.0](LICENSE)。详见[许可范围](LICENSING.md)。
