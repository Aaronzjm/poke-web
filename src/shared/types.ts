// ===== 基础类型 =====

export type Element =
  | 'normal' | 'fire' | 'water' | 'grass' | 'electric'
  | 'ice' | 'fighting' | 'poison' | 'ground' | 'flying'
  | 'psychic' | 'bug' | 'rock' | 'ghost' | 'dragon'
  | 'dark' | 'steel' | 'fairy';

export interface MoveDef {
  id: string;
  name: string;
  element: Element;
  category: 'physical' | 'special';
  power: number;       // 0 = 变化技
  accuracy: number;    // 0-1
  pp: number;
  spCost: number;      // 实时战斗的能量消耗
  cooldownMs: number;  // 技能独立冷却
  effect?: 'heal' | 'burn' | 'paralyze' | 'sleep' | 'poison' | 'none';
  effectChance?: number;
  healAmount?: number;
}

export interface SpeciesDef {
  id: string;
  name: string;
  element1: Element;
  element2?: Element;
  base: { hp: number; atk: number; def: number; spAtk: number; spDef: number; speed: number };
  moves: string[];     // 可学技能 ID
  catchRate: number;   // 0-255，越高越好抓
  color: number;       // 测试阶段用色块代替精灵图
  shape: 'circle' | 'square' | 'triangle' | 'diamond'; // 测试阶段形状
  evolveTo?: string;   // 进化目标
  evolveLevel?: number; // 达到该等级进化
}

export type ItemKind = 'ball' | 'heal' | 'status' | 'pp';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  desc: string;
  amount?: number;                       // heal: 回血量（固定值或百分比见 healRatio）
  healRatio?: number;
  cures?: Monster['status'][];           // status: 可解除的状态
  ppAmount?: number;                     // pp: 恢复每个技能的 PP
  ballBonus?: number;                    // ball: 捕捉倍率
  price: number;                         // 商店售价（以后用）
}

export interface MoveSlot {
  moveId: string;
  pp: number;
}

export interface Monster {
  uid: string;
  speciesId: string;
  level: number;
  exp: number;
  iv: { hp: number; atk: number; def: number; spAtk: number; spDef: number; speed: number };
  ev: { hp: number; atk: number; def: number; spAtk: number; spDef: number; speed: number };
  nature: string;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  spAtk: number;
  spDef: number;
  speed: number;
  moves: MoveSlot[];
  status: 'none' | 'poison' | 'paralyze' | 'sleep' | 'burn' | 'freeze';
  statusTurns: number;
  ability: string;
  heldItem: string | null;
}

export interface Combatant {
  side: 'player' | 'wild';
  monster: Monster;
  sp: number;
  maxSp: number;
  stages: { atk: number; def: number; spAtk: number; spDef: number; speed: number };
  cooldowns: Record<string, number>;  // moveId -> 剩余冷却毫秒
  lastActionAt: number;               // 上次行动时刻（ms）
  guarding: boolean;
  guardUntil: number;
}

export interface BattleState {
  tick: number;              // 整数 tick 编号（30Hz）
  elapsedMs: number;
  player: Combatant;
  wild: Combatant;
  log: string[];
  phase: 'fighting' | 'caught' | 'playerWin' | 'playerLose' | 'fled';
  catchAttempts: number;
  rngSeed: number;
  /**
   * 出招回调：任意一方真正打出招式时触发，用于播特效。
   * 逻辑层不认识 Phaser，这里只上报「谁、打了什么」，渲染层自己决定怎么演。
   */
  onMove?: (side: 'player' | 'wild', moveId: string) => void;
}

export interface BattleInput {
  type: 'skill' | 'switch' | 'ball' | 'run' | 'guard' | 'item';
  moveId?: string;
  slot?: number;
  ballType?: 'poke' | 'great' | 'ultra';
  itemId?: string;
}

export interface PokedexEntry {
  seen: boolean;
  caught: boolean;
  count: number;
}

export interface PlayerState {
  party: Monster[];
  box: Monster[];
  items: Record<string, number>;
  activeIndex: number;
  pokedex: Record<string, PokedexEntry>;
  badges: number;
  wins: number;
  /** 金币。买道具的唯一货币来源：打赢野怪、卖怪、卖道具 */
  money: number;
  /** 当前所在地图 id（见 shared/zones.ts）。老存档没有这个字段，兜底到默认地图 */
  zone: string;
  /** 玩家在地图上的坐标。切图与读档都要用，否则读档后人物会落在别的地图坐标上 */
  posX: number;
  posY: number;
}
