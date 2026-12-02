/**
 * 多地图规则测试。
 *
 * 重点验三件事，这三件事在浏览器里很难试出来，但一旦错了玩家会直接卡死：
 * 1. 每张地图的出口指向的地图都存在（拼写错误会变成「走进黑洞」）
 * 2. 出口是双向的：从 A 走 B，B 里必须有回到 A 的路
 * 3. 出生点不能落在任何出口矩形里——否则一进图就被立刻弹回去，形成死循环
 */
import { ZONES, ZONE_IDS, getZone, DEFAULT_ZONE } from '../src/shared/zones';
import { rollZoneWilds, linkAt, partyAvgLevel, anchorForSlot } from '../src/shared/zonegen';
import { createMonster } from '../src/shared/damage';
import { RNG } from '../src/shared/rng';
import { SPECIES } from '../src/shared/data';
import type { Monster } from '../src/shared/types';

let pass = 0;
let fail = 0;

function ok(cond: boolean, msg: string) {
  if (cond) { pass++; }
  else { fail++; console.log(`  ✗ ${msg}`); }
}

function makeParty(level: number): Monster[] {
  const rng = new RNG(4242);
  return [createMonster('pikachu', level, rng, 'p0')];
}

console.log('[1] 每个出口的目标地图都存在');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  for (const l of z.links) {
    ok(!!ZONES[l.to], `${id} 的出口 "${l.label}" 指向不存在的地图 ${l.to}`);
  }
}

console.log('[2] 出口是双向的');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  for (const l of z.links) {
    const target = ZONES[l.to];
    if (!target) continue;
    const back = target.links.some((b) => b.to === id);
    ok(back, `${id} → ${l.to} 有路，但 ${l.to} 没有回到 ${id} 的路（单行道会把玩家困住）`);
  }
}

console.log('[3] 出生点不在任何出口矩形内（防一进门就被弹回去）');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  for (const l of z.links) {
    const target = ZONES[l.to];
    if (!target) continue;
    const hit = linkAt(target.id, l.spawnX, l.spawnY);
    ok(hit === null,
      `从 ${id} 进入 ${target.id} 的出生点 (${l.spawnX},${l.spawnY}) 落在出口「${hit?.label}」上，会立刻被弹走`);
  }
}

console.log('[4] 出生点在可行走区内');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  for (const l of z.links) {
    ok(l.spawnX >= 24 && l.spawnX <= 936 && l.spawnY >= 24 && l.spawnY <= 428,
      `${id} → ${l.to} 的出生点 (${l.spawnX},${l.spawnY}) 超出可行走范围`);
  }
}

console.log('[5] 出口矩形在画面内且不压住底部 HUD');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  for (const l of z.links) {
    ok(l.x >= 0 && l.x + l.w <= 960 && l.y >= 0 && l.y + l.h <= 438,
      `${id} 的出口「${l.label}」越界或压在 HUD 上（y+h=${l.y + l.h}）`);
  }
}

console.log('[6] 每张地图都有草丛，野生怪能铺开');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  ok(z.grassPatches.length > 0, `${id} 没有草丛`);
  ok(z.wildCount > 0, `${id} 的 wildCount 为 0，进图会一只怪都没有`);
  // 锚点不能落在地图外
  for (let i = 0; i < z.wildCount; i++) {
    const a = anchorForSlot(z, i);
    ok(a.x > 0 && a.x < 960 && a.y > 0 && a.y < 438, `${id} slot ${i} 的锚点 (${a.x},${a.y}) 出界`);
  }
}

console.log('[7] 区域等级上限生效');
{
  // 低级队伍进高等级地图：等级要被 capLevel 挡住
  const lowParty = makeParty(5);
  const rng = new RNG(1);
  const cavern = getZone('cavern');
  const wilds = rollZoneWilds(cavern, partyAvgLevel(lowParty), rng, 12);
  ok(wilds.every((w) => w.level <= cavern.capLevel),
    `5 级队伍进洞窟，出现了 ${Math.max(...wilds.map((w) => w.level))} 级怪，超过上限 ${cavern.capLevel}`);
  ok(wilds.every((w) => w.level >= 2), '野生怪出现低于 2 级的');
}

console.log('[8] 高等级队伍回低级地图，怪不会全是 3 级');
{
  const highParty = makeParty(40);
  const rng = new RNG(2);
  const meadow = getZone('meadow');
  const wilds = rollZoneWilds(meadow, partyAvgLevel(highParty), rng, 12);
  // 草原上限 12，所以最多 12 级，但也不该统统是 3 级
  ok(wilds.every((w) => w.level <= meadow.capLevel), '回草原刷出了超过上限的怪');
  ok(wilds.some((w) => w.level >= 8), '40 级队伍回草原，怪还是 3 级，等于没有收益');
}

console.log('[9] 抽出来的一定是该区域的怪种');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  const allowed = new Set(z.monsters.map((m) => m.speciesId));
  const rng = new RNG(77);
  const wilds = rollZoneWilds(z, 20, rng, 40);
  ok(wilds.every((w) => allowed.has(w.speciesId)), `${id} 抽出了没登记的怪种`);
  ok(wilds.every((w) => !!SPECIES[w.speciesId]), `${id} 抽出了 data.ts 里不存在的物种 id`);
}

console.log('[10] 权重抽样不会漏掉任何怪种（多抽几十次）');
for (const id of ZONE_IDS) {
  const z = ZONES[id]!;
  const seen = new Set<string>();
  for (let s = 0; s < 60; s++) {
    const wilds = rollZoneWilds(z, 20, new RNG(s * 131 + 7), 24);
    for (const w of wilds) seen.add(w.speciesId);
  }
  const missing = z.monsters.map((m) => m.speciesId).filter((s) => !seen.has(s));
  ok(missing.length === 0, `${id} 有怪种权重太低永远抽不到：${missing.join(',')}`);
}

console.log('[11] 默认地图存在，未知 id 能兜底');
{
  ok(!!ZONES[DEFAULT_ZONE], '默认地图 id 不存在');
  ok(getZone('不存在的图').id === DEFAULT_ZONE, '未知地图没有兜底到默认地图');
  ok(getZone(undefined).id === DEFAULT_ZONE, 'undefined 没有兜底到默认地图');
}

console.log('[12] 出口检测边界：矩形内命中、矩形外不命中');
{
  const z = getZone('meadow');
  const l = z.links[0]!;
  ok(linkAt('meadow', l.x + 1, l.y + 1) !== null, '出口左上角内侧没有命中');
  ok(linkAt('meadow', l.x + l.w - 1, l.y + l.h - 1) !== null, '出口右下角内侧没有命中');
  ok(linkAt('meadow', l.x - 2, l.y - 2) === null, '出口外侧仍然命中');
  ok(linkAt('meadow', 480, 265) === null, '地图正中（十字路口）被误判成出口');
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail > 0) process.exit(1);
