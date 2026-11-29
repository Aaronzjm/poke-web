import type { Combatant, MoveDef, Monster } from './types';
import { SPECIES, typeMultiplier, MOVES, speciesName as SN } from './data';
import { RNG } from './rng';

const NATURES: Record<string, { up?: string; down?: string }> = {
  hardy: {}, lonely: { up: 'atk', down: 'def' }, brave: { up: 'atk', down: 'speed' },
  adamant: { up: 'atk', down: 'spAtk' }, naive: { up: 'speed', down: 'spDef' },
  modest: { up: 'spAtk', down: 'atk' }, timid: { up: 'speed', down: 'atk' },
  jolly: { up: 'speed', down: 'spAtk' }, bold: { up: 'def', down: 'atk' },
  calm: { up: 'spDef', down: 'atk' },
};

type StatKey = 'hp' | 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed';

// 属性计算抽出来，升级后重算用
export function recalcStats(m: Monster): void {
  const sp = SPECIES[m.speciesId] ?? SPECIES.pikachu!;
  const mod = NATURES[m.nature] ?? {};
  function calc(stat: StatKey): number {
    const base = sp.base[stat];
    const n = mod.up === stat ? 1.1 : mod.down === stat ? 0.9 : 1;
    if (stat === 'hp') {
      return Math.floor(((2 * base + m.iv.hp + m.ev.hp / 4) * m.level) / 100) + m.level + 10;
    }
    return Math.floor((((2 * base + m.iv[stat] + m.ev[stat] / 4) * m.level) / 100 + 5) * n);
  }
  const oldMax = m.maxHp;
  m.maxHp = calc('hp');
  m.hp = Math.max(1, m.hp + (m.maxHp - oldMax)); // 升级时当前 HP 同步增加
  m.atk = calc('atk'); m.def = calc('def'); m.spAtk = calc('spAtk');
  m.spDef = calc('spDef'); m.speed = calc('speed');
}

export function createMonster(speciesId: string, level: number, rng: RNG, uid: string): Monster {
  const sp = SPECIES[speciesId] ?? SPECIES.pikachu!;
  const iv = {
    hp: rng.int(0, 31), atk: rng.int(0, 31), def: rng.int(0, 31),
    spAtk: rng.int(0, 31), spDef: rng.int(0, 31), speed: rng.int(0, 31),
  };
  const ev = { hp: 0, atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0 };
  const natureKeys = Object.keys(NATURES);
  const nature = rng.pick(natureKeys);
  const moveIds = sp.moves.slice(0, 4);
  const moves = moveIds.map((id) => ({ moveId: id, pp: MOVES[id]?.pp ?? 20 }));

  const m: Monster = {
    uid, speciesId, level, exp: 0, iv, ev, nature,
    hp: 1, maxHp: 1, atk: 1, def: 1, spAtk: 1, spDef: 1, speed: 1,
    moves, status: 'none', statusTurns: 0, ability: 'none', heldItem: null,
  };
  recalcStats(m);
  m.hp = m.maxHp;
  return m;
}

// 升级所需累计经验（中速成长）
export function expToNext(level: number): number {
  return Math.floor(0.8 * level * level * level);
}

// 击败对手获得的经验
export function gainExp(monster: Monster, defenderLevel: number): string[] {
  const before = monster.level;
  const gained = Math.floor(0.8 * defenderLevel * defenderLevel * defenderLevel / 7) + 10;
  monster.exp += gained;
  const logs: string[] = [`${SN(monster.speciesId)} 获得了 ${gained} 点经验值！`];
  while (monster.level < 100 && monster.exp >= expToNext(monster.level + 1)) {
    monster.level++;
    recalcStats(monster);
    logs.push(`${SN(monster.speciesId)} 升到了 Lv${monster.level}！`);
    // 每 4 级解锁一个新技能（若已学 4 个则替换第 4 个）
    const sp = SPECIES[monster.speciesId] ?? SPECIES.pikachu!;
    const learned = sp.moves;
    if (monster.level % 4 === 0 && learned.length > monster.moves.length) {
      const idx = monster.moves.length < 4 ? monster.moves.length : 3;
      const moveId = learned[idx]!;
      monster.moves[idx] = { moveId, pp: MOVES[moveId]?.pp ?? 20 };
      logs.push(`学会了 ${MOVES[moveId]?.name ?? moveId}！`);
    }
    // 进化检查：达到等级且配置了进化目标
    const evoTo = sp.evolveTo;
    if (evoTo && monster.level >= (sp.evolveLevel ?? 999) && SPECIES[evoTo]) {
      const oldName = SN(monster.speciesId);
      monster.speciesId = evoTo;
      const hpRatio = monster.hp / monster.maxHp;
      recalcStats(monster);
      monster.hp = Math.max(1, Math.round(monster.maxHp * hpRatio));
      logs.push(`${oldName} 进化成了 ${SN(evoTo)}！`);
      // 进化后学会新形态的技能（补充到第 4 槽）
      const newSp = SPECIES[evoTo]!;
      const newMove = newSp.moves.find((m) => !monster.moves.some((s) => s.moveId === m));
      if (newMove && monster.moves.length >= 4) {
        monster.moves[3] = { moveId: newMove, pp: MOVES[newMove]?.pp ?? 20 };
        logs.push(`学会了 ${MOVES[newMove]?.name ?? newMove}！`);
      }
    }
  }
  if (monster.level === before) logs.push(`还需 ${expToNext(monster.level + 1) - monster.exp} 点升级`);
  return logs;
}

// 恢复全队
export function healParty(party: Monster[]): void {
  for (const m of party) { m.hp = m.maxHp; m.status = 'none'; m.statusTurns = 0; }
  for (const m of party) for (const s of m.moves) s.pp = MOVES[s.moveId]?.pp ?? 20;
}

export function createCombatant(monster: Monster, side: 'player' | 'wild'): Combatant {
  return {
    side, monster,
    sp: 100, maxSp: 100,
    stages: { atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0 },
    cooldowns: {}, lastActionAt: 0, guarding: false, guardUntil: 0,
  };
}

function stageMultiplier(stage: number): number {
  if (stage >= 0) return (2 + stage) / 2;
  return 2 / (2 - stage);
}

export interface DamageResult {
  damage: number;
  critical: boolean;
  multiplier: number;
  log: string;
}

export function calcDamage(
  attacker: Combatant,
  defender: Combatant,
  move: MoveDef,
  rng: RNG,
): DamageResult {
  if (move.power === 0) return { damage: 0, critical: false, multiplier: 1, log: '' };

  const a = attacker.monster;
  const d = defender.monster;
  const aSp = SPECIES[a.speciesId] ?? SPECIES.pikachu!;
  const dSp = SPECIES[d.speciesId] ?? SPECIES.pikachu!;

  const physical = move.category === 'physical';
  const baseStat = physical ? a.atk : a.spAtk;
  const defStat = physical ? d.def : d.spDef;
  const stageKey = physical ? 'atk' : 'spAtk';
  const defStageKey = physical ? 'def' : 'spDef';
  const atkEff = baseStat * stageMultiplier(attacker.stages[stageKey]);
  const defEff = defStat * stageMultiplier(defender.stages[defStageKey]);

  let multiplier = typeMultiplier(move.element, dSp.element1) * typeMultiplier(move.element, dSp.element2);

  const critical = rng.chance(0.0625);
  const critMul = critical ? 1.5 : 1;
  const stab = move.element === aSp.element1 || move.element === aSp.element2 ? 1.5 : 1;
  const burnPenalty = a.status === 'burn' && physical ? 0.5 : 1;
  const guardPenalty = defender.guarding ? 0.5 : 1;
  const randomFactor = 0.85 + rng.float() * 0.15;

  const raw = Math.floor(
    (((2 * a.level) / 5 + 2) * move.power * (atkEff / Math.max(1, defEff)) / 50 + 2)
    * critMul * stab * multiplier * burnPenalty * guardPenalty * randomFactor,
  );
  const damage = Math.max(1, raw);

  let effectiveness = '';
  if (multiplier >= 2) effectiveness = ' 效果拔群！';
  else if (multiplier > 1) effectiveness = ' 效果不错。';
  else if (multiplier > 0 && multiplier < 0.5) effectiveness = ' 效果不佳…';
  else if (multiplier === 0) effectiveness = ' 完全没有效果…';

  const log = `${SN(a.speciesId)} 使出 ${move.name}！造成 ${damage} 点伤害。${critical ? ' 会心一击！' : ''}${effectiveness}`;
  return { damage, critical, multiplier, log };
}

export function applyStatus(monster: Monster, status: Monster['status'], rng: RNG): string {
  if (monster.status !== 'none') return '';
  if (status === 'burn' && rng.chance(1)) { /* always apply for prototype */ }
  monster.status = status;
  monster.statusTurns = status === 'sleep' ? rng.int(2, 4) : 0;
  const names: Record<string, string> = {
    poison: '中毒', paralyze: '麻痹', sleep: '睡眠', burn: '灼伤', none: '',
  };
  return `${names[status] || status}！`;
}

export function tickStatus(monster: Monster): string {
  if (monster.status === 'poison') {
    const dmg = Math.max(1, Math.floor(monster.maxHp / 8));
    monster.hp = Math.max(0, monster.hp - dmg);
    return `${SN(monster.speciesId)} 受到剧毒伤害 ${dmg} 点。`;
  }
  if (monster.status === 'burn') {
    const dmg = Math.max(1, Math.floor(monster.maxHp / 16));
    monster.hp = Math.max(0, monster.hp - dmg);
    return `${SN(monster.speciesId)} 受到灼伤伤害 ${dmg} 点。`;
  }
  if (monster.status === 'sleep') {
    monster.statusTurns--;
    if (monster.statusTurns <= 0) {
      monster.status = 'none';
      return `${SN(monster.speciesId)} 醒了过来！`;
    }
  }
  return '';
}

export function canAct(monster: Monster, rng: RNG): boolean {
  if (monster.status === 'sleep') return false;
  if (monster.status === 'paralyze') return rng.chance(0.25);
  if (monster.status === 'freeze') return false;
  return true;
}
