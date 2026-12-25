<p align="center">
  <img src="icon.svg" width="88" height="88" alt="区域截图插件图标">
</p>

<h1 align="center">DeepSeek Harness 区域截图</h1>

<p align="center">
  在输入框的加号菜单里框选屏幕区域，把截图作为图片附件放进当前对话。
</p>

<p align="center">
  简体中文 · <a href="README.md">English</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-region-screenshot"><img alt="npm 版本" src="https://img.shields.io/npm/v/dsh-region-screenshot?color=cb3837"></a>
  <a href="https://github.com/LHXcoco/dsh-region-screenshot/actions/workflows/ci.yml"><img alt="CI 状态" src="https://github.com/LHXcoco/dsh-region-screenshot/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

## 功能

- 在 DeepSeek Harness（DSH）输入框的 **＋** 菜单中增加 **「截图」**，位于「指令」分组；输入 `/screenshot` 也能打开。
- 点击「截图」后出现两个相邻的截图方式：
  - **包含 DSH 窗口**：保持 DSH 窗口不动，因此也可以截取 DSH 自身的界面。
  - **临时最小化 DSH**：暂时最小化 DSH，冻结背后的桌面；截取完成或取消后自动恢复原窗口状态。
- 框选时冻结屏幕画面，选区外变暗、选区内保持清晰，并跟随鼠标显示选区像素尺寸。松开鼠标即完成。
- 裁切后的 PNG 会出现在**发起操作的那个对话**的输入框里，作为待发送图片附件。已有的文字、引用和其他附件都会保留。
- **不会自动发送**，不写入系统剪贴板，也不会额外弹出浏览器的屏幕共享来源选择框。

## 环境要求

| 项目 | 要求 |
| --- | --- |
| DSH | **桌面版**；已在 `0.3.0-rc.5` 验证 |
| 系统 | Windows 10 或 Windows 11 |
| 依赖 | 使用系统自带的 Windows PowerShell 5.1 与 .NET Framework 4.x |
| 构建/运行依赖 | 使用时无需安装。项目完全是 JavaScript、PowerShell 和内嵌在 PowerShell 脚本中的 C# 源码。 |

不支持浏览器 Web 界面和其它系统的桌面版。在浏览器 Web 客户端中，「截图」入口会主动隐藏；在其它桌面系统上，执行时会提示当前平台不受支持。

## 安装

### 从 npm 安装（推荐）

1. 打开 DSH 桌面版，点击侧边栏的 **「插件」**，选择 **「添加插件」**。
2. 输入 `dsh-region-screenshot`，确认 npm registry 返回的包信息并安装。
3. 确认新插件的开关处于启用状态。DSH 会把插件包安装到当前 profile，无需构建。

也可以在 DSH profile 中使用标准 npm 工具直接安装：

```sh
npm install dsh-region-screenshot
```

如果通过 npm 直接写入 profile，请随后在 **「插件」** 页面选中/启用该 bundle。希望由 DSH 自动完成选择和更新时，优先使用上方的 **「添加插件」** 注册表安装流程。

### 从 GitHub 源码或 Release ZIP 安装

1. 下载仓库 ZIP（或 `git clone`），解压到**一个不会再移动的文件夹**。无需构建，也无需 `npm install`。
2. 打开 DSH 桌面版，点击侧边栏的 **「插件」**，选择 **「添加插件」**。
3. 选择包含 `package.json`、`cordis.patch.yml` 的解压文件夹（也就是本仓库根目录）。
4. 确认插件处于启用状态。如果 DSH 提示需要重启，请重启。

DSH 安装本地插件时使用目录链接，因此安装后请保留该文件夹。更新时替换为新的仓库内容，然后重启或重新启用插件。卸载时先在 DSH 中停用/移除插件，再删除文件夹。

## 使用方法

1. 点击消息输入框左下角的 **＋**，选择 **「截图」**；或输入 `/screenshot` 并确认命令。
2. 在截图方式选择面板中选择一种：

   | 选项 | 行为 |
   | --- | --- |
   | **包含 DSH 窗口** | DSH 保持可见，冻结画面包含 DSH。适合截取 DSH 自身，或不与 DSH 重叠的区域。 |
   | **临时最小化 DSH** | DSH 先最小化，冻结画面显示它背后原本可见的内容；截图结束、取消或出错后，DSH 恢复到之前普通/最大化状态。适合截取其它应用。 |

3. 在冻结的画面上拖拽并松开。输入框上方会出现名为 `screenshot-YYYYMMDD-HHMMSS.png` 的缩略图。
4. 查看缩略图；不想要时点缩略图上的 **×** 移除。可继续编辑文字，最后**由你自己按发送**。

**取消方式：** 按 `Esc` 或点击鼠标右键。拖拽范围小于 2×2 像素也视为取消。取消不会改动输入框。

### 行为细节

- 截图是**图片附件**，不会把图片变成正文文字。
- 保留输入框原有的文字、引用和附件，插件只追加新图片。
- 继续使用 DSH 自己的图片校验：图片类型、每条消息图片数量、单张大小、图片总大小和上传状态。如果输入框正在提交、正忙或暂时不能接收图片，会提示原因，不会修改草稿。
- 框选期间即使切换了对话，截图仍会回到发起截图的那个对话。
- 同一时间只允许一个框选流程；上层窗口关闭后才能再次截图。

## 隐私与安全

- 冻结的整屏画面只存在于截图辅助程序内存中。只有选区会被裁成临时 PNG；Host 读取后会在成功、取消或失败时删除临时目录。
- 裁切后的图片通过 DSH 的**本机回环 RPC** 交给界面，Host 只接受经过认证的 `owner` 对端。
- 插件不会增加 Agent 工具。Agent 不能自行启动截图，也不能替你确认。
- 插件不写系统剪贴板，也不发起任何网络请求。
- 图片进入普通草稿后，使用 DSH 原有的上传和发送流程。只有你真正发送消息时图片才会发出；如果包含隐私内容，请在发送前检查。
- 当前版本不需要也不会持久化任何插件配置。

## 已知限制

- **仅支持 Windows 桌面版**，针对 DSH `0.3.0-rc.5` 验证。DSH 仍在快速迭代；本插件通过 DSH 自带加号菜单动作相同的输入框能力接入附件，未来 DSH 更新后可能需要适配。若输入框内部接口发生变化，插件会给出可见错误，不会破坏草稿。
- 目前在单显示器环境验证。辅助程序按 Windows 虚拟桌面抓取，并启用每显示器 DPI 感知 v2；多显示器与混合缩放尚未在实体多屏上验证。如果遇到问题，请在 issue 中说明显示器布局、缩放比例和 DSH 版本。
- 不提供标注、滚动截长图、OCR、图片编辑、全局快捷键或自动复制到剪贴板。
- 辅助程序使用系统自带的 Windows PowerShell/.NET；首次调用可能因系统加载这些组件而稍慢。

## 开发与测试

需要 Node.js 20.11 或更新版本。插件本身没有 npm 依赖。

```sh
npm run check   # 包清单、元数据、图标、Client 语法、Host 导出、补丁
npm test        # Host 服务测试 + Client 命令/附件测试
npm run verify  # 以上全部
```

自动化测试不启动真实框选层；真实辅助程序在 Windows 上通过实际交互验证。架构、状态机与验证记录见 [docs/DESIGN.md](docs/DESIGN.md)。

### 仓库结构

```text
dsh-region-screenshot/
├─ client.js                     # DSH Client：命令、两级选择、输入框附件
├─ index.js                      # DSH Host：截图服务 + 仅 owner 可用的 RPC
├─ host/screenshot-service.js    # 校验、启动、超时、取消、清理与 PNG 字节传输
├─ native/region-capture.ps1     # Windows 自带 PowerShell 入口
├─ native/RegionCapture.cs       # 零依赖 WinForms 框选层与窗口恢复
├─ locale/{en,zh}.json           # 插件管理器的元数据与说明
├─ tests/                        # Host 与 Client 的 Node 测试
├─ scripts/check-package.mjs     # 发布包完整性检查
├─ docs/DESIGN.md                # 架构与维护说明
├─ .github/workflows/ci.yml      # Windows 持续集成
├─ icon.svg
├─ cordis.patch.yml
├─ package.json
├─ CHANGELOG.md
└─ LICENSE（MIT）
```

### 发布到 GitHub

1. 修改 `package.json` 的版本号，在 `CHANGELOG.md` 增加对应条目，并运行 `npm run verify`。
2. 运行 `npm pack --dry-run` 检查即将发布的文件。
3. 执行 `npm publish --access public` 发布到 npm（受支持的 CI 环境可加 `--provenance`）。
4. 提交发布内容，创建与版本一致的标签（`vX.Y.Z`），推送至 `https://github.com/LHXcoco/dsh-region-screenshot` 并发布 GitHub Release 说明。
5. 每次 push 和 pull request 时，GitHub Actions 会在 Windows 上运行 `npm run check` 与 `npm test`。

## 许可证

[MIT](LICENSE)。图标为本项目原创。
