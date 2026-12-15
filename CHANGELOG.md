# Changelog

## 0.3.0 — 2026-12-15

按用户要求修改操作，并完成阶段 2。

- 操作改为按住蓄力、松手发射。蓄力 0.9 秒到满；半径从 140 线性增加到 360；伤害保持 1。按下不发射。触摸取消、暂停或切后台会取消蓄力，不发射。冷却 1.2 秒保留，并有充能弧提示。
- 新增首页、战斗 HUD、暂停（含重新开始二次确认）、结算界面。按钮布局在 ui/Screens.ts，Cocos 与预览共用。
- 新增分数、连击（2 秒窗口，阈值 5/10/20/35/50）、难度时间线（systems/DifficultySystem.ts）。
- 新增粒子、屏幕震动、连击闪光、阶段提示。
- 新增 systems/ToneSynth.ts，用 Web Audio 合成音效；未实际听过。
- 更新规则测试，覆盖按住不发射、松手发射、蓄力改变半径、取消不发射、暂停冻结、按钮位置和连续 6 局循环。

## 0.2.0 — 2026-12-15

阶段 1：核心玩法。在 Windows 11 电脑上的 D:\Develop\vibe coding\projects\OVERKILL 完成。

- 新增不依赖引擎的规则模块：core/GameConfig.ts、core/GameState.ts、core/EventManager.ts、gameplay/GameSimulation.ts、PlayerCore.ts、Enemy.ts、EnemyManager.ts、Shockwave.ts、Explosion.ts、CollisionManager.ts。
- 中央核心，生命 3；敌人碰到核心扣 1，生命到 0 结束。
- 敌人从屏幕边缘生成并向核心移动；固定间隔、固定比例、上限 24。
- 四种敌人：NORMAL、ARMORED、BOMBER、RUSHER。
- 点击任意位置释放冲击波：最大半径 360，扩散 0.45 秒，冷却 1.2 秒，伤害 1，同一冲击波对同一敌人只伤害一次。
- BOMBER 死亡爆炸（半径 100），ARMORED 死亡分裂成两个 NORMAL；死亡效果通过 FIFO 队列处理，每帧最多 64 个事件。
- 分裂出的敌人不会被杀死母体的那次冲击波立刻打掉。
- 重写 boot/Boot.ts：Cocos 画面、点击输入、核心生命和提示文字、冷却充能弧。场景文件和 Boot.ts.meta 未改。
- 新增 preview/：浏览器预览，共用规则代码。
- 新增 tools/test-gameplay.mjs（44 个规则测试）和 tools/build-preview.mjs；npm run verify 现在也运行这两项。

已验证：npm run verify 通过；无头 Chrome 打开 preview/index.html 并模拟点击，完成开始、攻击、结束、重新开始。
未验证：Cocos Creator 打开和运行场景、web-mobile / wechatgame 构建、微信开发者工具、真机。

## 0.1.0 — 2026-12-15

阶段 0：环境检查与项目初始化。

- 选定 Cocos Creator 3.8.8。官方编辑器没有 Linux 包；Windows 可执行文件不能在本机运行。
- 用 Creator 3.8.8 Windows 包中的 Empty(2D) 模板建立工程。
- 设计分辨率 720×1280，宽度适配。
- 添加竖屏基础场景 Main 和 Boot 标题脚本。没有玩法。
- 按任务书准备了模块目录，以及 README、ARCHITECTURE、TASKS。
- 增加 tools/，用 @cocos/creator-types@3.8.8 做离线类型检查。

未包含 web-mobile 构建、微信小游戏构建和运行截图。
