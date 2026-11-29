import type { Element, MoveDef, SpeciesDef, ItemDef } from './types';

// ===== 属性相克矩阵 =====
// key: 攻击方属性，value: 被攻击属性 -> 倍率
// 未列出的组合默认为 1
const C: Record<Element, Partial<Record<Element, number>>> = {
  normal:   { rock: 0.5, ghost: 0, steel: 0.5 },
  fire:     { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
  water:    { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
  grass:    { fire: 0.5, water: 2, grass: 0.5, poison: 0.5, ground: 2, flying: 0.5, bug: 0.5, rock: 2, dragon: 0.5, steel: 0.5 },
  electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
  ice:      { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
  fighting: { normal: 2, ice: 2, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: 0.5 },
  poison:   { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
  ground:   { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
  flying:   { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
  psychic:  { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
  bug:      { fire: 0.5, grass: 2, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2, ghost: 0.5, dark: 2, steel: 0.5, fairy: 0.5 },
  rock:     { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
  ghost:    { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
  dragon:   { dragon: 2, steel: 0.5, fairy: 0 },
  dark:     { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, fairy: 0.5 },
  steel:    { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5, fairy: 2 },
  fairy:    { fire: 0.5, fighting: 2, poison: 0.5, dragon: 2, dark: 2, steel: 0.5 },
};

export function typeMultiplier(atk: Element, def: Element | undefined): number {
  if (!def) return 1;
  return C[atk]?.[def] ?? 1;
}

// ===== 技能表 =====
export const MOVES: Record<string, MoveDef> = {
  tackle:      { id: 'tackle',      name: '撞击',     element: 'normal',   category: 'physical', power: 40,  accuracy: 1,   pp: 35, spCost: 8,  cooldownMs: 900 },
  quickAttack: { id: 'quickAttack', name: '电光石火', element: 'normal',   category: 'physical', power: 40,  accuracy: 1,   pp: 30, spCost: 6,  cooldownMs: 600 },
  ember:       { id: 'ember',       name: '火花',     element: 'fire',     category: 'special',  power: 40,  accuracy: 1,   pp: 25, spCost: 10, cooldownMs: 1000, effect: 'burn', effectChance: 0.1 },
  fireBlast:   { id: 'fireBlast',   name: '大字爆炎', element: 'fire',     category: 'special',  power: 110, accuracy: 0.85, pp: 5,  spCost: 35, cooldownMs: 2600 },
  waterGun:    { id: 'waterGun',    name: '水枪',     element: 'water',    category: 'special',  power: 40,  accuracy: 1,   pp: 25, spCost: 10, cooldownMs: 1000 },
  hydroPump:   { id: 'hydroPump',   name: '水炮',     element: 'water',    category: 'special',  power: 110, accuracy: 0.8,  pp: 5,  spCost: 35, cooldownMs: 2600 },
  vineWhip:    { id: 'vineWhip',    name: '藤鞭',     element: 'grass',    category: 'physical', power: 45,  accuracy: 1,   pp: 25, spCost: 10, cooldownMs: 1000 },
  solarBeam:   { id: 'solarBeam',   name: '阳光烈焰', element: 'grass',    category: 'special',  power: 120, accuracy: 1,   pp: 10, spCost: 38, cooldownMs: 2800 },
  thunderShock:{ id: 'thunderShock',name: '电击',     element: 'electric', category: 'special',  power: 40,  accuracy: 1,   pp: 30, spCost: 10, cooldownMs: 1000, effect: 'paralyze', effectChance: 0.1 },
  thunderbolt: { id: 'thunderbolt', name: '十万伏特', element: 'electric', category: 'special',  power: 90,  accuracy: 1,   pp: 15, spCost: 28, cooldownMs: 2000, effect: 'paralyze', effectChance: 0.1 },
  iceBeam:     { id: 'iceBeam',     name: '冰冻光束', element: 'ice',      category: 'special',  power: 90,  accuracy: 1,   pp: 10, spCost: 28, cooldownMs: 2000 },
  confusion:   { id: 'confusion',   name: '念力',     element: 'psychic',  category: 'special',  power: 50,  accuracy: 1,   pp: 25, spCost: 12, cooldownMs: 1100 },
  psychic:     { id: 'psychic',     name: '精神强念', element: 'psychic',  category: 'special',  power: 90,  accuracy: 1,   pp: 10, spCost: 30, cooldownMs: 2200 },
  bite:        { id: 'bite',        name: '咬住',     element: 'dark',     category: 'physical', power: 60,  accuracy: 1,   pp: 25, spCost: 14, cooldownMs: 1200 },
  crunch:      { id: 'crunch',      name: '咬碎',     element: 'dark',     category: 'physical', power: 80,  accuracy: 1,   pp: 15, spCost: 26, cooldownMs: 1900 },
  rockThrow:   { id: 'rockThrow',   name: '落石',     element: 'rock',     category: 'physical', power: 50,  accuracy: 0.9, pp: 15, spCost: 12, cooldownMs: 1100 },
  earthquake:  { id: 'earthquake',  name: '地震',     element: 'ground',   category: 'physical', power: 100, accuracy: 1,   pp: 10, spCost: 32, cooldownMs: 2400 },
  wingAttack:  { id: 'wingAttack',  name: '翅膀攻击', element: 'flying',   category: 'physical', power: 60,  accuracy: 1,   pp: 25, spCost: 14, cooldownMs: 1200 },
  bodySlam:    { id: 'bodySlam',    name: '泰山压顶', element: 'normal',   category: 'physical', power: 85,  accuracy: 1,   pp: 15, spCost: 26, cooldownMs: 1900, effect: 'paralyze', effectChance: 0.3 },
  rest:        { id: 'rest',        name: '睡觉',     element: 'normal',   category: 'special',  power: 0,   accuracy: 1,   pp: 10, spCost: 20, cooldownMs: 8000, effect: 'heal', healAmount: 0.5 },
  toxic:       { id: 'toxic',       name: '剧毒',     element: 'poison',   category: 'special',  power: 0,   accuracy: 0.9, pp: 10, spCost: 18, cooldownMs: 6000, effect: 'poison' },
  spiderWeb:   { id: 'spiderWeb',   name: '蜘蛛网',   element: 'bug',      category: 'special',  power: 0,   accuracy: 1,   pp: 10, spCost: 16, cooldownMs: 5000, effect: 'paralyze' },
};

// ===== 怪种表（关都前 20，配色块）=====
export const SPECIES: Record<string, SpeciesDef> = {
  bulbasaur:  { id: 'bulbasaur',  name: '妙蛙种子', element1: 'grass',   element2: 'poison', base: { hp: 45, atk: 49, def: 49, spAtk: 65, spDef: 65, speed: 45 }, moves: ['tackle', 'vineWhip', 'solarBeam', 'toxic'], catchRate: 45, color: 0x78c850, shape: 'circle', evolveTo: 'ivysaur', evolveLevel: 16 },
  ivysaur:    { id: 'ivysaur',    name: '妙蛙草',   element1: 'grass',   element2: 'poison', base: { hp: 60, atk: 62, def: 63, spAtk: 80, spDef: 80, speed: 60 }, moves: ['tackle', 'vineWhip', 'solarBeam', 'toxic'], catchRate: 45, color: 0x5fbd50, shape: 'circle', evolveTo: 'venusaur', evolveLevel: 32 },
  venusaur:   { id: 'venusaur',   name: '妙蛙花',   element1: 'grass',   element2: 'poison', base: { hp: 80, atk: 82, def: 83, spAtk: 100, spDef: 100, speed: 80 }, moves: ['vineWhip', 'solarBeam', 'toxic', 'bodySlam'], catchRate: 45, color: 0x4f9c42, shape: 'circle' },
  charmander: { id: 'charmander', name: '小火龙',   element1: 'fire',    base: { hp: 39, atk: 52, def: 43, spAtk: 60, spDef: 50, speed: 65 }, moves: ['tackle', 'ember', 'fireBlast', 'bite'], catchRate: 45, color: 0xf08030, shape: 'triangle', evolveTo: 'charmeleon', evolveLevel: 16 },
  charmeleon: { id: 'charmeleon', name: '火恐龙',   element1: 'fire',    base: { hp: 58, atk: 64, def: 58, spAtk: 80, spDef: 65, speed: 80 }, moves: ['ember', 'fireBlast', 'bite', 'bodySlam'], catchRate: 45, color: 0xe06020, shape: 'triangle', evolveTo: 'charizard', evolveLevel: 36 },
  charizard:  { id: 'charizard',  name: '喷火龙',   element1: 'fire',    element2: 'flying', base: { hp: 78, atk: 84, def: 78, spAtk: 109, spDef: 85, speed: 100 }, moves: ['fireBlast', 'wingAttack', 'bodySlam', 'crunch'], catchRate: 45, color: 0xd04020, shape: 'triangle' },
  squirtle:   { id: 'squirtle',   name: '杰尼龟',   element1: 'water',   base: { hp: 44, atk: 48, def: 65, spAtk: 50, spDef: 64, speed: 43 }, moves: ['tackle', 'waterGun', 'hydroPump', 'bite'], catchRate: 45, color: 0x6890f0, shape: 'circle', evolveTo: 'wartortle', evolveLevel: 16 },
  wartortle:  { id: 'wartortle',  name: '卡咪龟',   element1: 'water',   base: { hp: 59, atk: 63, def: 80, spAtk: 65, spDef: 80, speed: 58 }, moves: ['waterGun', 'hydroPump', 'bite', 'bodySlam'], catchRate: 45, color: 0x5878d8, shape: 'circle', evolveTo: 'blastoise', evolveLevel: 36 },
  blastoise:  { id: 'blastoise',  name: '水箭龟',   element1: 'water',   base: { hp: 79, atk: 83, def: 100, spAtk: 85, spDef: 105, speed: 78 }, moves: ['hydroPump', 'bite', 'bodySlam', 'rest'], catchRate: 45, color: 0x4068c0, shape: 'circle' },
  caterpie:   { id: 'caterpie',   name: '毛毛虫',   element1: 'bug',     base: { hp: 45, atk: 30, def: 35, spAtk: 20, spDef: 20, speed: 45 }, moves: ['tackle', 'spiderWeb'], catchRate: 255, color: 0x78c850, shape: 'square', evolveTo: 'metapod', evolveLevel: 7 },
  metapod:    { id: 'metapod',    name: '铁甲蛹',   element1: 'bug',     base: { hp: 50, atk: 20, def: 55, spAtk: 25, spDef: 25, speed: 30 }, moves: ['tackle', 'spiderWeb'], catchRate: 120, color: 0xa0b060, shape: 'square', evolveTo: 'butterfly', evolveLevel: 10 },
  butterfly:  { id: 'butterfly',  name: '巴大蝶',   element1: 'bug',     element2: 'flying', base: { hp: 60, atk: 45, def: 50, spAtk: 90, spDef: 80, speed: 70 }, moves: ['confusion', 'wingAttack', 'spiderWeb', 'psychic'], catchRate: 45, color: 0xb0a0d0, shape: 'diamond' },
  pikachu:    { id: 'pikachu',    name: '皮卡丘',   element1: 'electric',base: { hp: 35, atk: 55, def: 40, spAtk: 50, spDef: 50, speed: 90 }, moves: ['tackle', 'thunderShock', 'thunderbolt', 'quickAttack'], catchRate: 190, color: 0xf8d030, shape: 'triangle', evolveTo: 'raichu', evolveLevel: 30 },
  raichu:     { id: 'raichu',     name: '雷丘',     element1: 'electric',base: { hp: 60, atk: 90, def: 55, spAtk: 90, spDef: 80, speed: 110 }, moves: ['thunderbolt', 'quickAttack', 'bodySlam', 'psychic'], catchRate: 45, color: 0xe0a820, shape: 'triangle' },
  sandshrew:  { id: 'sandshrew',  name: '穿山鼠',   element1: 'ground',  base: { hp: 50, atk: 75, def: 85, spAtk: 20, spDef: 30, speed: 40 }, moves: ['tackle', 'rockThrow', 'earthquake', 'bite'], catchRate: 255, color: 0xe0c068, shape: 'diamond', evolveTo: 'saddle', evolveLevel: 22 },
  saddle:     { id: 'saddle',     name: '穿山王',   element1: 'ground',  base: { hp: 75, atk: 100, def: 110, spAtk: 45, spDef: 55, speed: 65 }, moves: ['rockThrow', 'earthquake', 'bite', 'bodySlam'], catchRate: 45, color: 0xc8a050, shape: 'diamond' },
  nidoranf:   { id: 'nidoranf',   name: '尼多朗♀', element1: 'poison',  base: { hp: 55, atk: 47, def: 52, spAtk: 40, spDef: 40, speed: 41 }, moves: ['tackle', 'bite', 'toxic', 'rockThrow'], catchRate: 235, color: 0xd878a0, shape: 'circle', evolveTo: 'nidorina', evolveLevel: 16 },
  nidorina:   { id: 'nidorina',   name: '尼多力诺♀',element1: 'poison', base: { hp: 70, atk: 62, def: 67, spAtk: 55, spDef: 55, speed: 56 }, moves: ['bite', 'toxic', 'rockThrow', 'bodySlam'], catchRate: 120, color: 0xc06890, shape: 'circle' },
  oddish:     { id: 'oddish',     name: '走路草',   element1: 'grass',   element2: 'poison', base: { hp: 45, atk: 50, def: 55, spAtk: 75, spDef: 65, speed: 30 }, moves: ['tackle', 'vineWhip', 'toxic', 'solarBeam'], catchRate: 255, color: 0x9060d0, shape: 'circle', evolveTo: 'gloom', evolveLevel: 21 },
  gloom:      { id: 'gloom',      name: '臭臭花',   element1: 'grass',   element2: 'poison', base: { hp: 60, atk: 65, def: 70, spAtk: 85, spDef: 75, speed: 40 }, moves: ['vineWhip', 'toxic', 'solarBeam', 'confusion'], catchRate: 120, color: 0x8050c0, shape: 'circle' },
};

export const SPECIES_IDS = Object.keys(SPECIES);

export function speciesName(id: string): string {
  return (SPECIES[id] ?? SPECIES.pikachu)!.name;
}

// ===== 道具表 =====

export const ITEMS: Record<string, ItemDef> = {
  poke:      { id: 'poke',      name: '精灵球',   kind: 'ball',   desc: '捕捉野生宝可梦', ballBonus: 1, price: 100 },
  great:     { id: 'great',     name: '超级球',   kind: 'ball',   desc: '比精灵球更容易捕捉', ballBonus: 1.5, price: 300 },
  ultra:     { id: 'ultra',     name: '高级球',   kind: 'ball',   desc: '捕捉率最高的球', ballBonus: 2, price: 600 },
  potion:    { id: 'potion',    name: '伤药',     kind: 'heal',   desc: '回复 30 HP', amount: 30, price: 150 },
  superPotion:{ id: 'superPotion',name: '好伤药',  kind: 'heal',   desc: '回复 80 HP', amount: 80, price: 450 },
  hyperPotion:{ id: 'hyperPotion',name: '高级伤药',kind: 'heal',   desc: '回复 150 HP', amount: 150, price: 900 },
  antidote:  { id: 'antidote',  name: '解毒药',   kind: 'status', desc: '解除中毒', cures: ['poison'], price: 120 },
  paralyzeHeal:{ id: 'paralyzeHeal', name: '麻痹药', kind: 'status', desc: '解除麻痹', cures: ['paralyze'], price: 200 },
  awakening: { id: 'awakening', name: '唤醒药',   kind: 'status', desc: '解除睡眠', cures: ['sleep'], price: 150 },
  burnHeal:  { id: 'burnHeal',  name: '烧伤药',   kind: 'status', desc: '解除灼伤', cures: ['burn'], price: 150 },
  fullHeal:  { id: 'fullHeal',  name: '万能药',   kind: 'status', desc: '解除全部异常状态', cures: ['poison','paralyze','sleep','burn','freeze'], price: 400 },
  ether:     { id: 'ether',     name: 'PP 回复剂', kind: 'pp',    desc: '每个技能恢复 10 PP', ppAmount: 10, price: 250 },
};

export const ITEM_IDS = Object.keys(ITEMS);
export function itemName(id: string): string { return (ITEMS[id] ?? ITEMS.poke!).name; }
