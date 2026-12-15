# OVERKILL 架构

阶段 0 只建立 Cocos Creator 3.8.8 工程和一幅可在编辑器中打开的竖屏基础场景。下面的模块划分来自任务书第 7 节。除 `Boot` 外，这些脚本都还没有写。

## 现在有什么

`assets/scenes/Main.scene` 是唯一场景。节点：

- `Canvas`：设计尺寸 720×1280，锚点在中心，位置 (360, 640)。带 `UITransform`、`Canvas`（对齐屏幕）和四边 `Widget`（`_alignFlags` 45）。
- `Camera`：正交相机，`orthoHeight` 640（设计高度的一半），清屏色 `#0B1020`。
- `Boot`：挂 `assets/scripts/boot/Boot.ts`。`onLoad` 用 `Graphics` 和 `Label` 画出背景、圆环和标题。不读取输入，不创建敌人。

项目设置 `settings/v2/packages/project.json`：

```json
{
  "width": 720,
  "height": 1280,
  "fitWidth": true,
  "fitHeight": false
}
```

宽度适配时，比 9:16 更高的手机以 720 宽为准，多出来的高度留在画布里。Canvas 的 Widget 会跟着屏幕边缘拉伸。这是手机竖屏的常规做法，还没有在编辑器或真机上确认。

`profiles/v2/packages/scene.json` 把场景编辑器的 gizmo 设为 2D。其余 `profiles/` 内容不入库。

`settings/v2/packages/engine.json` 来自 Creator 3.8.8 安装包里的 Empty(2D) 模板，保留 2D、UI、Graphics、Tween、音频等模块，关掉 3D 和物理。阶段 1 若需要对象池粒子以外的模块，再改这个文件，并在编辑器里重新裁剪一次，避免手写模块表和编辑器写回的结果分叉。

## 计划中的模块

依赖方向：`ui` / `ads` → `systems` / `gameplay` → `core`，平台差异只留在 `platform`。阶段 0 不引入单例框架。

| 路径 | 职责 | 状态 |
| --- | --- | --- |
| `scripts/core/GameManager.ts` | 生命周期和状态切换 | 未实现 |
| `scripts/core/GameState.ts` | 首页、准备、运行、暂停、结算 | 未实现 |
| `scripts/core/GameConfig.ts` | 数值与环境配置，含冲击波、难度、金币系数 | 未实现 |
| `scripts/core/EventManager.ts` | 模块间事件 | 未实现 |
| `scripts/gameplay/PlayerCore.ts` | 核心生命 | 未实现 |
| `scripts/gameplay/Enemy.ts` | 单个敌人 | 未实现 |
| `scripts/gameplay/EnemyManager.ts` | 生成、回收、数量上限 | 未实现 |
| `scripts/gameplay/Shockwave.ts` | 冲击波扩散与命中 | 未实现 |
| `scripts/gameplay/CollisionManager.ts` | 碰撞 | 未实现 |
| `scripts/gameplay/Explosion.ts` | 爆炸与分裂队列 | 未实现 |
| `scripts/gameplay/ComboSystem.ts` | 连击窗口 | 未实现 |
| `scripts/systems/ScoreSystem.ts` | 分数 | 未实现 |
| `scripts/systems/DifficultySystem.ts` | 按生存时间加压，带上限 | 未实现 |
| `scripts/systems/CoinSystem.ts` | 金币 | 未实现 |
| `scripts/systems/SkinSystem.ts` | 8 款外观，不影响数值 | 未实现 |
| `scripts/systems/SaveSystem.ts` | 带版本号的本地存档 | 未实现 |
| `scripts/systems/AudioManager.ts` | 音效开关 | 未实现 |
| `scripts/ads/AdManager.ts` | 激励视频。完整观看才发奖 | 未实现 |
| `scripts/platform/WeChatAdapter.ts` | 微信 API | 未实现 |
| `scripts/platform/StorageAdapter.ts` | 存储差异 | 未实现 |
| `scripts/platform/AnalyticsAdapter.ts` | 游戏内事件，不把点击当成广告展示 | 未实现 |
| `scripts/ui/HomeUI.ts` 等 | 首页、战斗、暂停、结算、皮肤 | 未实现 |
| `scripts/boot/Boot.ts` | 阶段 0 标题画面 | 已写，未在编辑器中运行 |

`assets/scenes/Game.scene` 留到有战斗场景时再加。现在只有 `Main.scene`，避免放一个打不开的空场景文件。

## 场景和脚本怎么对上

`Boot.ts.meta` 的 uuid 用 Cocos 的非最短压缩规则得到场景组件的 `__type__`。`tools/check-project.mjs` 会重算这个值并核对场景里的 `__id__` 引用。编辑器若重新导入脚本，应继续使用已提交的 `.meta`，不要另起一份 uuid，否则 `Main.scene` 上的 Boot 组件会丢。

## 数据与广告（尚未编码）

存档结构按任务书：`schemaVersion`、`bestScore`、`totalGames`、`totalCoins`、`unlockedSkins`、`selectedSkin`、`soundEnabled`。读取失败时回到默认值。不每帧写存储。

广告与玩法分开。`AdResult` 要区分看完、中途关闭、加载失败、播放失败、平台不支持。没有广告位配置时隐藏入口。测试桩不能发放真实奖励。广告位 ID 以后从本地配置注入，不写进仓库。

## 明确不在首版里的东西

联机、剧情、装备、抽卡、付费数值、自建服务器、云账号、好友、实时排行榜、插屏和 Banner。阶段 0 连首版玩法也还没开始。
