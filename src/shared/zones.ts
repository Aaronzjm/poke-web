import type { Element } from './types';

/**
 * 地图区域表。
 *
 * 这里是「数据」不是「渲染」：坐标、草丛、出口、怪种分布全在 shared 层，
 * 因为野生怪的生成规则（等级、属性、稀有度）会影响战斗难度，
 * 属于游戏规则的一部分，不是画面的一部分。client 只负责把 boxes 画出来。
 *
 * 画布 960×540，HUD 占住底部 y>438，可行走区是 y ∈ [24, 428]。
 */

export interface GrassPatch {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ZoneLink {
  /** 出口矩形（落在可行走范围内的地面） */
  x: number;
  y: number;
  w: number;
  h: number;
  to: string;
  /** 到达目标区域后玩家出现的位置 */
  spawnX: number;
  spawnY: number;
  label: string;
}

export interface ZoneMon {
  speciesId: string;
  /** 相对「队伍平均等级」的偏移 */
  minOffset: number;
  maxOffset: number;
  /** 抽样权重，越大越常见 */
  weight: number;
}

export interface Zone {
  id: string;
  name: string;
  /** 一句话说明，进图时弹在 toast 上 */
  desc: string;
  ground: number;
  /** 道路/小径颜色 */
  path: number;
  grass: number;
  grassEdge: number;
  /** 背景装饰块（水面、沙地、石地之类） */
  decor: { x: number; y: number; w: number; h: number; color: number; alpha?: number }[];
  grassPatches: GrassPatch[];
  /** 野生怪刷新数量 */
  wildCount: number;
  /** 进图时展示的等级下限（跟队伍平均等级取大值） */
  baseLevel: number;
  /** 区域等级上限，挡住低等级玩家在高级地图刷怪 */
  capLevel: number;
  /** 主属性，用来给野生怪配招/配色提示 */
  theme: Element;
  monsters: ZoneMon[];
  links: ZoneLink[];
}

/** 四张地图串成环：中央草原 → 西边湖畔 → 南边洞窟 → 东边海滨 → 回中央 */
export const ZONES: Record<string, Zone> = {
  meadow: {
    id: 'meadow',
    name: '常磐草原',
    desc: '起点。草地平缓，草食系和虫系出没。',
    ground: 0x3a5a3a,
    path: 0xb8a878,
    grass: 0x2d7a2d,
    grassEdge: 0x4a9a4a,
    decor: [
      { x: 40, y: 40, w: 90, h: 60, color: 0x2a4a2a, alpha: 0.6 },
      { x: 830, y: 330, w: 100, h: 70, color: 0x2a4a2a, alpha: 0.6 },
    ],
    grassPatches: [
      { x: 120, y: 80, w: 220, h: 125 },
      { x: 580, y: 80, w: 250, h: 140 },
      { x: 150, y: 290, w: 230, h: 125 },
      { x: 600, y: 280, w: 240, h: 130 },
    ],
    wildCount: 7,
    baseLevel: 3,
    capLevel: 12,
    theme: 'grass',
    monsters: [
      { speciesId: 'caterpie', minOffset: -2, maxOffset: 1, weight: 30 },
      { speciesId: 'oddish', minOffset: -1, maxOffset: 2, weight: 22 },
      { speciesId: 'nidoranf', minOffset: -1, maxOffset: 2, weight: 18 },
      { speciesId: 'pikachu', minOffset: 0, maxOffset: 3, weight: 14 },
      { speciesId: 'bulbasaur', minOffset: 1, maxOffset: 4, weight: 10 },
      { speciesId: 'sandshrew', minOffset: 0, maxOffset: 3, weight: 6 },
    ],
    links: [
      { x: 12, y: 200, w: 44, h: 130, to: 'lakeside', spawnX: 890, spawnY: 265, label: '← 西：湖畔' },
      { x: 456, y: 376, w: 48, h: 38, to: 'cavern', spawnX: 480, spawnY: 70, label: '↓ 南：洞窟' },
      { x: 904, y: 200, w: 44, h: 130, to: 'coast', spawnX: 70, spawnY: 265, label: '东：海滨 →' },
    ],
  },

  lakeside: {
    id: 'lakeside',
    name: '欧鲁安湖畔',
    desc: '水面开阔。水系与草系强度明显高于草原。',
    ground: 0x2f5048,
    path: 0xa8a880,
    grass: 0x2a6a4a,
    grassEdge: 0x4a9a72,
    decor: [
      // 湖要避开中间的纵向小径（x 458–502），否则一个矩形被路劈成两半，
      // 看上去像渲染错位。拆成左右两片水塘，中间留给小路通过。
      { x: 296, y: 70, w: 156, h: 152, color: 0x2a5570, alpha: 0.92 },
      { x: 340, y: 96, w: 84, h: 96, color: 0x3a7590, alpha: 0.5 },
      { x: 508, y: 70, w: 152, h: 152, color: 0x2a5570, alpha: 0.92 },
      { x: 536, y: 96, w: 88, h: 96, color: 0x3a7590, alpha: 0.5 },
      { x: 70, y: 330, w: 120, h: 70, color: 0x3a5a40, alpha: 0.7 },
    ],
    grassPatches: [
      { x: 60, y: 60, w: 200, h: 120 },
      { x: 700, y: 70, w: 200, h: 130 },
      { x: 120, y: 280, w: 240, h: 130 },
      { x: 620, y: 270, w: 240, h: 140 },
    ],
    wildCount: 6,
    baseLevel: 8,
    capLevel: 22,
    theme: 'water',
    monsters: [
      { speciesId: 'squirtle', minOffset: -1, maxOffset: 3, weight: 28 },
      { speciesId: 'oddish', minOffset: 0, maxOffset: 4, weight: 20 },
      { speciesId: 'bulbasaur', minOffset: 0, maxOffset: 4, weight: 20 },
      { speciesId: 'metapod', minOffset: -1, maxOffset: 3, weight: 16 },
      { speciesId: 'wartortle', minOffset: 2, maxOffset: 6, weight: 10 },
      { speciesId: 'ivysaur', minOffset: 2, maxOffset: 6, weight: 6 },
    ],
    links: [
      { x: 904, y: 200, w: 44, h: 130, to: 'meadow', spawnX: 70, spawnY: 265, label: '东：草原 →' },
      { x: 456, y: 376, w: 48, h: 38, to: 'cavern', spawnX: 120, spawnY: 70, label: '↓ 南：洞窟' },
    ],
  },

  cavern: {
    id: 'cavern',
    name: '岩山洞窟',
    desc: '地面系与岩石系的主场。物防厚，速度慢，适合练物攻。',
    ground: 0x413b39,
    path: 0x867c74,
    // 洞窟里的「草丛」实际是碎石堆，必须比地表明显亮一档，
    // 否则玩家分不清哪块能遇敌（第一批截图里两者几乎同色）
    grass: 0x6e5c44,
    grassEdge: 0xa89070,
    decor: [
      { x: 60, y: 60, w: 160, h: 100, color: 0x35302e, alpha: 0.85 },
      { x: 740, y: 80, w: 160, h: 110, color: 0x35302e, alpha: 0.85 },
      { x: 380, y: 300, w: 200, h: 100, color: 0x35302e, alpha: 0.85 },
    ],
    grassPatches: [
      { x: 100, y: 70, w: 220, h: 120 },
      { x: 620, y: 70, w: 230, h: 125 },
      { x: 130, y: 280, w: 220, h: 130 },
      { x: 610, y: 270, w: 240, h: 140 },
    ],
    wildCount: 6,
    baseLevel: 14,
    capLevel: 32,
    theme: 'ground',
    monsters: [
      { speciesId: 'sandshrew', minOffset: -1, maxOffset: 3, weight: 30 },
      { speciesId: 'saddle', minOffset: 2, maxOffset: 6, weight: 18 },
      { speciesId: 'nidoranf', minOffset: -1, maxOffset: 3, weight: 16 },
      { speciesId: 'nidorina', minOffset: 2, maxOffset: 6, weight: 14 },
      { speciesId: 'charmander', minOffset: 0, maxOffset: 4, weight: 12 },
      { speciesId: 'charmeleon', minOffset: 3, maxOffset: 7, weight: 6 },
    ],
    links: [
      { x: 456, y: 12, w: 48, h: 34, to: 'meadow', spawnX: 480, spawnY: 370, label: '↑ 北：草原' },
      { x: 456, y: 376, w: 48, h: 38, to: 'coast', spawnX: 480, spawnY: 70, label: '↓ 南：海滨' },
      // 湖畔的南口通到这里，这里必须留一条回湖畔的路，否则从湖边进来就出不去了
      { x: 12, y: 200, w: 44, h: 130, to: 'lakeside', spawnX: 70, spawnY: 265, label: '← 西：湖畔' },
    ],
  },

  coast: {
    id: 'coast',
    name: '南岛海滨',
    desc: '终盘地图。进化型出没，等级最高，收益也最高。',
    ground: 0x3a5a6a,
    path: 0xd8c890,
    grass: 0x2a7a6a,
    grassEdge: 0x4aa890,
    decor: [
      { x: 0, y: 330, w: 960, h: 100, color: 0x2a6080, alpha: 0.85 },
      { x: 700, y: 60, w: 200, h: 110, color: 0x3a5040, alpha: 0.7 },
    ],
    grassPatches: [
      { x: 90, y: 70, w: 220, h: 125 },
      { x: 560, y: 80, w: 240, h: 130 },
      { x: 140, y: 260, w: 230, h: 90 },
      { x: 620, y: 250, w: 230, h: 90 },
    ],
    wildCount: 6,
    baseLevel: 22,
    capLevel: 45,
    theme: 'water',
    monsters: [
      { speciesId: 'wartortle', minOffset: -1, maxOffset: 3, weight: 24 },
      { speciesId: 'blastoise', minOffset: 2, maxOffset: 6, weight: 12 },
      { speciesId: 'raichu', minOffset: -1, maxOffset: 3, weight: 20 },
      { speciesId: 'butterfly', minOffset: -1, maxOffset: 3, weight: 18 },
      { speciesId: 'gloom', minOffset: 0, maxOffset: 4, weight: 16 },
      { speciesId: 'charizard', minOffset: 3, maxOffset: 8, weight: 10 },
    ],
    links: [
      { x: 12, y: 200, w: 44, h: 130, to: 'meadow', spawnX: 870, spawnY: 265, label: '← 西：草原' },
      { x: 456, y: 12, w: 48, h: 34, to: 'cavern', spawnX: 480, spawnY: 370, label: '↑ 北：洞窟' },
    ],
  },
};

export const ZONE_IDS = Object.keys(ZONES);
export const DEFAULT_ZONE = 'meadow';

export function getZone(id: string | undefined): Zone {
  return (id && ZONES[id]) || ZONES[DEFAULT_ZONE]!;
}

/** 出口在地面上时用的颜色（比道路更醒目的箭头底色） */
export const LINK_COLOR = 0x6a8a3a;
export const LINK_COLOR_LOCKED = 0x6a5a4a;
