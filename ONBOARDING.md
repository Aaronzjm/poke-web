# 接手须知（给新电脑 / 新对话 / 新 AI）

这份文件存在的唯一理由：**代码能带走，记忆带不走。**

换一台电脑后，`src/` 里的东西一行不少，但「为什么要这么写」「哪些参数动不得」「上次踩了什么坑」「下一步打算做什么」全在人的脑子里。这份把它们落到文件里。

> 读的顺序：`README.md`（怎么跑）→ **本文件**（怎么改）→ `设计文档.md`（为什么这么设计）

---

## 0. 三份文档各管什么，别重复读

| 文件 | 回答的问题 | 什么时候读 |
|---|---|---|
| `README.md` | 怎么启动、按键操作、目录结构 | 第一次跑起来 |
| **`ONBOARDING.md`（本文件）** | 环境、约定、坑、调参位置、下一步 | **每次开工前** |
| `设计文档.md` | 设计理念、机制取舍、已完成/未完成清单 | 要动架构或加系统时 |
| `跨电脑开发指南.md` | Git / bundle / 压缩包三种搬法 | 只在换机器时读一次 |

---

## 1. 环境快照（换电脑后按这个核对）

| 项 | 本机实测值 | 说明 |
|---|---|---|
| OS | Windows 11 | 路径用 `E:\game\poke-web`，别的盘也行 |
| Node | **v22.22.2** | Vite 7 要求 ≥ 20.19 或 ≥ 22.12，别装 18 |
| npm | 10.9.7 | |
| 包管理器 | **只用 npm** | 仓库里有 `package-lock.json`，别用 yarn/pnpm 混装 |
| 运行时依赖 | 只有 `phaser@^4.2.1` | 全项目 3 个包，**不要随手加依赖** |
| Git 用户 | `zjmHome` / `a645990059z@qq.com` | 这是**全局**配置，新电脑要重新设 |
| 远程 | `origin`=GitHub，`gitee`=国内备份 | `git remote -v` 核对 |
| 开发地址 | `http://127.0.0.1:5173/` | 端口写死在 `vite.config.ts` |
| 画布尺寸 | 960 × 540，`Scale.FIT` | **所有写死的坐标都基于这个尺寸** |

新电脑上第一次的三条命令：

```bash
npm config set registry https://registry.npmmirror.com   # 国内加速，可选
npm install
npm run dev
```

`npm run build` 会先跑 `tsc --noEmit`，**类型不通过就打不出包**，所以提交前跑一次等于自动自检。

---

## 2. 改东西去哪儿（代码地图）

不是目录树，是「我想改 X，该打开哪个文件」。

| 想改 | 文件 | 位置线索 |
|---|---|---|
| 伤害公式、暴击、等级经验 | `src/shared/damage.ts` | `calcDamage()` / `expToNext()` / `gainExp()` |
| 战斗节奏（ tick、冷却、SP 回复） | `src/shared/battle.ts` 顶部 | `TICK_MS` / `GLOBAL_CD_MS` / `SP_PER_SECOND` |
| 敌方 AI 出招倾向 | `src/shared/battle.ts` | `step()` 里的 AI 分支（70% 用普攻） |
| 捕捉概率 | `src/shared/battle.ts` | `tryCatch()` |
| 加怪 / 加技能 / 加道具 / 相克表 | `src/shared/data.ts` | 三个 `Record` 常量，加完就自动进游戏 |
| 存档字段 | `src/shared/save.ts` | 见下面第 6 节，**有硬规矩**；清洗逻辑在 `sanitizePlayer()` |
| 背包 / 图鉴 / 存档面板 | `src/client/ui/`、`WorldScene.openBag/openDex/openSave` | 面板都是独立 Container，纯 Canvas 手绘无 DOM；`ESC` 走 `closeTopPanel()` 逐层关 |
| **金币怎么赚、怎么花** | `src/shared/shop.ts` | 全部规则。`START_MONEY` / `SELL_RATIO` / `buyItem()` / `sellItem()` / `sellMonster()` |
| **商品价格** | `src/shared/data.ts` | 每个道具的 `price` 字段，改完商店自动生效（`buyPrice()` 直接读它） |
| **卖精灵值多少钱** | `src/shared/shop.ts` | `sellMonsterPrice()`，`√等级 × 28 × 种族值系数`，非线性防刷 |
| **队伍 ⇄ 箱子怎么搬** | `src/shared/shop.ts` | `moveToBox()` / `moveToParty()`，「队伍不能空」「不能超 6 只」都在这拦 |
| 商店面板（买/卖） | `src/client/ui/ShopPanel.ts` | 两个 tab；`buildBuyList()` / `buildSellList()`；钱不够置灰 |
| 箱子面板 | `src/client/ui/BoxPanel.ts` | 左队伍右箱子；`drawMonsterRow()` 画一行；`refresh()` 全量重画 |
| **地图怎么画、野生怪刷新点** | `src/client/scenes/WorldScene.ts` | `drawMap()` / `spawnWilds()`；草丛锚点算法在 `shared/zonegen.ts` 的 `anchorForSlot()` |
| **地图数据（坐标、草丛、出口、怪种）** | `src/shared/zones.ts` | `ZONES` 里 4 个 `Zone` 对象。改坐标/加草丛/加出口都只动这里 |
| **区域抽怪、等级夹紧、出口命中** | `src/shared/zonegen.ts` | `rollZoneWilds()` / `linkAt()` / `partyAvgLevel()` |
| **切图逻辑** | `WorldScene.travelTo()` | 销毁旧野怪 → `drawMap()` → 落点 → 重新 `spawnWilds()` → 存档 |
| 野怪待机与游荡行为 | 同上 | `moveWilds()` |
| 战斗 HUD、血条、名牌 | 同上 | `createHUD()` / `updateFloatingBars()` / `refreshBattle()` |
| **精灵本体的形变动画** | `src/client/fx/SpriteRig.ts` | 全部。`applyDeform()` 逐顶点写形变，`setPose()` 切六种姿态 |
| **攻击特效（按属性分流）** | `src/client/fx/AttackFx.ts` | 入口 `play(element, from, to, power)`；11 个私有方法一属性一个 |
| **异常状态特效（贴身上）** | `src/client/fx/StatusFx.ts` | `setStatus()` 差量切换；每个状态一个 `buildXxx()` |
| 一次出招怎么演（姿态 + 特效 + 命中） | `WorldScene.playMoveFx()` | 由 `battle.onMove` 回调进来，玩家/野怪同一条路径 |
| 开局队伍与野生怪等级 | `src/client/scenes/BootScene.ts` | `create()`，抽怪走 `rollZoneWilds(getZone(player.zone), ...)` |

判断标准只有一条：**这条规则会不会影响「战斗结果」？** 会 → 放 `shared/`；只是「看起来怎样」→ 放 `client/`。

---

## 3. 硬性约定（违反会埋雷，不是风格问题）

1. **禁止 `Math.random()`。** 全项目只用 `shared/rng.ts` 的 `RNG`（mulberry32）。理由：以后接联机，双端必须算出同一个暴击，用系统随机就永远对不齐。
2. **禁止浮点累加算时间。** 战斗时间只来自 `state.tick * TICK_MS`。累加 `delta` 迟早会因为精度漂移出现「冷却偶尔早一帧」。
3. **`shared/` 不许 import phaser。** 它必须是纯 TypeScript，将来要被 Node 服务器直接 import。想在里面 `console.log` 可以，想 `import Phaser` 不行。
4. **战斗规则不许写进 `WorldScene`。** 界面层只做两件事：每帧调 `step(battle, TICK_MS)`，按键时调 `applyInput(battle, {...})`。任何「如果速度大于…就多打一下」的逻辑都必须回 `shared/`。
5. **不要新增运行时依赖。** 现在整个游戏只有一个 `phaser`。加一个 UI 框架、一个动画库，换来的是一堆跟 Phaser 生命周期打架的问题。
6. **所有坐标按 960×540 设计。** 加 UI 前先想清楚 `Scale.FIT` 缩放下鼠标点击要换算（见第 5 节第 1 条坑）。
7. **调参只改常量，不改公式。** 手感不对先动 `TICK_MS` / `GLOBAL_CD_MS` / `SP_PER_SECOND` / 伤害系数这几个数，改公式会让已有存档的数值平衡一起崩。
8. **特效不参与任何判定。** `fx/` 三个文件只读 `shared/` 的状态来「演」，不许反向写 `monster.status`、不许算伤害。判断逻辑全在 `shared/`，渲染层看结果画图。
9. **精灵不是 Container。** `SpriteRig` 内部是 Mesh2D，塞进 Container 会静默不渲染。要移动精灵就 `rig.setPosition()`，名牌/热区/阴影跟着手动同步（见第 5 节 ⑩）。
10. **经济规则不许写进面板。** 买卖、定价、能不能搬箱子全在 `shared/shop.ts`，面板只做「调函数 → 把结果画出来」。`TradeResult { ok, msg, delta }` 就是界面唯一需要知道的契约——`delta` 用来看是否显示 +/-, `ok` 决定要不要 `onChange` 刷新和存档。
11. **面板全量重画，不做增量同步。** 商品不到 20 个，`refresh()` 里 `removeAll(true)` 再重建，比写「哪个格子该更新」省事且不会漏。这条对 `ShopPanel` / `BoxPanel` 都适用。

---

## 4. 一改就影响全局的数值

这些数字散落在代码里，改动前先看一眼它们现在代表什么手感。

| 常量 | 值 | 改了会怎样 |
|---|---|---|
| `TICK_MS` | `1000/30` ≈ 33.3ms | 战斗逻辑步长。改小更平滑但更吃 CPU；改大冷却判定变粗 |
| `GLOBAL_CD_MS` | 450 | 两次动作的最小间隔。这是「手速上限」，改小手感更快也更乱 |
| `SP_PER_SECOND` | 12 | 技能资源回复速度，直接决定战斗节奏快慢 |
| `LOG_MAX` | 40 | 战斗日志保留行数 |
| `SpriteRig.BASE_SIZE` | 40 | 形变网格的基准边长，所有形变幅度按它换算 |
| `SpriteRig` 网格密度 | 6 × 6 | 顶点太少形变发硬，太多每帧改写成本上去。**改这个只动 `COLS`/`ROWS`** |
| `SpriteRig` 呼吸/摇摆幅度 | `breatheAmp` 0.012 / `swayAmp` 1.1 | `applyDeform()` 里各姿态自己覆盖，改之前先看清是哪一段 |
| 出招/受击姿态持续 | 420 / 300 ms（变化技 180） | `playMoveFx()` 里的 `setPose(pose, duration)` |
| `AttackFx` 规模系数 | `0.7 + power/120`，夹 0.7–1.9 | 威力 40 是 1.0 基准，大招自动更大 |
| 野怪移动间隔 | `rng.int(2600, 7000)` ms | 待机多久挪一步 |
| 野怪单步距离 | 18–46 px | 一步走多远，速度写死 34px/s |
| 野怪数量 | 7 | `BootScene` 里循环次数，加多会挤 |
| 地图尺寸 | 960 × 540（与画布同大，不滚动） | 道路宽 48px，`drawMap()` 里的 `fillRect` |

---

## 5. 踩过的坑（照抄结论，别自己再试一遍）

**① 鼠标点击位置算错，点了没反应**
`Scale.FIT` + `CENTER_BOTH` 会把画布缩放并居中。任何 `pointerdown` 里用 `pointer.x/y` 前，必须用 `camera.getWorldPoint()` 或者按 `scale.displayScale` 换算。之前误判成「按钮没接上事件」，实际是坐标算错，点到了旁边的球按钮上。

**② 战斗时名牌和浮动血条叠字**
开战时把野怪的 `label`（Text）`setVisible(false)`，战斗结束再恢复。不给它隐藏会跟血条数字重叠成一团。

**③ 刷新后野怪全挤在一个点**
野怪位置原来是 `rng` 随机撒的，刷新时 seed 相同 → 落到同一格 → 名字标签互相盖住。现在用 `anchorForSlot(zone, i)`（在 `shared/zonegen.ts`）：按索引从该地图的 `grassPatches` 里取**唯一固定锚点**，再叠加 ±8px 抖动。2 列 × 间距 0.5，3 列会太挤。

**④ 队伍头像第一格被画布裁掉**
头像容器半宽 29px，`x=16` 时左边缘跑到 -13，直接被裁。现在起点是 `x = 36 + i*62`、`y = 76`。

**⑤ 存档换台电脑就没了**
localStorage 按 **origin** 隔离（协议+域名+端口）。换机器、换端口、换浏览器都是新存档。这是目前唯一「不做会丢数据」的问题，见第 7 节。

**⑥ GitHub 推送报 `CRYPT_E_REVOCATION_OFFLINE`**
Windows 的 schannel 后端做证书吊销检查时连不上。`http.schannelCheckRevoke=false` 没用，必须换后端：
```bash
git -c http.sslBackend=openssl push
```
SSH（22 端口）比 HTTPS 稳，日常推荐 SSH。

**⑦ `node_modules` 千万别拷**
里面是平台绑定的二进制（esbuild/rollup 的 `.exe`/`.node`）。拷到另一台机器可能直接报错。靠 `package-lock.json` 重建就行。

**⑧ 统计 `data.ts` 里到底有多少只怪，grep 数不准**
多行对象让 `grep -c` 的结果偏小。可靠办法是打包出来数：
```bash
npx esbuild src/shared/data.ts --bundle --format=esm --outfile=/tmp/data.mjs
node -e "import('/tmp/data.mjs').then(m=>console.log(Object.keys(m.SPECIES).length, Object.keys(m.MOVES).length))"
```

**⑨ 不要相信「按钮点了没反应」这句话**
之前判断过两次，一次是坐标错，一次是「没能逃走！」——那是概率判定失败，不是 bug。先看战斗日志里有没有输出。

**⑩ Mesh2D 的四条硬约束（形变精灵全靠它）**
Phaser 4.2 的 `add.mesh2d()` 能逐顶点改形，但有四个不会报错、只会显示错的地方，全部写在 `SpriteRig.ts` 顶部注释里：
1. **`indices` 必须按 `TL,BL,TR` + `BL,TR,BR` 提交**。渲染器 `SubmitterMeshToQuad._submitQuad(a,b,c,d)` 按 `a=TL, b=BL, c=TR, d=BR` 取角，顺序错了贴图会被拉成斜的，**不报错**。
2. **绝对不能放进 Container**。放进 Container 后完全不渲染，静默失败、控制台干净。所以精灵、名牌、点击热区、阴影全部是平级对象，靠 `setPosition()` 手动同步。`WildEntity` 的注释写明了这条，别再想「塞进一个容器里管位置」。
3. **必须手写 `setSize(w,h)`**。Mesh2D 不从顶点推导尺寸，`width/height` 是 0 时 `setOrigin()` 完全失效。
4. **`vertices` 每帧会被渲染器原地改写成屏幕坐标**。要形变必须自己留一份 `baseVerts` 副本，每帧从副本重算，直接读 `mesh.vertices` 当基准会越改越歪。

另外 `setVertexRoundMode('off')` 要开，否则顶点取整让形变出现抖动。

**⑪ `Graphics` 的三条陷阱**
1. **alpha 不能逐点渐变**。`fillPath()` 只认最后一次 `fillStyle`，同一路径里给不同点设不同 alpha 是无效的。想要渐变尾巴就**逐段 `fillStyle + beginPath + fillPath`**，一段一个色。
2. **`setScale` 必须写在 `tweens.add` 之前**。写在后面会被 tween 的起始值覆盖，看起来像「缩放没生效」。
3. **默认 `add.graphics()` 原点在 (0,0)**，用绝对坐标画完再 tween `scale`，会绕画布左上角放大，整个图形飞出屏幕。正解是 `add.graphics({ x, y })` + 用局部坐标绘制，只 tween 位置不 tween 缩放。

**⑫ headless 截图验收特效，有两个工具级陷阱**
1. **`--virtual-time-budget` 只推进 `setTimeout`，不推进 rAF。** Phaser 默认主循环走 rAF，虚拟时钟下几乎不动，于是「页面加载完了但 `step()` 从没跑过」，`?demo=1` 看起来没触发战斗、`delayedCall` 也不触发。验收页要给 `fps: { forceSetTimeOut: true, target: 60 }` 让主循环走 `setTimeout`，才能真跑起来。
2. **短命特效（300–600ms）截不到。** 「跑到 X 毫秒取一张图」和「特效只活半秒」天然对不上。做法是在验收页用 `setInterval(350)` 循环反复触发出招/状态，随便哪一帧都能截到。
3. 顺带的：Chrome 原生程序**不认 Git Bash 的相对路径**，`--screenshot` 必须给 `E:/...` 绝对路径；`canvas.toDataURL()` 需要 `render: { preserveDrawingBuffer: true }`；40px 的精灵区域要裁出来放大到 500px+ 才看得清电弧/Z 字的实际落点，看 140px 全图目视一定漏。

**⑬ 测状态特效别直接调 `setStatus()`**
`refreshBattle()` 每帧都会按 `monster.status` 重新同步，直接调 `statusFx.setStatus()` 会被立刻覆盖回 `none`。要测就改**逻辑状态**：`monster.status = xxx` 且**同时把 `statusTurns` 设成 99**——否则 `tickStatus()` 会当场判定「醒了过来」，睡眠/中毒立刻被清掉。

**⑭ 从队伍里删怪，出场位会被连续修正两次**
`player.party.splice()` 之后，`activeIndex` 的修正是三个互相干扰的分支：越界夹取、删的就是场上那只、删的在前面导致索引偏移。写错顺序就会「先夹到 1，再被 `--` 减到 0」，指到错误的怪身上。

正确顺序是**先用 splice 前的 `inParty` 判断关系，再夹取**：

```ts
const removedBeforeActive = inParty < player.activeIndex;
const removedActive = inParty === player.activeIndex;
player.party.splice(inParty, 1);

if (removedActive) {
  const alive = player.party.findIndex((m) => m.hp > 0);
  player.activeIndex = alive >= 0 ? alive : 0;
} else if (removedBeforeActive) {
  player.activeIndex--;
}
if (player.activeIndex >= player.party.length) player.activeIndex = player.party.length - 1;
```

**顺序反了就会出错，顺序对了才对**——所以越界夹取要放最后。

**⑮ 「PP 够不够用」别拿招式最大值来兜底**
`isUsable()` 最初写成 `s.pp > 0 || (MOVES[s.moveId]?.pp ?? 0) > 0`，后半段恒为真（合法招式的最大 PP 必然 > 0），结果 PP 全空的怪也被判成「可用」，箱子界面标不出灰。正确写法只看当前值：`m.hp > 0 && m.moves.some((s) => s.pp > 0)`。
这类「拿上限当兜底」的错误在写资源判定时特别容易犯，因为看起来像在「防御性地多查一个条件」。

**⑯ 出口必须是双向的，出生点不能压在出口上（两条都会把玩家卡死）**
多地图上线时踩了两个静默死锁：

1. **单行道**：`lakeside → cavern` 有路，但 `cavern` 里没写回 `lakeside` 的口。从湖边进了洞窟就永远出不来（只能靠清档）。是 `tests/zones.test.ts` 第 [2] 组抓出来的，不是肉眼发现的。
2. **出生点压在出口矩形上**：`linkAt()` 在 `movePlayer()` 末尾每帧判定，落点若正好在 link 矩形内，进图那一帧就立刻再切一次图 → 两张图之间来回弹。`meadow→cavern` 原本落点 `y=40`，正好在 cavern 北口（`y=12,h=34`，到 46）里。

**这两类错误在浏览器里表现为「像卡了一下」，靠手动试很容易漏**。所以直接把规则写成了断言：出口双向、落点不在任何 link 内、落点在可行走区、link 不压 HUD。加地图时先跑 `npm run test:zones`。

**⑰ 地图配色要拉开明度差，别只看色相**
洞窟第一版 `ground: 0x4a4442` / `grass: 0x5a4a3a`，色相不同但明度几乎一样，截图里「哪块能遇敌」完全看不出来。改成 `0x413b39` / `0x6e5c44` 后才分清。
同理，**装饰块要避开十字小径**：湖畔的湖原本是 `x:300,w:360` 一整块，被 `x 458–502` 的纵向小径劈成两半，看着像渲染错位。拆成左右两片水塘就正常了。

---

## 6. 存档格式：加字段有硬规矩

`src/shared/save.ts` 的 `SaveData` 带 `version: 1`。**给 `PlayerState` 加字段时，必须在 `loadGame()` 里写 `??=` 兜底**，否则老存档读出来是 `undefined`，一访问就崩。

现在所有兜底集中在 **`sanitizePlayer()`** 一个函数里（2026-11-30 重构），加字段只改这一处，不用再散在 `loadGame()` 里。它负责：

- `player.pokedex` / `badges` / `wins` / `items` 缺了补默认值，`items` 里的未知 id 直接删（否则背包会出空格）
- 每只怪 `iv` / `ev` / `nature` / `status` / `exp` / `moves` 逐项夹紧：等级 1–100、IV 0–31、EV 0–252、数量非负
- 未知 `moveId` 回退成 `tackle`，未知 `speciesId` 回退成 `pikachu`（**这条以前没有，会崩**）
- 出场位越界自动夹回，出场那只倒下了自动换一只活的
- 血量按「旧 hp / 旧 maxHp 的比例」还原到新 maxHp；`hp = 0` 保留倒下状态，不会白送满血

**血量还原有个已知局限**：如果老存档的 `maxHp` 是用别的公式算出来的（比如改过 `recalcStats`），按比例缩放会失真。正常玩不会遇到，除非你动过种族值/公式。

**改 `version` 号意味着老存档直接作废**，除非你写迁移函数。不到万不得已别动它。

测试：`npm test` 会连跑两个文件（`tests/save.test.ts` + `tests/shop.test.ts`），共 **97 条断言**。前者覆盖存档往返、脏档、非法输入；后者覆盖买卖边界、钱不够、卖最后一只、出场位修正、PP 全空判定。

> **`tsconfig.json` 只检查 `src/`，不检查 `tests/`**。所以给 `PlayerState` 加字段后，哪怕 `tests/` 里的手工构造对象缺这个字段，`tsc` 也不会报错——但运行时可能读出 `undefined`。加字段时顺手搜一下 `tests/` 里的 `fresh()`。

---

## 7. 下次开工的优先级（P0，按顺序）

**P0 三项已全部完成**（存档 2026-11-30，商店与箱子 2026-12-02，多地图 2026-12-02）。下一步从这里挑：

1. **NPC 与剧情** —— 地图有了骨架，现在缺「为什么去下一张图」。可以先做「卖药的商人」和「挡路的训练家」，把四张图串成一条线。
2. **音效** —— 每次出招都是静音，打击感差一截。
3. **道馆 / 徽章** —— `badges` 字段一直是 0，可以做「打赢道馆给徽章 + 解锁高级图」。

> **已完成记录**：
> - **存档（2026-11-30）**：本地自动存档 + `K` 面板（概况 / 立即存档 / 重新开始）。**导出导入功能用户明确说暂时不做**，别再主动加——真要加时注意 `pickSaveFile()` 的取消判定坑（`change` 与 `focus` 的竞态）。
> - **金币 + 商店 + 箱子（2026-12-02）**：`shared/shop.ts` 纯规则层 + `ShopPanel` / `BoxPanel` 两个面板。金币来源是打赢掉落、卖道具、卖精灵；`M` 开商店、`X` 开箱子，战斗中禁止打开。
> - **多地图与传送（2026-12-02）**：`shared/zones.ts`（4 张图的数据）+ `shared/zonegen.ts`（抽怪/等级夹紧/出口判定）+ 踩出口即 `travelTo()`。四张图串环（草原 → 湖畔 → 洞窟 → 海滨 → 草原），等级 3–45，`tests/zones.test.ts` 106 条断言守住连通性与落点合法性。地图与坐标进存档。

之后才是 P1 内容量（怪种、地图、NPC）、P2 系统深度（特性/携带道具/EV/能力等级/冰冻）、P3 联机（Colyseus 直接复用 `shared/`）。

---

## 8. 已知的「有结构没逻辑」

这些字段/分支看着像做完了，其实没接线。**别以为改个数值就能生效**：

| 位置 | 现状 |
|---|---|
| `Monster.ability`、`heldItem`、`ev` | 有字段、有兜底，**没有任何逻辑读它** |
| `Combatant.stages` | 能力等级结构在，加减成逻辑没写 |
| `data.ts` 的 `iceBeam` | 没挂 `effect: 'freeze'`，冰冻状态实际拿不到 |
| `battle.ts` 的 `switch` 分支 | 返回「单机原型暂不支持换怪」，和客户端 `switchTo()` 重复且矛盾 |
| 18×18 相克表 | 数据完整，但 20 只怪只用到 8 个属性 |
| 威力 0 的变化技 | 只有 3 个，基本没做 |
| `src/shared/battle.ts:295` | 上面说的 `switch` 那个「暂不支持」就在这里 |
| `dist/` 的 1.4MB 单包 | Phaser 全量打进一个 chunk，构建有 500KB 警告，不影响运行 |

---

## 9. 在新电脑上怎么让 AI 接上（省事的做法）

不要从头口述需求。在新电脑的对话里直接说：

> 读一下 `E:\game\poke-web\ONBOARDING.md` 和 `设计文档.md`，然后我要接着做存档导出按钮。

这三份文件里的信息足够让任何一次新对话恢复到「知道这个项目怎么想、哪里不能碰、下一步做什么」的状态。这也是这份文档存在的意义——**把上下文写进仓库，而不是留在聊天记录里。**
