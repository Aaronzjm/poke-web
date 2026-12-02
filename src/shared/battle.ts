import type { BattleInput, BattleState, Combatant, Monster } from './types';
import { MOVES, SPECIES, ITEMS, speciesName as SN } from './data';
import { RNG } from './rng';
import { calcDamage, applyStatus, tickStatus, canAct, createCombatant, gainExp } from './damage';

export const TICK_MS = 1000 / 30;
export const GLOBAL_CD_MS = 450;
export const SP_PER_SECOND = 12;
const LOG_MAX = 40;

const STATUS_CN: Record<string, string> = {
  poison: '中毒', paralyze: '麻痹', sleep: '睡眠', burn: '灼伤', freeze: '冰冻',
};

function pushLog(state: BattleState, msg: string) {
  state.log.push(msg);
  if (state.log.length > LOG_MAX) state.log.shift();
}

export function createBattle(playerMonster: Monster, wildMonster: Monster, seed: number): BattleState {
  return {
    tick: 0, elapsedMs: 0,
    player: createCombatant(playerMonster, 'player'),
    wild: createCombatant(wildMonster, 'wild'),
    log: [`野生的 ${SN(wildMonster.speciesId)} 出现了！`],
    phase: 'fighting', catchAttempts: 0, rngSeed: seed,
  };
}

function rngOf(state: BattleState): RNG {
  const rng = new RNG(state.rngSeed);
  // 消费掉与 tick 数挂钩的量，让每次调用不同但又可复现
  for (let i = 0; i < state.tick % 7; i++) rng.next();
  return rng;
}

function saveRng(state: BattleState, rng: RNG) {
  state.rngSeed = rng.seed;
}

function isCooldown(c: Combatant, moveId: string): boolean {
  return (c.cooldowns[moveId] ?? 0) > 0;
}

function startCooldown(c: Combatant, moveId: string, ms: number) {
  c.cooldowns[moveId] = ms;
  c.lastActionAt = 0; // 由全局冷却统一管理
}

function useMove(state: BattleState, attacker: Combatant, defender: Combatant, moveId: string) {
  const move = MOVES[moveId];
  if (!move) return;
  const rng = rngOf(state);

  // 上报出招，让渲染层播特效。放在最前面：只要真的打出去了就演，
  // 未命中由渲染层自己决定要不要「空放」，比在逻辑层判断更灵活。
  state.onMove?.(attacker.side, moveId);

  attacker.monster.moves.forEach((slot) => {
    if (slot.moveId === moveId) slot.pp = Math.max(0, slot.pp - 1);
  });
  startCooldown(attacker, moveId, move.cooldownMs);
  attacker.sp = Math.max(0, attacker.sp - move.spCost);

  if (move.effect === 'heal') {
    const amount = Math.floor(attacker.monster.maxHp * (move.healAmount ?? 0.5));
    attacker.monster.hp = Math.min(attacker.monster.maxHp, attacker.monster.hp + amount);
    attacker.monster.status = 'none';
    pushLog(state, `${SN(attacker.monster.speciesId)} 使出 ${move.name}，恢复了 ${amount} 点 HP！`);
    saveRng(state, rng);
    return;
  }

  if (move.power === 0 && move.effect) {
    if (rng.chance(move.accuracy)) {
      const msg = applyStatus(defender.monster, move.effect as Monster['status'], rng);
      pushLog(state, `${SN(attacker.monster.speciesId)} 使出 ${move.name}！${msg}`);
    } else {
      pushLog(state, `${SN(attacker.monster.speciesId)} 使出 ${move.name}，但失败了。`);
    }
    saveRng(state, rng);
    return;
  }

  if (!rng.chance(move.accuracy)) {
    pushLog(state, `${SN(attacker.monster.speciesId)} 使出 ${move.name}，但没有命中。`);
    saveRng(state, rng);
    return;
  }

  const result = calcDamage(attacker, defender, move, rng);
  // 野生怪伤害打 7 折，让玩家有反应和换怪的时间
  const finalDamage = attacker.side === 'wild' ? Math.max(1, Math.floor(result.damage * 0.55)) : result.damage;
  defender.monster.hp = Math.max(0, defender.monster.hp - finalDamage);
  pushLog(state, result.log.replace(`造成 ${result.damage} 点伤害`, `造成 ${finalDamage} 点伤害`));

  if (defender.monster.hp > 0 && move.effect && move.effectChance && rng.chance(move.effectChance)) {
    const msg = applyStatus(defender.monster, move.effect, rng);
    if (msg) pushLog(state, msg);
  }

  if (defender.monster.hp <= 0) {
    state.phase = defender.side === 'wild' ? 'playerWin' : 'playerLose';
    if (defender.side === 'wild') {
      pushLog(state, `野生的 ${SN(defender.monster.speciesId)} 倒下了！`);
      for (const msg of gainExp(attacker.monster, defender.monster.level)) pushLog(state, msg);
    } else {
      pushLog(state, `${SN(defender.monster.speciesId)} 倒下了！`);
    }
  }
  saveRng(state, rng);
}

function tryCatch(state: BattleState, ballType: 'poke' | 'great' | 'ultra'): boolean {
  const wild = state.wild.monster;
  const sp = SPECIES[wild.speciesId] ?? SPECIES.pikachu!;
  const rng = rngOf(state);
  const ballBonus = ballType === 'poke' ? 1 : ballType === 'great' ? 1.5 : 2;
  const hpFactor = (3 * wild.maxHp - 2 * wild.hp) / (3 * wild.maxHp);
  const statusBonus = wild.status === 'sleep' || wild.status === 'freeze' ? 2
    : wild.status === 'none' ? 1 : 1.5;
  const levelFactor = Math.min(1, 0.6 + state.player.monster.level / (wild.level * 2));
  const base = hpFactor * sp.catchRate * ballBonus * statusBonus * levelFactor / 255;
  const prob = Math.min(0.95, Math.max(0.01, base));

  state.catchAttempts++;
  pushLog(state, `投出了${ballType === 'poke' ? '精灵球' : ballType === 'great' ? '超级球' : '高级球'}…`);
  if (rng.chance(prob)) {
    state.phase = 'caught';
    pushLog(state, `抓住了 ${SN(wild.speciesId)}！（概率 ${(prob * 100).toFixed(0)}%）`);
    saveRng(state, rng);
    return true;
  }
  pushLog(state, `可惜，挣脱了！（概率 ${(prob * 100).toFixed(0)}%）`);
  saveRng(state, rng);
  return false;
}

function tickSide(state: BattleState, c: Combatant, opponent: Combatant, dtMs: number) {
  if (state.phase !== 'fighting') return;

  // 冷却递减
  for (const key of Object.keys(c.cooldowns)) {
    c.cooldowns[key] = Math.max(0, c.cooldowns[key]! - dtMs);
  }
  // SP 回复
  c.sp = Math.min(c.maxSp, c.sp + SP_PER_SECOND * dtMs / 1000);
  // 格挡窗口
  if (c.guarding && state.elapsedMs >= c.guardUntil) c.guarding = false;

  // 状态伤害（每 1 秒一次，用 tick 取模）
  if (state.tick % 30 === 0) {
    const msg = tickStatus(c.monster);
    if (msg) pushLog(state, msg);
    if (c.monster.hp <= 0) {
      state.phase = c.side === 'wild' ? 'playerWin' : 'playerLose';
      return;
    }
  }
}

function wildAI(state: BattleState, dtMs: number) {
  if (state.phase !== 'fighting') return;
  const wild = state.wild;
  const rng = rngOf(state);
  if (!canAct(wild.monster, rng)) {
    if (state.tick % 30 === 0) pushLog(state, `${SN(wild.monster.speciesId)} 动弹不得！`);
    saveRng(state, rng);
    return;
  }
  saveRng(state, rng);

  // 简单 AI：按速度决定行动间隔，挑一个 PP > 0 且冷却好的技能
  // 开场 1.5 秒缓冲，之后按速度决定节奏（比玩家技能 CD 略慢，给反应时间）
  const interval = Math.max(1400, 2800 - wild.monster.speed * 5);
  if (state.elapsedMs < 1500) return;
  if (state.elapsedMs - wild.lastActionAt < interval) return;

  const usable = wild.monster.moves.filter(
    (slot) => slot.pp > 0 && !isCooldown(wild, slot.moveId)
      && (MOVES[slot.moveId]?.spCost ?? 999) <= wild.sp,
  );
  if (usable.length === 0) {
    wild.lastActionAt = state.elapsedMs - interval + 300;
    return;
  }
  // 随机挑技能，避免总用大招秒杀玩家（70% 概率用普通技能）
  const lowPower = usable.filter((s) => (MOVES[s.moveId]?.power ?? 0) <= 50);
  const pick = lowPower.length > 0 && rng.chance(0.7)
    ? rng.pick(lowPower)
    : rng.pick(usable);
  saveRng(state, rng);
  wild.lastActionAt = state.elapsedMs;
  useMove(state, wild, state.player, pick!.moveId);
}

// 推进一个 tick。dtMs 用固定 TICK_MS，禁止浮点累加。
export function step(state: BattleState, dtMs: number = TICK_MS): BattleState {
  if (state.phase !== 'fighting') return state;
  state.tick++;
  state.elapsedMs = state.tick * TICK_MS;

  tickSide(state, state.player, state.wild, dtMs);
  tickSide(state, state.wild, state.player, dtMs);
  wildAI(state, dtMs);
  return state;
}

// 处理玩家输入。返回结果供 UI 判断是否成功
export function applyInput(state: BattleState, input: BattleInput): { ok: boolean; msg: string } {
  if (state.phase !== 'fighting') return { ok: false, msg: '战斗已结束' };
  const p = state.player;

  if (input.type === 'skill') {
    const moveId = input.moveId;
    if (!moveId) return { ok: false, msg: '没有指定技能' };
    const move = MOVES[moveId];
    if (!move) return { ok: false, msg: '未知技能' };
    const slot = p.monster.moves.find((s) => s.moveId === moveId);
    if (!slot || slot.pp <= 0) return { ok: false, msg: 'PP 不足' };
    if (isCooldown(p, moveId)) return { ok: false, msg: '技能冷却中' };
    if (p.sp < move.spCost) return { ok: false, msg: 'SP 不足' };

    const rng = rngOf(state);
    const acted = canAct(p.monster, rng);
    saveRng(state, rng);
    if (!acted) return { ok: false, msg: '现在无法行动' };

    p.lastActionAt = state.elapsedMs;
    useMove(state, p, state.wild, moveId);
    return { ok: true, msg: '' };
  }

  if (input.type === 'ball') {
    if (state.elapsedMs - p.lastActionAt < GLOBAL_CD_MS) return { ok: false, msg: '动作太快了' };
    p.lastActionAt = state.elapsedMs;
    tryCatch(state, input.ballType ?? 'poke');
    return { ok: true, msg: '' };
  }

  if (input.type === 'guard') {
    if (state.elapsedMs - p.lastActionAt < GLOBAL_CD_MS) return { ok: false, msg: '动作太快了' };
    p.lastActionAt = state.elapsedMs;
    p.guarding = true;
    p.guardUntil = state.elapsedMs + 1500;
    pushLog(state, `${SN(p.monster.speciesId)} 摆出防御姿态！`);
    return { ok: true, msg: '' };
  }

  if (input.type === 'item') {
    const itemId = input.itemId;
    if (!itemId) return { ok: false, msg: '没有指定道具' };
    const item = ITEMS[itemId];
    if (!item) return { ok: false, msg: '未知道具' };
    if (item.kind === 'ball') return { ok: false, msg: '球请用扔球按钮' };
    if (state.elapsedMs - p.lastActionAt < GLOBAL_CD_MS) return { ok: false, msg: '动作太快了' };
    const m = p.monster;
    if (item.kind === 'heal') {
      if (m.hp >= m.maxHp) return { ok: false, msg: 'HP 已满' };
      const before = m.hp;
      m.hp = Math.min(m.maxHp, m.hp + (item.amount ?? 30));
      pushLog(state, `使用了${item.name}，回复 ${m.hp - before} HP！`);
    } else if (item.kind === 'status') {
      if (m.status === 'none' || !(item.cures ?? []).includes(m.status)) {
        return { ok: false, msg: '这个道具对此时的状态无效' };
      }
      pushLog(state, `使用了${item.name}，${STATUS_CN[m.status]} 解除了！`);
      m.status = 'none'; m.statusTurns = 0;
    } else if (item.kind === 'pp') {
      let restored = 0;
      for (const s of m.moves) {
        const max = MOVES[s.moveId]?.pp ?? 20;
        const add = Math.min(item.ppAmount ?? 10, max - s.pp);
        s.pp += add; restored += add;
      }
      if (restored === 0) return { ok: false, msg: 'PP 已满' };
      pushLog(state, `使用了${item.name}，回复 ${restored} PP！`);
    }
    p.lastActionAt = state.elapsedMs;
    return { ok: true, msg: '' };
  }

  if (input.type === 'run') {
    const rng = rngOf(state);
    const chance = 0.5 + p.monster.speed / (state.wild.monster.speed * 2) * 0.4;
    const ok = rng.chance(Math.min(0.95, chance));
    saveRng(state, rng);
    if (ok) {
      state.phase = 'fled';
      pushLog(state, '成功逃走了！');
      return { ok: true, msg: '' };
    }
    pushLog(state, '没能逃走！');
    p.lastActionAt = state.elapsedMs;
    return { ok: false, msg: '没能逃走' };
  }

  if (input.type === 'switch') {
    return { ok: false, msg: '单机原型暂不支持换怪' };
  }

  return { ok: false, msg: '未知操作' };
}
