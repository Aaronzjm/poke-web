import type { Monster, PlayerState } from './types';
import { MOVES } from './data';
import { recalcStats } from './damage';

const SAVE_KEY = 'poke-web-save-v1';

interface SaveData {
  version: number;
  savedAt: number;
  player: PlayerState;
}

export function saveGame(player: PlayerState): boolean {
  try {
    const data: SaveData = { version: 1, savedAt: Date.now(), player };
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
    const data = JSON.parse(raw) as SaveData;
    if (data.version !== 1 || !data.player?.party?.length) return null;
    // 恢复后重算属性（防止旧存档数据不完整）
    for (const m of data.player.party) normalizeMonster(m);
    for (const m of data.player.box) normalizeMonster(m);
    data.player.activeIndex = Math.min(data.player.activeIndex, data.player.party.length - 1);
    // 兼容旧存档：补齐新增字段
    data.player.pokedex ??= {};
    for (const m of [...data.player.party, ...data.player.box]) {
      data.player.pokedex[m.speciesId] ??= { seen: true, caught: true, count: 0 };
      data.player.pokedex[m.speciesId]!.caught = true;
      data.player.pokedex[m.speciesId]!.count++;
    }
    data.player.badges ??= 0;
    data.player.wins ??= 0;
    const defaults: Record<string, number> = {
      potion: 5, superPotion: 2, antidote: 2, paralyzeHeal: 2,
      awakening: 1, burnHeal: 1, fullHeal: 1, ether: 2,
    };
    data.player.items ??= {};
    for (const [k, v] of Object.entries(defaults)) data.player.items[k] ??= v;
    return data.player;
  } catch {
    return null;
  }
}

function normalizeMonster(m: Monster): void {
  m.iv ??= { hp: 15, atk: 15, def: 15, spAtk: 15, spDef: 15, speed: 15 };
  m.ev ??= { hp: 0, atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0 };
  m.nature ??= 'hardy';
  m.status ??= 'none';
  m.exp ??= 0;
  m.moves ??= [];
  for (const s of m.moves) if (!MOVES[s.moveId]) s.moveId = 'tackle';
  recalcStats(m);
  m.hp = Math.min(m.maxHp, Math.max(1, m.hp));
}

export function clearSave(): void {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

export function hasSave(): boolean {
  try { return localStorage.getItem(SAVE_KEY) !== null; } catch { return false; }
}
