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
| 背包 / 图鉴 / 存档面板 | `src/client/ui/`、`WorldScene.openBag/openDex/openSave` | 面板都是独立 Container，`ESC` 走 `closeTopPanel()` 逐层关 |
| 地图绘制、野生怪刷新点 | `src/client/scenes/WorldScene.ts` | `drawMap()` / `GRASS_PATCHES` / `anchorForSlot()` |
| 野怪待机与游荡行为 | 同上 | `moveWilds()` |
| 战斗 HUD、血条、名牌 | 同上 | `createHUD()` / `updateFloatingBars()` / `refreshBattle()` |
| 背包 / 图鉴面板 | 同上 | `openBag()` / `openDex()`（纯 Canvas 手绘，无 DOM） |
| 开局队伍与野生怪等级 | `src/client/scenes/BootScene.ts` | `create()` |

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

---

## 4. 一改就影响全局的数值

这些数字散落在代码里，改动前先看一眼它们现在代表什么手感。

| 常量 | 值 | 改了会怎样 |
|---|---|---|
| `TICK_MS` | `1000/30` ≈ 33.3ms | 战斗逻辑步长。改小更平滑但更吃 CPU；改大冷却判定变粗 |
| `GLOBAL_CD_MS` | 450 | 两次动作的最小间隔。这是「手速上限」，改小手感更快也更乱 |
| `SP_PER_SECOND` | 12 | 技能资源回复速度，直接决定战斗节奏快慢 |
| `LOG_MAX` | 40 | 战斗日志保留行数 |
| `IDLE_BOB_AMP` / `IDLE_BOB_SPEED` | 2.0 / 2.6 | 站着的上下起伏幅度与频率 |
| `WALK_BOB_AMP` / `WALK_BOB_SPEED` | 3.0 / 9 | 走路颠簸，故意比待机明显 |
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
野怪位置原来是 `rng` 随机撒的，刷新时 seed 相同 → 落到同一格 → 名字标签互相盖住。现在用 `anchorForSlot(i)`：按索引从 `GRASS_PATCHES` 里取**唯一固定锚点**，再叠加 ±8px 抖动。2 列 × 间距 0.5，3 列会太挤。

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

测试：`node` 直接跑 `tests/save.test.ts`（esbuild 打包后执行，40+ 条断言），覆盖往返、脏档、非法输入。

---

## 7. 下次开工的优先级（P0，按顺序）

这两件是「影响可玩性」的，做完再谈内容量。详细论证见 `设计文档.md` 第六节。

1. **商店** —— `ITEMS` 里每个道具都已经有 `price` 字段了，只缺一个买卖界面和「金币」来源（打赢给钱 / 卖怪）。
2. **箱子管理界面** —— `player.box` 已经在存数据了，但玩家看不到、也换不进球队伍，抓多了等于黑洞。

> **存档已做完（2026-11-30）**：本地自动存档 + `K` 面板（概况 / 立即存档 / 重新开始）。**导出导入功能用户明确说暂时不做**，别再主动加——真要加时注意 `pickSaveFile()` 的取消判定坑（`change` 与 `focus` 的竞态）。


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
