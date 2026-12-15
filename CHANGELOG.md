# Changelog

## 0.3.1 — 2026-12-15

只做美术表现，操作和规则不变（仍然按住蓄力、松手发射）。没有开始阶段 3。

- 蓄力表现改为“凝聚能量”：蓄力时不断有青色粒子从核心周围生成，拖着朝向核心的尾迹向内飞，越接近核心越亮、变成白色，到达核心后融入。另有 3 圈能量环不断向核心收缩，8 条能量束向内流动，核心周围光晕随蓄力变大变亮，核心内部逐渐变白。
- 释放表现加强：核心白色闪光、向外扩散的白色冲击圈、12 条放射状光线、向外飞出的火花（数量随蓄力从 14 增加到 34）。冲击波圆环增加外层光晕和白色亮边，蓄力越高越粗。
- 蓄力抖动：蓄力时只有核心本体高频、规律地颤动（两个正弦波叠加），幅度从约 3 增加到满蓄力约 11 设计单位，并画出反向的残影圈。周围的环、能量束、预览圈和敌人不动。
- 击杀抖动保持原样：整个战场随机方向短促跳动，然后衰减。两者在部位、规律性和持续性上区分。
- 新增 ui/ChargeVisuals.ts，存放两个画面共用的蓄力视觉参数。粒子在 GameSimulation 中计算，两个画面共用。
- 粒子数量有上限：向内粒子最多 64 个，所有粒子总数最多 160 个。取消蓄力会清掉向内粒子，不显示释放爆发。
- 测试新增 12 项视觉检查，共 87 项。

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
