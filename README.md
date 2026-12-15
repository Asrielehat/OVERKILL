# OVERKILL（过载）

竖屏、单手操作的微信小游戏。本仓库目前只完成任务书的**阶段 0：环境检查与项目初始化**。没有敌人、冲击波、计分、存档或广告。

引擎目标版本：**Cocos Creator 3.8.8**（3.8 LTS 线，官方编辑器下载列表中的最新 3.8 版本）。语言：TypeScript。设计分辨率：**720×1280**，`fitWidth: true`，`fitHeight: false`。

## Stage 0 status

This project was created on a Linux VM because Cocos Creator 3.8 has no Linux editor. The scene file and settings follow Creator 3.8.8's project format. They were **not** opened in the editor, **not** previewed, and **not** built. TypeScript was checked with `tsc` against `@cocos/creator-types@3.8.8`. See [What was verified](#what-was-verified).

## 环境结论

检查日期：2026-12-15。机器：Ubuntu 24.04.5 LTS，x86_64，内核 6.12.115+。

| 工具 | 结果 |
| --- | --- |
| Node.js | `/exec-daemon/node` **v22.24.0**。PATH 里还有 `/home/ubuntu/.nvm/versions/node/v22.23.4/bin/node`。 |
| npm | **10.9.9**（随 nvm 的 Node v22.23.4） |
| 全局 `tsc` | 未安装。类型检查使用 `tools/` 里的本地 TypeScript 5.4.5。 |
| Cocos Creator | 未安装。`CocosCreator` 不在 PATH 中。 |
| 微信开发者工具 | 未安装。 |

### Cocos Creator 不能在本机运行

官方编辑器版本接口 `https://creator-api.cocos.com/api/cocoshub/editor_version_list` 里，3.8.0 到 3.8.8 每个版本只有 `darwin` 和 `win32` 两个下载字段，没有 Linux。

已核对的地址：

- Windows 3.8.8（HTTP 200，1,027,270,586 字节）：`https://download.cocos.com/CocosCreator/v3.8.8/CocosCreator-v3.8.8-win-121518.zip`
- macOS 3.8.8（HTTP 200）：`https://download.cocos.com/CocosCreator/v3.8.8/CocosCreator-v3.8.8-mac-121518.zip`
- 猜测的 Linux 包（HTTP 404）：`CocosCreator-v3.8.8-linux.tar.gz`、`CocosCreator-v3.8.8-linux-x64.zip`，以及 3.8.6 的 `linux.tar.gz`

官方安装文档只写 Windows 与 macOS：[Install and Launch](https://docs.cocos.com/creator/3.8/manual/en/getting-started/install/index.html)。简介页写编辑器 “Support for Windows and Mac systems”：[About Cocos Creator](https://docs.cocos.com/creator/3.8/manual/en/getting-started/introduction/)。命令行发布文档的示例也只有 Mac 和 Windows：[Publish from the Command Line](https://docs.cocos.com/creator/3.8/manual/en/editor/publish/publish-in-command-line.html)。

从 Windows 压缩包里取出的 `CocosCreator.exe` 是 `PE32+ executable (GUI) x86-64, for MS Windows`。在本机直接执行返回 **exit 126**，`cannot execute binary file: Exec format error`。因此官方 CLI（`CocosCreator --project ... --build "platform=web-mobile"` 或 `wechatgame`）在这台 Linux 上不能运行。没有做 web-mobile 构建，也没有做微信小游戏构建，没有运行截图。

本仓库使用的是该 Windows 包内的官方 **Empty(2D)** 模板（`resources/templates/empty-2d`）：`tsconfig.json`、`settings/v2/packages/engine.json`、`.creator/default-meta.json`、`.gitignore` 的主体，以及 `profiles/v2/packages/scene.json`（`is2D: true`）。设计分辨率写在 `settings/v2/packages/project.json`。

### 微信开发者工具

官方下载页 [developers.weixin.qq.com/miniprogram/dev/devtools/download.html](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html) 的页面正文由脚本填充。页面检索结果只列出 Windows 64、macOS x64、macOS ARM64。静态备份页 [stable_backup.html](https://developers.weixin.qq.com/miniprogram/dev/devtools/stable_backup.html) 同样只列出 Windows 与 macOS。本机没有安装开发者工具，也没有用非官方 Linux 移植版。

## 在 Windows 或 macOS 上打开

1. 安装 [Cocos Dashboard](https://www.cocos.com/creator)，下载 **Cocos Creator 3.8.8**。
2. Dashboard → 项目 → 导入，选择本仓库根目录（含 `package.json` 与 `assets/` 的那一层）。
3. 首次打开会生成 `library/`、`temp/`、`local/`，并可能给 `.gitkeep` 以外的新文件补 `.meta`。这些目录已在 `.gitignore` 中。
4. 打开 `assets/scenes/Main.scene`，点击预览。预期是竖屏深色底、青色圆环、标题 OVERKILL / 过载，以及一行 `720 × 1280   fitWidth`。
5. 若编辑器把 `project.json` 或 `engine.json` 的 `__version__` 升到更新的迁移号，保留编辑器写回的结果。

`tsconfig.json` 继承 `./temp/tsconfig.cocos.json`。这个文件要等编辑器打开项目后才会出现，所以根目录的 `tsc -p tsconfig.json` 在未打开过的工程上会失败。离线检查用下面的命令。

## 离线检查

在仓库根目录：

```bash
cd tools
npm install
npm run verify
```

`npm run check` 只检查目录、设计分辨率和场景引用。`npm run typecheck` 用 `@cocos/creator-types@3.8.8` 做 `tsc --noEmit`。这不是编辑器编译，也不能代替预览。

## 以后在 Windows 或 macOS 上构建

编辑器命令行（本次未执行）。退出码 36 表示构建成功。见官方文档。

Windows 示例：

```bat
CocosCreator.exe --project <本仓库绝对路径> --build "platform=web-mobile;debug=true"
CocosCreator.exe --project <本仓库绝对路径> --build "platform=wechatgame;debug=true"
```

macOS 示例：

```bash
/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator --project <本仓库绝对路径> --build "platform=web-mobile;debug=true"
```

实际可执行文件路径以 Dashboard 安装位置为准。微信构建还需要你自己的小游戏 AppID；阶段 4 之前不要把广告位 ID 写进仓库。

## 目录

```
assets/
  scenes/Main.scene          基础场景（Canvas 720×1280 + Camera + Boot）
  scripts/boot/Boot.ts       阶段 0 标题画面，无玩法
  scripts/core/              空。阶段 1 起放 GameManager 等
  scripts/gameplay/          空
  scripts/systems/           空
  scripts/ads/               空
  scripts/platform/          空
  scripts/ui/                空
  prefabs/ textures/ effects/ audio/
settings/v2/packages/        设计分辨率与 Empty(2D) 模块配置
tools/                       离线结构检查与 tsc，不参与 Creator 构建
```

模块职责见 `ARCHITECTURE.md`。任务状态见 `TASKS.md`。

## What was verified

在这台 Linux 机器上实际跑过：

- 操作系统、Node、npm、PATH 里没有 Cocos / 微信开发者工具。
- 官方版本接口与上述下载 URL 的 HTTP 状态。
- Windows 版 `CocosCreator.exe` 无法在 Linux 上启动（exit 126）。
- `cd tools && npm install && npm run verify`（结构检查 + `tsc`）。结果以该命令的退出码为准；通过只说明脚本能对上 3.8.8 的类型定义，场景引用自洽。

没有做：

- 用 Cocos Creator 打开工程。
- 预览或运行 `Main.scene`。
- web-mobile 或 wechatgame 构建。
- 浏览器或竖屏截图。
- 微信开发者工具、真机、广告。

## 你需要准备的内容（后续阶段）

- 一台 Windows 或 macOS，以及 Cocos Creator **3.8.8**。
- 微信小游戏账号与 AppID（阶段 4 构建和预览）。
- 流量主资格与激励视频广告位 ID（阶段 4，未提供时入口必须隐藏，不能崩溃）。
- 上架用的主体、类目、图标和审核材料（阶段 5）。
