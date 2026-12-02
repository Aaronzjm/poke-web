// 纯逻辑自检：商店定价、买卖、卖怪、队伍与箱子互搬
// 全是 shared/shop.ts 的规则，不碰 Phaser，所以 node 直接跑
import {
  START_MONEY, SELL_RATIO,
  buyPrice, sellPrice, sellMonsterPrice,
  buyItem, sellItem, sellMonster, moveToBox, moveToParty, isUsable,
} from '../src/shared/shop';
import { createMonster } from '../src/shared/damage';
import { RNG } from '../src/shared/rng';
import { ITEMS } from '../src/shared/data';
import type { PlayerState } from '../src/shared/types';

let pass = 0, fail = 0;
function ok(cond: boolean, name: string, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

const rng = new RNG(999);
const fresh = (): PlayerState => ({
  party: [createMonster('pikachu', 10, rng, 'p0'), createMonster('bulbasaur', 8, rng, 'p1')],
  box: [createMonster('charmander', 5, rng, 'b0')],
  items: { poke: 2, potion: 1 },
  activeIndex: 0,
  pokedex: {},
  badges: 0,
  wins: 0,
  money: 500,
});

console.log('\n[1] 定价');
{
  ok(buyPrice('poke') === ITEMS.poke!.price, '买价取自道具表');
  ok(buyPrice('notExist') === 0, '未知道具买价 0');
  ok(sellPrice('poke') === Math.max(1, Math.floor(ITEMS.poke!.price * SELL_RATIO)), '卖价 = 半价');
  ok(sellPrice('poke') < buyPrice('poke'), '买进立刻卖出是亏的（防刷差价）');
  ok(sellPrice('poke') >= 1, '卖价至少 1 块');

  // 卖价必须严格小于买价，否则玩家能无限刷钱
  let allOk = true;
  for (const id of Object.keys(ITEMS)) {
    if (sellPrice(id) >= buyPrice(id)) { allOk = false; console.log(`    ${id} 可刷差价`); }
  }
  ok(allOk, '所有道具都不存在无限刷差价漏洞');

  const low = createMonster('caterpie', 3, rng, 'low');
  const high = createMonster('mewtwo', 70, rng, 'high');
  ok(sellMonsterPrice(high) > sellMonsterPrice(low), '高级高种族更值钱');
  ok(sellMonsterPrice(low) >= 10, '最低也有 10 块');
  // 非线性：等级翻 4 倍，价格不该翻 4 倍
  const same = createMonster('caterpie', 12, rng, 'same');
  const r1 = sellMonsterPrice(low), r4 = sellMonsterPrice(same);
  ok(r4 < r1 * 4, '价格对等级是次线性（不是线性的刷级提款机）', `${r1} → ${r4}`);
}

console.log('\n[2] 买道具');
{
  const p = fresh();
  const before = p.money;
  const r = buyItem(p, 'poke', 1);
  ok(r.ok && r.delta === -buyPrice('poke'), '买成功且 delta 为负');
  ok(p.money === before - buyPrice('poke'), '钱扣了');
  ok(p.items.poke === 3, '库存 +1');

  p.money = 1;
  const poor = buyItem(p, 'ultra', 1);
  ok(!poor.ok && poor.delta === 0, '钱不够被拒且不扣钱');
  ok(p.money === 1, '钱不够时一分没动');

  const p2 = fresh();
  const bulk = buyItem(p2, 'poke', 3);
  ok(bulk.ok && p2.items.poke === 5, '一次买 3 个');
  ok(bulk.delta === -buyPrice('poke') * 3, '批量 delta 正确');

  ok(!buyItem(fresh(), 'notExist').ok, '买不存在的道具被拒');
  ok(!buyItem(fresh(), 'poke', 0).ok, '买 0 个被拒');
  ok(!buyItem(fresh(), 'poke', -3).ok, '买负数被拒');
}

console.log('\n[3] 卖道具');
{
  const p = fresh();
  const before = p.money;
  const r = sellItem(p, 'poke', 1);
  ok(r.ok && r.delta === sellPrice('poke'), '卖成功且 delta 为正');
  ok(p.money === before + sellPrice('poke'), '钱加了');
  ok(p.items.poke === 1, '库存 -1');

  p.items.poke = 0;
  ok(!sellItem(p, 'poke', 1).ok, '没货卖不掉');
  ok(!sellItem(fresh(), 'poke', 99).ok, '卖得比持有的多被拒');
  ok(!sellItem(fresh(), 'notExist').ok, '卖不存在的道具被拒');

  // 卖掉最后一个后数量归零而不是变负数
  const q = fresh();
  q.items.potion = 1;
  sellItem(q, 'potion', 1);
  ok(q.items.potion === 0, '卖光后归零');
}

console.log('\n[4] 卖精灵');
{
  const p = fresh();
  const before = p.money;
  const r = sellMonster(p, 'b0');
  ok(r.ok, '箱子里的能卖');
  ok(p.money > before, '钱变多了');
  ok(p.box.length === 0, '箱子少了一只');

  const q = fresh();
  const partyBefore = q.money;
  const r2 = sellMonster(q, 'p1');
  ok(r2.ok, '队伍里的能卖');
  ok(q.party.length === 1, '队伍少了一只');
  ok(q.money > partyBefore, '钱变多了');

  // 队伍最后一只不能卖
  const last = fresh();
  last.party = [createMonster('pikachu', 5, rng, 'only')];
  last.activeIndex = 0;
  const r3 = sellMonster(last, 'only');
  ok(!r3.ok, '队伍最后一只不能卖');
  ok(last.party.length === 1, '被拒后队伍没少人');

  ok(!sellMonster(fresh(), 'nobody').ok, '卖不存在的精灵被拒');
}

console.log('\n[5] 卖怪后出场位修正');
{
  // 卖掉的正是场上那只 → 自动挑一只活着的
  const a = fresh();
  a.activeIndex = 0;
  sellMonster(a, 'p0');
  ok(a.activeIndex === 0 && a.party[a.activeIndex]!.uid === 'p1', '卖掉场上那只后换到剩下的');
  ok(a.party[a.activeIndex]!.hp > 0, '换上的是活着的');

  // 卖掉的排在场上的前面 → 索引要减 1，否则会指偏
  const b = fresh();
  b.party = [
    createMonster('pikachu', 10, rng, 'x0'),
    createMonster('bulbasaur', 10, rng, 'x1'),
    createMonster('squirtle', 10, rng, 'x2'),
  ];
  b.activeIndex = 2;
  sellMonster(b, 'x0');
  ok(b.activeIndex === 1 && b.party[b.activeIndex]!.uid === 'x2', '删前面的元素后索引跟着减');

  // 卖末尾、场上位不变
  const c = fresh();
  c.activeIndex = 0;
  sellMonster(c, 'p1');
  ok(c.activeIndex === 0 && c.party[0]!.uid === 'p0', '卖无关的怪不影响场上位');
}

console.log('\n[6] 队伍 ↔ 箱子');
{
  const p = fresh();
  const r = moveToBox(p, 'p1');
  ok(r.ok && p.party.length === 1 && p.box.length === 2, '队伍 → 箱子');

  const last = fresh();
  last.party = [createMonster('pikachu', 5, rng, 'only')];
  last.activeIndex = 0;
  ok(!moveToBox(last, 'only').ok, '最后一只不能进箱子');
  ok(last.party.length === 1, '被拒后队伍没少人');

  const q = fresh();
  const r2 = moveToParty(q, 'b0');
  ok(r2.ok && q.party.length === 3 && q.box.length === 0, '箱子 → 队伍');

  // 队伍满 6
  const full = fresh();
  full.party = [0, 1, 2, 3, 4, 5].map((i) => createMonster('pikachu', 5, rng, `f${i}`));
  const r3 = moveToParty(full, 'b0');
  ok(!r3.ok, '队伍满 6 时取不出来');
  ok(full.party.length === 6 && full.box.length === 1, '被拒后两边都没变');

  ok(!moveToBox(fresh(), 'nobody').ok, '箱子搬不存在的怪被拒');
  ok(!moveToParty(fresh(), 'nobody').ok, '队伍取不存在的怪被拒');

  // 搬动不花钱
  const m = fresh();
  const money = m.money;
  moveToBox(m, 'p1');
  moveToParty(m, 'b0');
  ok(m.money === money, '搬箱子不产生任何金钱变动');
}

console.log('\n[7] 可用性判定');
{
  const m = createMonster('pikachu', 10, rng, 'u0');
  ok(isUsable(m), '满血满 PP 可用');
  m.hp = 0;
  ok(!isUsable(m), 'HP 归零不可用');
  m.hp = m.maxHp;
  m.moves.forEach((s) => { s.pp = 0; });
  ok(!isUsable(m), 'PP 全空不可用');
}

console.log('\n[8] 常量');
{
  ok(START_MONEY >= buyPrice('poke') * 5, '启动资金至少够买 5 个球');
  ok(SELL_RATIO > 0 && SELL_RATIO < 1, '回收比例在 (0,1) 之间');
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
if (fail > 0) process.exit(1);
