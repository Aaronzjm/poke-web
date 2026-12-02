import type { Monster, PlayerState } from './types';
import { ITEMS, SPECIES, speciesName } from './data';

/**
 * 商店 / 金币的纯规则层。
 *
 * 放 shared/ 而不是 client/：这些都是「改变玩家资源」的规则，
 * 以后接联机或者做「远程交易」时后端要能直接算，不能依赖 Phaser。
 * 界面只负责把结果画出来。
 */

/** 新档启动资金。够买 5 个球，不会让人一上来就卡住 */
export const START_MONEY = 500;

/** 卖出回收比例：半价。买进来立刻卖出去要亏一半，防止刷差价 */
export const SELL_RATIO = 0.5;

/** 单个道具的售价（买） */
export function buyPrice(itemId: string): number {
  return ITEMS[itemId]?.price ?? 0;
}

/** 单个道具的回收价（卖）。至少 1 块，否则 1 块钱的球卖 0 块很奇怪 */
export function sellPrice(itemId: string): number {
  return Math.max(1, Math.floor(buyPrice(itemId) * SELL_RATIO));
}

/**
 * 卖一只精灵能拿多少钱。
 *
 * 换成「等级 × 种族值系数」，让高等级和高种族的更值钱，
 * 但不是线性的（免得刷低级怪练到 100 级卖天价）：
 * 等级取平方根，配合种族值总和做基准。
 */
export function sellMonsterPrice(m: Monster): number {
  const sp = SPECIES[m.speciesId];
  const baseTotal = sp
    ? sp.base.hp + sp.base.atk + sp.base.def + sp.base.spAtk + sp.base.spDef + sp.base.speed
    : 300;
  // 300 种族值 → 系数 1.0，600 → 1.6，最低 0.5
  const speciesFactor = Math.max(0.5, Math.min(1.8, baseTotal / 300));
  return Math.max(10, Math.floor(Math.sqrt(m.level) * 28 * speciesFactor));
}

export interface TradeResult {
  ok: boolean;
  msg: string;
  /** 本次变动的金额，用于界面显示 +/- */
  delta: number;
}

/** 买一个道具：钱够就扣钱加货 */
export function buyItem(player: PlayerState, itemId: string, count = 1): TradeResult {
  const item = ITEMS[itemId];
  if (!item) return { ok: false, msg: '没有这件商品', delta: 0 };
  if (count <= 0) return { ok: false, msg: '数量不对', delta: 0 };
  const cost = buyPrice(itemId) * count;
  if (player.money < cost) {
    return { ok: false, msg: `金币不足（还差 ${cost - player.money}）`, delta: 0 };
  }
  player.money -= cost;
  player.items[itemId] = (player.items[itemId] ?? 0) + count;
  return { ok: true, msg: `买了 ${item.name} ×${count}`, delta: -cost };
}

/** 卖一个道具：有货才卖得掉 */
export function sellItem(player: PlayerState, itemId: string, count = 1): TradeResult {
  const item = ITEMS[itemId];
  if (!item) return { ok: false, msg: '没有这件商品', delta: 0 };
  const have = player.items[itemId] ?? 0;
  if (count <= 0 || have < count) return { ok: false, msg: '数量不够', delta: 0 };
  const gain = sellPrice(itemId) * count;
  player.items[itemId] = have - count;
  player.money += gain;
  return { ok: true, msg: `卖了 ${item.name} ×${count}`, delta: gain };
}

/**
 * 卖一只精灵（从队伍或箱子移出）。
 * 队伍里最后一只不能卖——卖掉就没法打了。
 */
export function sellMonster(player: PlayerState, uid: string): TradeResult {
  const inParty = player.party.findIndex((m) => m.uid === uid);
  const inBox = player.box.findIndex((m) => m.uid === uid);
  if (inParty < 0 && inBox < 0) return { ok: false, msg: '找不到这只精灵', delta: 0 };
  if (player.party.length <= 1 && inParty >= 0) {
    return { ok: false, msg: '队伍里最后一只不能卖', delta: 0 };
  }

  const target = inParty >= 0 ? player.party[inParty]! : player.box[inBox]!;
  const gain = sellMonsterPrice(target);
  if (inParty >= 0) {
    // 出场位要跟着修。顺序必须是「先按删除位置平移、再夹进合法范围」，
    // 反过来先夹再平移会多减一次，卖队伍第一位时场上的怪会指错。
    const removedActive = player.activeIndex === inParty;
    player.party.splice(inParty, 1);
    if (inParty < player.activeIndex) player.activeIndex--;
    if (player.activeIndex >= player.party.length) player.activeIndex = player.party.length - 1;
    if (player.activeIndex < 0) player.activeIndex = 0;
    // 卖掉的正是场上那只：后面的怪会顶上来，但如果顶上来的是倒下的，改挑一只活的
    if (removedActive) {
      const alive = player.party.findIndex((m) => m.hp > 0);
      if (alive >= 0) player.activeIndex = alive;
    }
  } else {
    player.box.splice(inBox, 1);
  }
  player.money += gain;
  return { ok: true, msg: `${speciesName(target.speciesId)} 卖了 ${gain} 金币`, delta: gain };
}

/** 从队伍放进箱子。队伍至少留一只 */
export function moveToBox(player: PlayerState, uid: string): TradeResult {
  if (player.party.length <= 1) return { ok: false, msg: '队伍里最后一只不能放进箱子', delta: 0 };
  const idx = player.party.findIndex((m) => m.uid === uid);
  if (idx < 0) return { ok: false, msg: '队伍里没有这只', delta: 0 };
  const [m] = player.party.splice(idx, 1);
  player.box.push(m!);
  if (player.activeIndex >= player.party.length) player.activeIndex = player.party.length - 1;
  else if (idx < player.activeIndex) player.activeIndex--;
  return { ok: true, msg: `${speciesName(m!.speciesId)} 放进箱子`, delta: 0 };
}

/** 从箱子取进队伍。队伍满 6 只时必须先腾位 */
export function moveToParty(player: PlayerState, uid: string): TradeResult {
  const idx = player.box.findIndex((m) => m.uid === uid);
  if (idx < 0) return { ok: false, msg: '箱子里没有这只', delta: 0 };
  if (player.party.length >= 6) return { ok: false, msg: '队伍已满 6 只，先放一只进箱子', delta: 0 };
  const [m] = player.box.splice(idx, 1);
  player.party.push(m!);
  return { ok: true, msg: `${speciesName(m!.speciesId)} 加入队伍`, delta: 0 };
}

/** 精灵还能不能上场（用于箱子里标灰）。HP 有、且至少有一个招式还有 PP */
export function isUsable(m: Monster): boolean {
  // 只认当前 PP。别加「或者该招式最大 PP > 0」这类兜底 —— 那个条件恒为真，
  // 会让 PP 全空的怪也显示成可用（踩过一次）。
  return m.hp > 0 && m.moves.some((s) => s.pp > 0);
}
