import Phaser from 'phaser';
import type { PlayerState } from '../../shared/types';
import { ITEMS, ITEM_IDS, speciesName } from '../../shared/data';
import {
  buyItem, sellItem, sellPrice, sellMonsterPrice, sellMonster, buyPrice,
} from '../../shared/shop';

export interface ShopPanelOptions {
  scene: Phaser.Scene;
  width: number;
  height: number;
  player: PlayerState;
  /** 数据变了（钱/道具/队伍）就通知外面刷新 HUD 并存档 */
  onChange: (msg: string) => void;
  onClose: () => void;
}

type Tab = 'buy' | 'sell';

const PANEL_W = 760;
const PANEL_H = 470;

/** 买/卖商品的分组顺序：球在最前，因为最常买 */
const KIND_ORDER: { kind: string; label: string; color: number }[] = [
  { kind: 'ball', label: '精灵球', color: 0xff8866 },
  { kind: 'heal', label: '恢复道具', color: 0x66dd88 },
  { kind: 'status', label: '状态道具', color: 0x66ccdd },
  { kind: 'pp', label: '技能道具', color: 0xccaa66 },
];

/**
 * 商店面板：买道具 / 卖道具 / 卖精灵。
 *
 * 只负责界面与点击，所有金额和库存规则都在 `shared/shop.ts`。
 * 每次交易成功后调 `onChange`，由外面统一 refreshHUD + 存档。
 */
export class ShopPanel {
  private root: Phaser.GameObjects.Container;
  private listLayer: Phaser.GameObjects.Container;
  private moneyText: Phaser.GameObjects.Text;
  private hintText: Phaser.GameObjects.Text;
  private tab: Tab = 'buy';
  private tabBtns: { bg: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text; key: Tab }[] = [];

  constructor(private opts: ShopPanelOptions) {
    const { scene, width, height } = opts;
    this.root = scene.add.container(0, 0).setDepth(215);
    this.root.add(scene.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.84));

    const cx = width / 2;
    const cy = height / 2;
    this.root.add(scene.add.rectangle(cx, cy, PANEL_W, PANEL_H, 0x1a2028, 0.99)
      .setStrokeStyle(2, 0xffcc66));

    // 标题栏
    this.root.add(scene.add.text(cx - PANEL_W / 2 + 20, cy - PANEL_H / 2 + 14, '友好商店', {
      fontFamily: 'monospace', fontSize: '17px', color: '#ffdd88',
    }));
    this.moneyText = scene.add.text(cx + PANEL_W / 2 - 20, cy - PANEL_H / 2 + 12, '', {
      fontFamily: 'monospace', fontSize: '14px', color: '#ffe066',
    }).setOrigin(1, 0);
    this.root.add(this.moneyText);
    this.root.add(this.closeButton(cx + PANEL_W / 2 - 26, cy - PANEL_H / 2 + 46));

    // 两个 tab
    const tabY = cy - PANEL_H / 2 + 46;
    (['buy', 'sell'] as Tab[]).forEach((key, i) => {
      const x = cx - PANEL_W / 2 + 72 + i * 92;
      const bg = scene.add.rectangle(x, tabY, 84, 26, 0x243448, 1)
        .setStrokeStyle(1, 0x557799).setInteractive({ useHandCursor: true });
      const label = scene.add.text(x, tabY, key === 'buy' ? '购买' : '出售', {
        fontFamily: 'monospace', fontSize: '13px', color: '#cceeff',
      }).setOrigin(0.5);
      bg.on('pointerdown', () => this.switchTab(key));
      this.root.add([bg, label]);
      this.tabBtns.push({ bg, label, key });
    });

    this.listLayer = scene.add.container(0, 0);
    this.root.add(this.listLayer);

    this.hintText = scene.add.text(cx - PANEL_W / 2 + 20, cy + PANEL_H / 2 - 30, '', {
      fontFamily: 'monospace', fontSize: '11px', color: '#99aabb',
    });
    this.root.add(this.hintText);

    this.refresh();
  }

  private closeButton(x: number, y: number) {
    const { scene } = this.opts;
    const bg = scene.add.rectangle(x, y, 62, 24, 0x883333, 1)
      .setStrokeStyle(1, 0xcc6666).setInteractive({ useHandCursor: true });
    bg.on('pointerdown', () => this.close());
    const t = scene.add.text(x, y, '关闭 X', {
      fontFamily: 'monospace', fontSize: '11px', color: '#ffdddd',
    }).setOrigin(0.5);
    return scene.add.container(0, 0).add([bg, t]);
  }

  private switchTab(tab: Tab) {
    if (this.tab === tab) return;
    this.tab = tab;
    this.refresh();
  }

  /** 钱和库存变了就整体重画：数量不多，重画比增量同步省事且不会漏 */
  private refresh() {
    const { scene, player, width, height } = this.opts;
    const cx = width / 2;
    const cy = height / 2;

    this.moneyText.setText(`金币 ${player.money}`);
    for (const b of this.tabBtns) {
      const on = b.key === this.tab;
      b.bg.setFillStyle(on ? 0x2f5a78 : 0x243448, 1).setStrokeStyle(on ? 2 : 1, on ? 0x88ccff : 0x557799);
      b.label.setColor(on ? '#ffffff' : '#8899aa');
    }

    this.listLayer.removeAll(true);

    if (this.tab === 'buy') {
      this.buildBuyList(cx, cy);
      this.hintText.setText('点击商品买 1 个。出售价约为售价的一半，卖精灵按等级和种族值估价。');
    } else {
      this.buildSellList(cx, cy);
      this.hintText.setText('点击道具卖 1 个；队伍里的精灵可以整只卖掉，队伍最后一只不能卖。');
    }
  }

  // ============ 购买页 ============
  private buildBuyList(cx: number, cy: number) {
    const { scene, player } = this.opts;
    const left = cx - PANEL_W / 2 + 20;
    const top = cy - PANEL_H / 2 + 82;
    let y = top;

    for (const group of KIND_ORDER) {
      const ids = ITEM_IDS.filter((id) => ITEMS[id]!.kind === group.kind);
      if (ids.length === 0) continue;

      this.listLayer.add(scene.add.text(left, y, group.label, {
        fontFamily: 'monospace', fontSize: '11px', color: '#aabbcc',
      }));
      y += 18;

      ids.forEach((id, i) => {
        const item = ITEMS[id]!;
        const price = buyPrice(id);
        const canBuy = player.money >= price;
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = left + col * 242;
        const yy = y + row * 54;

        const card = scene.add.rectangle(x, yy, 232, 48, canBuy ? 0x243040 : 0x1e242c, 1)
          .setOrigin(0, 0).setStrokeStyle(1, canBuy ? 0x557799 : 0x333a44);
        const name = scene.add.text(x + 8, yy + 5, `${item.name}`, {
          fontFamily: 'monospace', fontSize: '12px', color: canBuy ? '#ffffff' : '#77808a',
        });
        const desc = scene.add.text(x + 8, yy + 21, item.desc, {
          fontFamily: 'monospace', fontSize: '9px', color: canBuy ? '#88aacc' : '#5a6470',
        });
        const priceText = scene.add.text(x + 8, yy + 33, `${price} 金  持有 ${player.items[id] ?? 0}`, {
          fontFamily: 'monospace', fontSize: '9px',
          color: canBuy ? '#ffe066' : '#886644',
        });

        this.listLayer.add([card, name, desc, priceText]);
        if (canBuy) {
          card.setInteractive({ useHandCursor: true });
          card.on('pointerdown', () => {
            const r = buyItem(player, id, 1);
            if (r.ok) this.opts.onChange(r.msg);
            else this.flashHint(r.msg);
            this.refresh();
          });
        }
      });

      const rows = Math.ceil(ids.length / 3);
      y += rows * 54 + 10;
    }
  }

  // ============ 出售页 ============
  private buildSellList(cx: number, cy: number) {
    const { scene, player } = this.opts;
    const left = cx - PANEL_W / 2 + 20;
    const top = cy - PANEL_H / 2 + 82;

    // 左半：可卖道具（只列持有数 > 0 的）
    this.listLayer.add(scene.add.text(left, top, '道具', {
      fontFamily: 'monospace', fontSize: '11px', color: '#aabbcc',
    }));

    const owned = ITEM_IDS.filter((id) => (player.items[id] ?? 0) > 0);
    if (owned.length === 0) {
      this.listLayer.add(scene.add.text(left, top + 22, '背包里没有可卖的道具', {
        fontFamily: 'monospace', fontSize: '11px', color: '#77808a',
      }));
    }
    owned.slice(0, 12).forEach((id, i) => {
      const item = ITEMS[id]!;
      const price = sellPrice(id);
      const x = left + (i % 2) * 168;
      const yy = top + 22 + Math.floor(i / 2) * 34;
      const card = scene.add.rectangle(x, yy, 158, 30, 0x243040, 1)
        .setOrigin(0, 0).setStrokeStyle(1, 0x557799).setInteractive({ useHandCursor: true });
      const t = scene.add.text(x + 6, yy + 4, `${item.name} ×${player.items[id]}`, {
        fontFamily: 'monospace', fontSize: '10px', color: '#ffffff',
      });
      const p = scene.add.text(x + 6, yy + 18, `卖 ${price} 金`, {
        fontFamily: 'monospace', fontSize: '9px', color: '#ffe066',
      });
      this.listLayer.add([card, t, p]);
      card.on('pointerdown', () => {
        const r = sellItem(player, id, 1);
        if (r.ok) this.opts.onChange(r.msg); else this.flashHint(r.msg);
        this.refresh();
      });
    });

    // 右半：箱子里可以卖的精灵
    const bx = left + 360;
    this.listLayer.add(scene.add.text(bx, top, `箱子里的精灵（${player.box.length}）`, {
      fontFamily: 'monospace', fontSize: '11px', color: '#aabbcc',
    }));
    if (player.box.length === 0) {
      this.listLayer.add(scene.add.text(bx, top + 22, '箱子是空的', {
        fontFamily: 'monospace', fontSize: '11px', color: '#77808a',
      }));
    }
    player.box.slice(0, 8).forEach((m, i) => {
      const y = top + 22 + i * 34;
      const card = scene.add.rectangle(bx, y, 340, 30, 0x2c2430, 1)
        .setOrigin(0, 0).setStrokeStyle(1, 0x775566).setInteractive({ useHandCursor: true });
      const img = scene.add.image(bx + 18, y + 15, `sp-${m.speciesId}`).setDisplaySize(24, 24);
      const t = scene.add.text(bx + 38, y + 4, `${speciesName(m.speciesId)} Lv${m.level}`, {
        fontFamily: 'monospace', fontSize: '11px', color: '#ffffff',
      });
      const p = scene.add.text(bx + 290, y + 15, `卖 ${sellMonsterPrice(m)}`, {
        fontFamily: 'monospace', fontSize: '10px', color: '#ffe066',
      }).setOrigin(0, 0.5);
      this.listLayer.add([card, img, t, p]);
      card.on('pointerdown', () => {
        const r = sellMonster(player, m.uid);
        if (r.ok) this.opts.onChange(r.msg); else this.flashHint(r.msg);
        this.refresh();
      });
    });
  }

  private flashHint(msg: string) {
    this.hintText.setText(msg).setColor('#ff8866');
    this.opts.scene.time.delayedCall(1400, () => {
      if (this.hintText.active) this.hintText.setColor('#99aabb');
    });
  }

  close() {
    this.root.destroy();
    this.opts.onClose();
  }

  destroy() {
    this.root.destroy();
  }

  /** 外部改了 player 后可以强制刷新 */
  forceRefresh() {
    this.refresh();
  }
}
