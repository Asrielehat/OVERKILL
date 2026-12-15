# OVERKILL 任务

状态日期：2026-12-15。只执行了阶段 0。玩法未开始。

## 阶段 0：环境检查与项目初始化

- [x] 检查操作系统：Ubuntu 24.04.5 LTS，x86_64
- [x] 检查 Node.js / npm：Node v22.24.0（`/exec-daemon/node`），npm 10.9.9
- [x] 检查 Cocos Creator：本机未安装；官方 3.8.8 无 Linux 构建
- [x] 确认 Windows 编辑器不能在本机执行：`CocosCreator.exe` 为 PE32+，exit 126
- [x] 检查微信开发者工具：未安装；官方下载为 Windows / macOS
- [x] 选定引擎版本：Cocos Creator 3.8.8
- [x] 建立 TypeScript 工程与 Empty(2D) 模板文件
- [x] 设计分辨率 720×1280，fitWidth，不 fitHeight
- [x] 建立任务书第 7 节目录（core、gameplay、systems、ads、platform、ui，以及 prefabs、textures、effects、audio）
- [x] 基础场景 `assets/scenes/Main.scene`（竖屏 Canvas + Boot 标题）
- [x] README、ARCHITECTURE、TASKS、CHANGELOG
- [x] 离线结构检查与 `tsc`（`cd tools && npm run verify`）
- [ ] Cocos Creator 打开工程（需要 Windows 或 macOS 上的 3.8.8 编辑器）
- [ ] 运行基础场景
- [ ] 竖屏布局的实际画面确认
- [ ] 编辑器内编译无错误
- [ ] web-mobile 构建
- [ ] 微信小游戏构建
- [ ] 运行截图

## 阶段 1：核心玩法

未开始。中央核心、四种敌人、点击冲击波、命中与伤害、爆炸与分裂、连锁保护、生命与死亡。

## 阶段 2：体验与 UI

未开始。首页、战斗、暂停、结算、分数、连击、难度、粒子、震屏、音效。

## 阶段 3：成长与存档

未开始。金币、8 款皮肤、本地存档与损坏恢复。

## 阶段 4：微信与广告

未开始。需要 AppID 和广告位 ID。激励视频必须完整看完才发奖。

## 阶段 5：测试与发布准备

未开始。真机、前后台、弱网、包体、隐私与类目材料都未做。

## 阻塞

在 Linux 上不能运行 Cocos Creator 3.8.8，也不能运行官方微信开发者工具。下一阶段如果仍在同类 Linux 环境里开发，可以继续写 TypeScript 并用 `tools` 做类型检查，但场景是否能打开、预览和构建，要到 Windows 或 macOS 上的编辑器里才能验收。
