# OVERKILL 架构

当前是阶段 1：核心玩法。Cocos Creator 3.8.8 工程，唯一场景 assets/scenes/Main.scene。

## 分层

规则和画面分开。规则模块不 import cc，因此同一份代码既能在 Cocos 里运行，也能编译进浏览器预览，并在 Node 里做无头测试。

    输入（点击） ──> GameSimulation ──> 状态（敌人、冲击波、核心、特效） ──> 画面
                         │
                         ├── PlayerCore          核心生命
                         ├── EnemyManager        生成、移动、对象池、数量上限
                         ├── Shockwave           扩散半径、每次冲击波的命中记录
                         ├── ChainQueue          死亡 / 爆炸 / 分裂事件队列
                         └── CollisionManager    圆形判定

画面：
- Cocos：assets/scripts/boot/Boot.ts。挂在 Main.scene 的 Boot 节点上。监听 TOUCH_END，每帧调用 sim.update(dt)，用 Graphics 重画，用 Label 显示核心生命和提示。
- 浏览器：preview/preview-main.ts。Canvas 2D，pointerdown 调用 sim.tap()。tools/build-preview.mjs 把它和规则模块打包成 preview/overkill-preview.js（普通脚本，file:// 可直接打开）。

## 文件

| 路径 | 职责 | 状态 |
| --- | --- | --- |
| scripts/core/GameConfig.ts | 所有调试数值和颜色 | 阶段 1 |
| scripts/core/GameState.ts | 回合状态 READY / RUNNING / GAME_OVER | 阶段 1 |
| scripts/core/EventManager.ts | 类型化事件总线（命中、死亡、爆炸、分裂、核心受伤、结束） | 阶段 1 |
| scripts/core/GameManager.ts | 生命周期和状态切换 | 未实现（阶段 2） |
| scripts/gameplay/GameSimulation.ts | 阶段 1 规则总控：回合、点击、冲击波、连锁、接触、死亡 | 阶段 1 |
| scripts/gameplay/PlayerCore.ts | 核心生命和受伤 | 阶段 1 |
| scripts/gameplay/Enemy.ts | 敌人数据 | 阶段 1 |
| scripts/gameplay/EnemyManager.ts | 生成、回收、数量上限、向核心移动 | 阶段 1 |
| scripts/gameplay/Shockwave.ts | 冲击波扩散与单次命中记录 | 阶段 1 |
| scripts/gameplay/CollisionManager.ts | 冲击波、爆炸、核心接触判定 | 阶段 1 |
| scripts/gameplay/Explosion.ts | 连锁事件类型、FIFO 队列、特效数据 | 阶段 1 |
| scripts/gameplay/ComboSystem.ts | 连击窗口 | 未实现（阶段 2） |
| scripts/systems/* | 分数、难度、金币、皮肤、存档、音效 | 未实现（阶段 2–3） |
| scripts/ads/AdManager.ts | 激励视频 | 未实现（阶段 4） |
| scripts/platform/* | 微信 API、存储、统计 | 未实现（阶段 4） |
| scripts/ui/* | 首页、战斗、暂停、结算、皮肤 | 未实现（阶段 2） |
| scripts/boot/Boot.ts | Cocos 画面与输入 | 阶段 1 改写，未在编辑器中运行 |

## 阶段 1 规则

- 坐标以核心为原点。每帧 dt 上限 0.05 秒。
- 冲击波：半径 = 360 × min(1, 时间 / 0.45)。敌人近侧边缘碰到当前半径时命中；距离核心超过 360 + 敌人半径的敌人不会被打到。每次冲击波对同一敌人最多造成一次伤害。画面上的圆环半径就是判定半径。
- 点击冷却 1.2 秒。冷却中点击不放冲击波，只让充能弧闪红。
- NORMAL、BOMBER、RUSHER 1 点生命；ARMORED 2 点。
- 死亡不会立刻处理死亡效果，而是把 death 事件放进 FIFO 队列。处理 death 时，BOMBER 追加 explosion 事件，ARMORED 追加 split 事件。explosion 对半径 100 内的敌人造成 1 点伤害，可能再产生 death。整个过程是循环取队列，不递归。
- 每帧最多处理 64 个连锁事件，剩下的下一帧继续；另有每帧 4096 的硬上限。
- 分裂出的两个 NORMAL 沿垂直于“核心→母体”的方向左右排开。分裂时把它们标记为已被当前所有冲击波命中，这样杀死母体的那次冲击波不会立刻打掉分裂出的敌人。之后的冲击波和爆炸仍能伤害它们。
- 敌人碰到核心（距离 ≤ 核心半径 + 敌人半径）时，核心扣 1，敌人直接移除，不触发死亡效果。核心生命到 0，状态变为 GAME_OVER，清空连锁队列。
- 生成：固定每 1.1 秒一个，比例 NORMAL 50%、RUSHER 20%、ARMORED 15%、BOMBER 15%，存活上限 24。没有难度递增。
- 敌人对象使用对象池复用。

## 调试数值（GameConfig）

| 参数 | 值 | 来源 |
| --- | --- | --- |
| 冲击波最大半径 | 360 | 任务书 2.4 |
| 扩散时间 | 0.45 秒 | 任务书 2.4 |
| 点击冷却 | 1.2 秒 | 任务书 2.4 |
| 基础伤害 | 1 | 任务书 2.4 |
| 爆炸连锁半径 | 100 | 任务书 2.4 |
| 核心初始生命 | 3 | 任务书 2.4 |
| 核心半径 | 34 | 阶段 1 临时 |
| 敌人生命/速度/半径 | 见 GameConfig.enemies | 阶段 1 临时 |
| 生成间隔 / 上限 | 1.1 秒 / 24 | 阶段 1 临时 |
| 每帧连锁事件上限 | 64 | 阶段 1 临时 |

## 场景

Main.scene 与阶段 0 相同：Canvas 720×1280、正交相机（清屏色 #0B1020）、Boot 节点挂 Boot 组件。Boot 组件的 __type__ 来自 Boot.ts.meta 的 uuid 8a9a15c7-e8dd-4522-a642-e6338132a5b9，阶段 1 没有改场景，也没有改这个 uuid。新增脚本还没有 .meta，编辑器首次打开会生成。

## 数据与广告（尚未编码）

存档结构按任务书：schemaVersion、bestScore、totalGames、totalCoins、unlockedSkins、selectedSkin、soundEnabled。广告与玩法分开，完整观看才发奖。
