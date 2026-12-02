// 纯逻辑自检：不依赖浏览器，用 esbuild 打包后 node 直接跑
// 覆盖 存档往返（存档→读档）、脏数据兜底、非法输入拒绝
import { sanitizePlayer, parseSaveText } from '../src/shared/save';
import { createMonster, expToNext } from '../src/shared/damage';
import { RNG } from '../src/shared/rng';
import type { PlayerState } from '../src/shared/types';
import { DEFAULT_ZONE } from '../src/shared/zones';

let pass = 0, fail = 0;
function ok(cond: boolean, name: string, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

const rng = new RNG(12345);
const fresh = (): PlayerState => ({
  party: [createMonster('pikachu', 8, rng, 'p0'), createMonster('bulbasaur', 7, rng, 'p1')],
  box: [createMonster('charmander', 5, rng, 'b0')],
  items: { poke: 3, potion: 2 },
  activeIndex: 1,
  pokedex: { pikachu: { seen: true, caught: true, count: 1 } },
  badges: 2,
  wins: 17,
  money: 500,
  zone: 'cavern',
  posX: 300,
  posY: 200,
});

console.log('\n[1] 存档 → 读档 往返');
{
  const p = fresh();
  p.party[0]!.hp = Math.floor(p.party[0]!.maxHp / 2);
  const text = JSON.stringify({ version: 1, savedAt: Date.now(), player: p });
  const back = parseSaveText(text)!;
  ok(!!back, '解析成功');
  ok(back.party.length === 2, '队伍 2 只');
  ok(back.box.length === 1, '箱子 1 只');
  ok(back.wins === 17, '胜场保留');
  ok(back.badges === 2, '徽章保留');
  ok(back.activeIndex === 1, '出场位保留');
  ok(back.items.poke === 3, '道具数量保留');
  const ratio = back.party[0]!.hp / back.party[0]!.maxHp;
  ok(Math.abs(ratio - 0.5) < 0.05, '半血按比例还原', `ratio=${ratio.toFixed(3)}`);
  ok(back.party[0]!.iv.hp === p.party[0]!.iv.hp, 'IV 保留');
  ok(back.party[0]!.nature === p.party[0]!.nature, '性格保留');
  ok(back.party[0]!.moves.length > 0, '招式保留');
  ok(back.pokedex.pikachu?.caught === true && back.pokedex.pikachu?.count === 1, '原有图鉴条目保留');
  ok(back.pokedex.bulbasaur?.caught === true, '队员自动补进图鉴');
  ok(back.pokedex.charmander?.caught === true, '箱子成员自动补进图鉴');
}

console.log('\n[2] 满血档读回来仍是满血');
{
  const p = fresh();
  const back = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: p }))!;
  ok(back.party.every((m) => m.hp === m.maxHp), '所有人都满血');
}

console.log('\n[3] 倒下的怪读回来仍然倒下');
{
  const p = fresh();
  p.party[0]!.hp = 0;
  p.activeIndex = 0;
  p.party[1]!.hp = 0;
  const back = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: p }))!;
  ok(back.party[0]!.hp === 0, '倒下状态不被重置成满血');
  ok(back.party[1]!.hp === 0, '第二只也仍是倒下');
}

console.log('\n[4] 脏数据兜底');
{
  const bad = {
    version: 1,
    player: {
      party: [
        { speciesId: 'pikachu', level: 999, hp: 99999, maxHp: 30, moves: [{ moveId: 'notExist', pp: 999 }] },
        { speciesId: 'deletedMon', level: -5, hp: 0 },
      ],
      box: 'notAnArray',
      items: { poke: -3, fakeItem: 99, potion: 'abc' },
      activeIndex: 77,
      badges: 999,
      wins: -1,
      pokedex: null,
    },
  };
  const back = parseSaveText(JSON.stringify(bad))!;
  ok(!!back, '脏档仍能载入');
  ok(back.party[0]!.level === 100, '等级夹到 100');
  ok(back.party[0]!.hp <= back.party[0]!.maxHp, 'HP 不超过上限');
  ok(back.party[0]!.moves[0]!.moveId === 'tackle', '未知招式换成撞击');
  ok(back.party[1]!.speciesId === 'pikachu', '未知物种换成皮卡丘');
  ok(back.party[1]!.level === 1, '负等级夹到 1');
  ok(back.box.length === 0, '非数组箱子置空');
  ok(back.items.poke === 0, '负数数量归零');
  ok(back.items.fakeItem === undefined, '未知道具被清掉');
  ok(back.items.potion === 5, '非数字数量用默认值');
  ok(back.activeIndex === 0, '越界出场位修正（0 号活着）');
  ok(back.badges === 8, '徽章夹到 8');
  ok(back.wins === 0, '负胜场归零');
  ok(!!back.pokedex.pikachu, 'null 图鉴被补全且含队员');
}

console.log('\n[5] 出场怪倒下时自动换活着的');
{
  const p = fresh();
  p.party[1]!.hp = 0;
  p.activeIndex = 1;
  sanitizePlayer(p);
  ok(p.activeIndex === 0, '自动切到活着的 0 号');
}

console.log('\n[6] 非法输入一律拒绝而不是抛错');
{
  ok(parseSaveText('') === null, '空字符串');
  ok(parseSaveText('这不是 json') === null, '非 JSON');
  ok(parseSaveText('{}') === null, '空对象');
  ok(parseSaveText('{"version":1}') === null, '没有 player');
  ok(parseSaveText('{"player":{"party":[]}}') === null, '空队伍');
  ok(parseSaveText('null') === null, 'null');
  ok(parseSaveText('[1,2,3]') === null, '数组');
}

console.log('\n[7] 升级经验表仍然可用（回归）');
{
  ok(expToNext(10) > expToNext(9), '经验需求随等级递增');
}

console.log('\n[8] 金币存档与兜底');
{
  const p = fresh();
  const back = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: p }))!;
  ok(back.money === 500, '金币原样保留');

  // 老存档没有 money：必须兜 0，不能兜启动资金，否则每次读档都能白拿 500
  const legacy = fresh() as unknown as Record<string, unknown>;
  delete legacy.money;
  const old = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: legacy }))!;
  ok(old.money === 0, '老存档缺 money 兜底为 0（防读档刷钱）');

  const dirty = { ...fresh(), money: -999 } as PlayerState;
  const fixed = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: dirty }))!;
  ok(fixed.money === 0, '负金币归零');

  const huge = { ...fresh(), money: 1e20 } as PlayerState;
  const capped = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: huge }))!;
  ok(capped.money === 999_999_999, '金币上限夹紧');
}

console.log('\n[9] 地图与坐标存档');
{
  const p = fresh();
  const back = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: p }))!;
  ok(back.zone === 'cavern', '所在地图保留');
  ok(back.posX === 300 && back.posY === 200, '玩家坐标保留');

  // 老存档没有 zone / posX / posY：不能崩，要落到默认地图中央
  const legacy = fresh() as unknown as Record<string, unknown>;
  delete legacy.zone; delete legacy.posX; delete legacy.posY;
  const old = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: legacy }))!;
  ok(old.zone === DEFAULT_ZONE, `老存档缺 zone 兜底到默认地图（实际 ${old.zone}）`);
  ok(old.posX === 480 && old.posY === 285, '老存档坐标兜底到地图中央');

  // 存档里写了个不存在的地图 id：拉回默认地图，否则进图后找不到区域
  const bogus = { ...fresh(), zone: '无此地图' } as PlayerState;
  const fixed = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: bogus }))!;
  ok(fixed.zone === DEFAULT_ZONE, '未知地图 id 拉回默认地图');

  // 坐标越界（比如地图改小了）要夹回可行走区，不能把玩家卡在 HUD 下面
  const out = { ...fresh(), posX: 99999, posY: -5 } as PlayerState;
  const clamped = parseSaveText(JSON.stringify({ version: 1, savedAt: 1, player: out }))!;
  ok(clamped.posX <= 936 && clamped.posX >= 24, `坐标 X 越界未夹紧（${clamped.posX}）`);
  ok(clamped.posY <= 428 && clamped.posY >= 24, `坐标 Y 越界未夹紧（${clamped.posY}）`);
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
if (fail > 0) process.exit(1);
