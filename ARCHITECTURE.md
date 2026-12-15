# OVERKILL 架构

当前是阶段 2。规则与画面分离：规则模块不 import cc，Cocos 画面（assets/scripts/boot/Boot.ts）和浏览器预览（preview/preview-main.ts）共用规则和按钮布局。

## 模块

| 路径 | 职责 |
| --- | --- |
| core/GameConfig.ts | 全部数值：冲击波、蓄力、敌人、难度时间线、连击、分数、反馈、颜色 |
| core/GameState.ts | HOME / RUNNING / PAUSED / RESULT |
| core/EventManager.ts | 事件总线，画面用它触发音效和提示文字 |
| gameplay/GameSimulation.ts | 总控：状态切换、按住/松手/取消、蓄力、冲击波、连锁队列、接触、暂停 |
| gameplay/PlayerCore.ts | 核心生命 |
| gameplay/Waves.ts | 无尽波次：每波敌人数、波内生成间隔、速度加成、敌人种类比例、每 3 波一次道具选择 |
| gameplay/Enemy.ts / EnemyManager.ts | 敌人数据；生成、对象池、移动。间隔、上限、比例由难度系统给出 |
| gameplay/Shockwave.ts | 按蓄力决定目标半径，等速扩散，记录已命中的敌人 |
| gameplay/Explosion.ts | 连锁事件和 FIFO 队列 |
| gameplay/CollisionManager.ts | 圆形判定 |
| gameplay/ComboSystem.ts | 连击计数、时间窗口、阈值名称、倍率 |
| systems/ScoreSystem.ts | 分数 |
| systems/DifficultySystem.ts | 按生存时间给出难度 |
| systems/ToneSynth.ts | Web Audio 合成音效 |
| ui/Screens.ts | 各界面按钮的位置和点击判定，两个画面共用 |
| ui/ChargeVisuals.ts | 蓄力与释放的视觉参数：收缩能量环、向内能量束、核心颤动、释放爆发。两个画面共用，只影响表现 |
| boot/Boot.ts | Cocos 画面、触摸输入、后台暂停 |

## 蓄力与发射

- press()：RUNNING 且不在冷却时开始蓄力；冷却中按下只记录，冷却结束后如果仍按着就开始蓄力。按下本身永远不发射。
- 蓄力进度 = min(1, 按住时间 / 0.9)。预计半径 = 140 + (360 − 140) × 进度。
- release()：正在蓄力且按住至少 0.04 秒时，按当前蓄力生成冲击波，并开始 1.2 秒冷却。
- cancelCharge()：清掉蓄力，不发射。触摸取消、暂停、切后台都会调用它。
- 冲击波扩散速度固定，小冲击波更早结束。

## 暂停

state 不是 RUNNING 时，update 只更新视觉效果，不推进计时、生成、移动、碰撞、冲击波和连锁。暂停时粒子、爆炸和死亡特效也冻结。

## 连锁保护

死亡效果进入 FIFO 队列，每帧最多处理 64 个事件，其余下一帧继续。分裂出的 NORMAL 会被标记为已被当前冲击波命中，不会被杀死母体的那次冲击波立刻打掉。
