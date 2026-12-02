import type { Monster, PlayerState } from './types';
import { MOVES, SPECIES, ITEMS } from './data';
import { recalcStats } from './damage';
import { ZONES, DEFAULT_ZONE } from './zones';

const SAVE_KEY = 'poke-web-save-v1';
export const SAVE_VERSION = 1;

interface SaveData {
  version: number;
  savedAt: number;
  player: PlayerState;
}

// ==================== 本地存档（localStorage） ====================

export function saveGame(player: PlayerState): boolean {
  try {
    const data: SaveData = { version: SAVE_VERSION, savedAt: Date.now(), player };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function loadGame(): PlayerState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return parseSaveText(raw);
  } catch {
    return null;
  }
}

export function clearSave(): void {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

export function hasSave(): boolean {
  try { return localStorage.getItem(SAVE_KEY) !== null; } catch { return false; }
}

/** 上次存档时间（毫秒时间戳），没有存档时返回 0 */
export function saveTimestamp(): number {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return 0;
    const obj = JSON.parse(raw) as Partial<SaveData>;
    return typeof obj.savedAt === 'number' ? obj.savedAt : 0;
  } catch {
    return 0;
  }
}

/** 本机存档的原始字节数，用于界面上显示大小 */
export function saveByteSize(): number {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? new Blob([raw]).size : 0;
  } catch {
    return 0;
  }
}

// ==================== 文本 ⇄ 存档 ====================

/**
 * 把存档文本解析成 PlayerState。
 * 兼容两种情况：
 *   1. 完整包 `{ version, savedAt, player }`（本机导出、云存档都是这个）
 *   2. 裸 player 对象（手抄/旧版本/别人给的片段）
 * 解析失败或校验不过一律返回 null，绝不抛异常。
 */
export function parseSaveText(text: string): PlayerState | null {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object') return null;

  const box = obj as Partial<SaveData> & Partial<PlayerState>;
  const rawPlayer = (box.player ?? (box as Partial<PlayerState>)) as Partial<PlayerState> | undefined;
  if (!rawPlayer || !Array.isArray(rawPlayer.party) || rawPlayer.party.length === 0) return null;

  try {
    // 版本号只做提示不做拦截：新档向下兼容，旧档靠 sanitize 兜底
    sanitizePlayer(rawPlayer as PlayerState);
  } catch {
    return null;
  }
  return rawPlayer as PlayerState;
}

/**
 * 把任意来源（用户导入、旧存档、损坏数据）的 PlayerState 补成可用状态。
 * 规则：缺字段补默认值、非法值回退、等级/HP 落在合法区间。队伍为空时抛错。
 */
export function sanitizePlayer(player: PlayerState): void {
  player.party = (Array.isArray(player.party) ? player.party : []).filter(isMonsterLike);
  if (player.party.length === 0) throw new Error('存档里没有可用宝可梦');
  player.box = (Array.isArray(player.box) ? player.box : []).filter(isMonsterLike);

  for (const m of player.party) normalizeMonster(m);
  for (const m of player.box) normalizeMonster(m);

  const ai = Number(player.activeIndex);
  player.activeIndex = Number.isFinite(ai)
    ? Math.min(Math.max(0, Math.floor(ai)), player.party.length - 1)
    : 0;
  // 当前出场的那只如果已经倒下，自动挑一只活的
  if (player.party[player.activeIndex]!.hp <= 0) {
    const alive = player.party.findIndex((m) => m.hp > 0);
    if (alive >= 0) player.activeIndex = alive;
  }

  player.pokedex ??= {};
  for (const m of [...player.party, ...player.box]) {
    const e = player.pokedex[m.speciesId] ?? { seen: true, caught: false, count: 0 };
    e.seen = true;
    e.caught = true;
    e.count = Math.max(1, e.count);
    player.pokedex[m.speciesId] = e;
  }
  for (const id of Object.keys(player.pokedex)) {
    const e = player.pokedex[id]!;
    if (typeof e.seen !== 'boolean') e.seen = true;
    if (typeof e.caught !== 'boolean') e.caught = false;
    if (!Number.isFinite(e.count)) e.count = e.caught ? 1 : 0;
  }

  player.badges = clampInt(player.badges, 0, 8, 0);
  player.wins = clampInt(player.wins, 0, 9_999_999, 0);
  // 老存档没有 money 字段，兜底给 0（不是给启动资金，否则每次读档都能刷钱）
  player.money = clampInt(player.money, 0, 999_999_999, 0);
  // 老存档没有 zone 字段，兜底到默认地图；未知地图 id 也拉回来，否则进图会找不到区域
  player.zone = ZONES[player.zone] ? player.zone : DEFAULT_ZONE;
  // 坐标兜底到地图中央。范围夹在可行走区内（HUD 占住 y>438，底部还有 428 的软上限）
  player.posX = clampInt(player.posX, 24, 936, 480);
  player.posY = clampInt(player.posY, 24, 428, 285);

  const defaults: Record<string, number> = {
    poke: 5, potion: 5, superPotion: 2, antidote: 2, paralyzeHeal: 2,
    awakening: 1, burnHeal: 1, fullHeal: 1, ether: 2,
  };
  player.items = (player.items && typeof player.items === 'object' && !Array.isArray(player.items))
    ? player.items : {};
  for (const [k, v] of Object.entries(defaults)) {
    player.items[k] = clampInt(player.items[k], 0, 9999, v);
  }
  // 未知道具 id 直接丢掉，避免背包面板里出现空白格
  for (const id of Object.keys(player.items)) {
    if (!ITEMS[id]) delete player.items[id];
  }
}

/** 补 uid 用的自增序号：项目禁用 Math.random，这里只要能保证本存档内唯一就够了 */
let fixUidSeq = 0;

function normalizeMonster(m: Monster): void {
  // 未知物种兜底（删过怪、跨版本存档都可能出现）
  if (!SPECIES[m.speciesId]) m.speciesId = 'pikachu';
  if (!m.uid || typeof m.uid !== 'string') m.uid = `fix-${++fixUidSeq}`;

  m.level = clampInt(m.level, 1, 100, 5);
  const zero = { hp: 0, atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0 };
  const iv15 = { hp: 15, atk: 15, def: 15, spAtk: 15, spDef: 15, speed: 15 };

  m.iv = fillStats(m.iv, iv15, 0, 31);
  m.ev = fillStats(m.ev, zero, 0, 252);
  if (typeof m.nature !== 'string' || !m.nature) m.nature = 'hardy';
  if (typeof m.status !== 'string') m.status = 'none';
  if (!Number.isFinite(m.statusTurns)) m.statusTurns = 0;
  m.exp = clampInt(m.exp, 0, 9_999_999, 0);
  if (typeof m.ability !== 'string') m.ability = 'none';
  if (m.heldItem !== null && typeof m.heldItem !== 'string') m.heldItem = null;

  m.moves = Array.isArray(m.moves) ? m.moves.filter((s) => s && typeof s.moveId === 'string') : [];
  for (const s of m.moves) {
    if (!MOVES[s.moveId]) s.moveId = 'tackle';
    s.pp = clampInt(s.pp, 0, MOVES[s.moveId]!.pp, MOVES[s.moveId]!.pp);
  }
  if (m.moves.length === 0) m.moves = [{ moveId: 'tackle', pp: MOVES.tackle!.pp }];

  // 先记下旧的 hp/maxHp，重算后按比例还原血量（recalcStats 内部会用旧 maxHp 做差值，结果不可信）
  const hpBefore = Number(m.hp);
  const maxBefore = Number(m.maxHp);
  recalcStats(m);
  if (!Number.isFinite(hpBefore)) m.hp = m.maxHp;
  else if (hpBefore <= 0) m.hp = 0;                                  // 保留倒下状态
  else if (!Number.isFinite(maxBefore) || maxBefore <= 0) m.hp = m.maxHp;
  else if (hpBefore >= maxBefore) m.hp = m.maxHp;                    // 满血
  else m.hp = Math.max(1, Math.round((m.maxHp * hpBefore) / maxBefore));
}

function fillStats(
  src: Monster['iv'] | undefined,
  fallback: Monster['iv'],
  min: number,
  max: number,
): Monster['iv'] {
  const keys: (keyof Monster['iv'])[] = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
  const out = { ...fallback };
  for (const k of keys) {
    const v = src?.[k];
    out[k] = clampInt(v, min, max, fallback[k]);
  }
  return out;
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function isMonsterLike(m: unknown): m is Monster {
  return !!m && typeof m === 'object' && typeof (m as Monster).speciesId === 'string';
}
