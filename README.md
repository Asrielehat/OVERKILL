# OVERKILL（过载）

竖屏、单手操作的微信小游戏。本仓库目前完成了任务书的**阶段 0（项目初始化）**和**阶段 1（核心玩法）**。阶段 1 有中央核心、四种敌人、点击冲击波、爆炸与分裂、连锁队列、核心生命和死亡。还没有分数、连击、难度、首页/暂停/结算界面、皮肤、金币、存档或广告。

引擎目标版本：**Cocos Creator 3.8.8**。语言：TypeScript。设计分辨率：**720×1280**，fitWidth: true，fitHeight: false。

## 当前状态（阶段 1）

- 阶段 1 在用户的 Windows 11 电脑上的 D:\Develop\vibe coding\projects\OVERKILL 完成。
- 这台电脑**没有安装 Cocos Creator，也没有安装微信开发者工具**。所以 Cocos 场景没有在编辑器里打开、预览或构建过。
- 玩法规则写在不依赖引擎的 TypeScript 模块里（assets/scripts/core、assets/scripts/gameplay）。Cocos 画面由 assets/scripts/boot/Boot.ts 用 Graphics 绘制。
- preview/ 是同一套规则的浏览器预览，用 Canvas 2D 绘制。它不是 Cocos 构建。

## 怎么玩（阶段 1）

1. 打开后显示“OVERKILL 过载 / 点击屏幕开始”。点击任意位置开始一局。
2. 敌人从屏幕边缘出现，朝中央核心移动。
3. 点击任意位置，从核心放出冲击波。冲击波向外扩散，碰到的敌人受到 1 点伤害。冷却 1.2 秒；冷却中核心外圈的充能弧会重新填满，冷却中点击时充能弧变红。
4. 敌人碰到核心会让核心扣 1 点生命，该敌人消失（不触发它的死亡效果）。核心 3 点生命用完后显示“核心被摧毁”，再点一次开始新一局。

| 敌人 | 外观 | 行为 |
| --- | --- | --- |
| NORMAL 普通 | 红色圆 | 1 点生命，速度普通 |
| ARMORED 装甲 | 紫色六边形 | 2 点生命；死亡后分裂成两个 NORMAL。分裂出的敌人不会被杀死母体的那次冲击波立刻打掉，之后的冲击波可以打 |
| BOMBER 爆炸 | 黄色菱形，中间有点 | 1 点生命；死亡时在半径 100 内爆炸，伤害周围敌人，可以连锁 |
| RUSHER 高速 | 红色小三角，指向核心 | 1 点生命，体积更小，速度更快 |

## 浏览器预览（不需要 Cocos）

直接用浏览器打开 preview/index.html（双击即可，从 file:// 打开也能运行）。修改规则代码后重新生成预览：

    cd tools
    npm run preview:build

preview/overkill-preview.js 是生成文件，由 preview/preview-main.ts 和 assets/scripts 里的规则模块打包而成，已提交，方便直接打开。

## 离线检查

在仓库根目录：

    cd tools
    npm install
    npm run verify

npm run verify 依次执行：

- npm run check：目录、设计分辨率、场景引用。
- npm run typecheck：用 @cocos/creator-types@3.8.8 做 tsc --noEmit。
- npm run test:gameplay：把规则模块编译成 CommonJS，在 Node 里跑 44 个阶段 1 规则场景（开始/结束、命中、冷却、四种敌人、分裂、连锁、压力测试）。
- npm run preview:build：重新生成浏览器预览包。

这些都不是编辑器编译，也不能代替 Cocos 预览。

## 在 Cocos Creator 中打开（尚未执行）

1. 安装 Cocos Dashboard，下载 **Cocos Creator 3.8.8**。
2. 导入本仓库根目录。首次打开会生成 library/、temp/、local/，并给新脚本补 .meta。
3. 打开 assets/scenes/Main.scene 并预览。场景仍使用阶段 0 的 Boot 节点和 Boot.ts.meta（uuid 8a9a15c7-e8dd-4522-a642-e6338132a5b9），场景文件本身没有改。
4. 编辑器若写回设置文件的迁移号，保留编辑器的结果。

tsconfig.json 继承 ./temp/tsconfig.cocos.json，该文件要等编辑器打开项目后才会出现。

## 构建（尚未执行）

    CocosCreator.exe --project <本仓库绝对路径> --build "platform=web-mobile;debug=true"
    CocosCreator.exe --project <本仓库绝对路径> --build "platform=wechatgame;debug=true"

微信构建需要小游戏 AppID。阶段 4 之前不要把广告位 ID 写进仓库。

## 目录

    assets/
      scenes/Main.scene          基础场景（Canvas 720×1280 + Camera + Boot）
      scripts/boot/Boot.ts       阶段 1 的 Cocos 画面与点击输入
      scripts/core/              GameConfig（数值）、GameState（回合状态）、EventManager（事件）
      scripts/gameplay/          GameSimulation、PlayerCore、Enemy、EnemyManager、Shockwave、Explosion（连锁队列）、CollisionManager
      scripts/systems/ ads/ platform/ ui/   空，留给后续阶段
      prefabs/ textures/ effects/ audio/
    preview/                     浏览器预览：index.html、preview-main.ts、生成的 overkill-preview.js
    settings/v2/packages/        设计分辨率与 Empty(2D) 模块配置
    tools/                       离线检查、规则测试、预览打包，不参与 Creator 构建

## 阶段 0 的环境记录

阶段 0 在 Linux 虚拟机上完成（Ubuntu 24.04.5 LTS，Node v22.24.0）。Cocos Creator 3.8 官方只有 Windows 和 macOS 版本，Linux 上无法运行编辑器。工程使用 Creator 3.8.8 Windows 包里的 Empty(2D) 模板。阶段 0 时没有打开编辑器、没有预览、没有构建。

## 已验证 / 未验证

已实际验证（Windows 11，Node v24.14.0）：

- cd tools && npm run verify 通过：结构检查、tsc 类型检查、44/44 规则测试、预览打包。
- 用无头 Chrome 以 file:// 打开 preview/index.html，通过 DevTools 协议模拟点击：开始一局、放出冲击波、冷却中点击无效、持续点击可以消灭四种敌人并触发分裂和爆炸、不点击时约 9 秒后核心被摧毁进入“核心被摧毁”、再点击开始第 2 局。页面无脚本错误。保存了截图（截图不在仓库里）。

未验证：

- 在 Cocos Creator 中打开工程、运行 Main.scene、编辑器内编译。
- web-mobile 或 wechatgame 构建。
- 微信开发者工具、真机、触屏。
- 浏览器预览只在桌面无头 Chrome 中用鼠标事件点过，没有在手机浏览器上试过。

## 已知问题

- Cocos 画面（Boot.ts）没有实际运行过，只能确认类型检查通过。
- 新增脚本还没有 .meta，第一次用编辑器打开时会生成。
- 敌人碰到核心时直接消失，不触发爆炸或分裂。这是阶段 1 的选择，可以调整。
- 阶段 1 的生成是固定间隔、固定比例、最多 24 个敌人，没有难度递增（阶段 2）。
- 阶段 1 的数值除任务书给出的调试值外都是临时值。

## 你需要准备的内容（后续阶段）

- Cocos Creator **3.8.8**（Windows 或 macOS），用来确认场景能运行。
- 微信小游戏账号与 AppID（阶段 4）。
- 流量主资格与激励视频广告位 ID（阶段 4）。
- 上架材料（阶段 5）。
