import { createMonster } from './damage';
import type { RNG } from './rng';
import type { Monster } from './types';
import { getZone, type Zone, type ZoneLink, type ZoneMon } from './zones';

/**
 * 区域内的「规则」部分：抽样、等级换算、出口判定。
 *
 * 放在 shared 不是为了复用（目前只有客户端用），而是因为
 * 野怪等级/种类会直接进战斗计算，属于规则层。以后接服务端时代码能直接搬。
 */

/** 按权重抽一只怪（不用 Math.random，必须走传入的 RNG 保证可复现） */
function pickWeighted(pool: ZoneMon[], rng: RNG): ZoneMon {
  const total = pool.reduce((s, m) => s + m.weight, 0);
  let roll = rng.float() * total;
  for (const m of pool) {
    roll -= m.weight;
    if (roll <= 0) return m;
  }
  return pool[pool.length - 1]!;
}

/**
 * 生成区域野生怪。
 *
 * 等级基准 = max(区域 baseLevel, 队伍平均等级)，再夹到 capLevel：
 * - 低级玩家进高级图：被 capLevel 挡住，不能靠高级地图白嫖经验
 * - 高级玩家回低级图：按队伍平均值给，不会清一色 3 级怪当摆设
 */
export function rollZoneWilds(
  zone: Zone,
  partyAvgLevel: number,
  rng: RNG,
  count = zone.wildCount,
): Monster[] {
  const base = Math.max(zone.baseLevel, Math.round(partyAvgLevel));
  const clamped = Math.min(base, zone.capLevel);
  const out: Monster[] = [];
  for (let i = 0; i < count; i++) {
    const pick = pickWeighted(zone.monsters, rng);
    const lv = Math.max(2, Math.min(zone.capLevel, clamped + rng.int(pick.minOffset, pick.maxOffset)));
    out.push(createMonster(pick.speciesId, lv, rng, `${zone.id}-w${i}`));
  }
  return out;
}

/** 判断某个坐标是否踩在出口上 */
export function linkAt(zoneId: string, x: number, y: number): ZoneLink | null {
  const zone = getZone(zoneId);
  for (const l of zone.links) {
    if (x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h) return l;
  }
  return null;
}

/** 队伍平均等级，区域等级换算和刷新野怪都用它 */
export function partyAvgLevel(party: Monster[]): number {
  if (party.length === 0) return 3;
  return party.reduce((s, m) => s + m.level, 0) / party.length;
}

/** 野生怪在草丛里的锚点：把 slot 均匀铺到草丛上，和原来 WorldScene 的算法一致 */
export function anchorForSlot(zone: Zone, slot: number): { x: number; y: number } {
  const patches = zone.grassPatches;
  if (patches.length === 0) return { x: 480, y: 260 };
  const patch = patches[slot % patches.length]!;
  const rank = Math.floor(slot / patches.length);
  const col = rank % 2;
  const row = Math.floor(rank / 2) % 2;
  return {
    x: patch.x + patch.w * (0.22 + col * 0.5),
    y: patch.y + patch.h * (0.46 + row * 0.32),
  };
}
