import Phaser from 'phaser';
import type { Monster, PlayerState } from '../../shared/types';
import { speciesName, MOVES } from '../../shared/data';
import { moveToBox, moveToParty, isUsable } from '../../shared/shop';

export interface BoxPanelOptions {
  scene: Phaser.Scene;
  width: number;
  height: number;
  player: PlayerState;
  /** 数据变了就通知外面存档 + 刷新队伍栏 */
  onChange: (msg: string) => void;
  onClose: () => void;
}

const PANEL_W = 820;
const PANEL_H = 460;
const ROW_H = 46;

/**
 * 箱子管理面板。
 *
 * 玩家抓到第 7 只时精灵会进 `player.box`，以前没有任何入口能看到它。
 * 左右两栏：左边队伍（最多 6），右边箱子，点一下就在两边搬。
 *
 * 搬动规则全在 `shared/shop.ts` 的 `moveToBox` / `moveToParty`，
 * 这里只管把结果画出来 —— 「队伍不能空」这类判断不许写进 UI。
 */
export class BoxPanel {
  private root: Phaser.GameObjects.Container;
  private listLayer: Phaser.GameObjects.Container;
  private hintText: Phaser.GameObjects.Text;
  private countText: Phaser.GameObjects.Text;

  constructor(private opts: BoxPanelOptions) {
    const { scene, width, height } = opts;
    this.root = scene.add.container(0, 0).setDepth(215);
    this.root.add(scene.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.84));

    const cx = width / 2;
    const cy = height / 2;
    this.root.add(scene.add.rectangle(cx, cy, PANEL_W, PANEL_H, 0x1a2028, 0.99)
      .setStrokeStyle(2, 0x88aaff));

    this.root.add(scene.add.text(cx - PANEL_W / 2 + 20, cy - PANEL_H / 2 + 14, '箱子', {
      fontFamily: 'monospace', fontSize: '17px', color: '#aaccff',
    }));
    this.countText = scene.add.text(cx - PANEL_W / 2 + 90, cy - PANEL_H / 2 + 19, '', {
      fontFamily: 'monospace', fontSize: '11px', color: '#8899aa',
    });
    this.root.add(this.countText);

    const closeBg = scene.add.rectangle(cx + PANEL_W / 2 - 50, cy - PANEL_H / 2 + 24, 62, 24, 0x883333, 1)
      .setStrokeStyle(1, 0xcc6666).setInteractive({ useHandCursor: true });
    closeBg.on('pointerdown', () => this.close());
    this.root.add([closeBg, scene.add.text(cx + PANEL_W / 2 - 50, cy - PANEL_H / 2 + 24, '关闭 X', {
      fontFamily: 'monospace', fontSize: '11px', color: '#ffdddd',
    }).setOrigin(0.5)]);

    this.listLayer = scene.add.container(0, 0);
    this.root.add(this.listLayer);

    this.hintText = scene.add.text(cx - PANEL_W / 2 + 20, cy + PANEL_H / 2 - 30,
      '点队伍里的精灵 → 放进箱子；点箱子里的精灵 → 取进队伍。队伍最多 6 只，且不能空。', {
        fontFamily: 'monospace', fontSize: '11px', color: '#99aabb',
      });
    this.root.add(this.hintText);

    this.refresh();
  }

  private refresh() {
    const { scene, player, width, height } = this.opts;
    const cx = width / 2;
    const cy = height / 2;
    const top = cy - PANEL_H / 2 + 56;

    this.countText.setText(`队伍 ${player.party.length}/6   箱子 ${player.box.length}`);
    this.listLayer.removeAll(true);

    // ===== 左：队伍 =====
    const lx = cx - PANEL_W / 2 + 16;
    const colW = 380;
    this.listLayer.add(scene.add.text(lx, top - 18, '队伍', {
      fontFamily: 'monospace', fontSize: '11px', color: '#88ffaa',
    }));

    player.party.forEach((m, i) => {
      const y = top + i * ROW_H;
      const active = i === player.activeIndex;
      const card = scene.add.rectangle(lx, y, colW - 8, ROW_H - 6, active ? 0x244a34 : 0x243040, 1)
        .setOrigin(0, 0).setStrokeStyle(1, active ? 0x66dd88 : 0x4a5a70)
        .setInteractive({ useHandCursor: true });
      this.listLayer.add(card);
      this.drawMonsterRow(m, lx, y, colW - 8, i, active);

      card.on('pointerdown', () => {
        const r = moveToBox(player, m.uid);
        if (r.ok) this.opts.onChange(r.msg); else this.flashHint(r.msg);
        this.refresh();
      });
    });

    // 空位提示
    for (let i = player.party.length; i < 6; i++) {
      const y = top + i * ROW_H;
      this.listLayer.add(scene.add.rectangle(lx, y, colW - 8, ROW_H - 6, 0x1c222a, 1)
        .setOrigin(0, 0).setStrokeStyle(1, 0x2f3742));
      this.listLayer.add(scene.add.text(lx + (colW - 8) / 2, y + ROW_H / 2 - 3, `空位 ${i + 1}`, {
        fontFamily: 'monospace', fontSize: '10px', color: '#4a5560',
      }).setOrigin(0.5));
    }

    // ===== 右：箱子 =====
    const rx = cx - PANEL_W / 2 + 16 + colW + 20;
    const rColW = PANEL_W - colW - 56;
    this.listLayer.add(scene.add.text(rx, top - 18, `箱子（${player.box.length}）`, {
      fontFamily: 'monospace', fontSize: '11px', color: '#aaccff',
    }));

    if (player.box.length === 0) {
      this.listLayer.add(scene.add.text(rx, top + 10, '箱子是空的。队伍满 6 只后抓到的精灵会进这里。', {
        fontFamily: 'monospace', fontSize: '11px', color: '#667788',
      }));
      return;
    }

    // 一屏能显示的格子数，超出提示还有多少没显示
    const maxRows = 7;
    player.box.slice(0, maxRows).forEach((m, i) => {
      const y = top + i * ROW_H;
      const card = scene.add.rectangle(rx, y, rColW, ROW_H - 6, 0x243040, 1)
        .setOrigin(0, 0).setStrokeStyle(1, 0x4a5a70).setInteractive({ useHandCursor: true });
      this.listLayer.add(card);
      this.drawMonsterRow(m, rx, y, rColW, -1, false);

      card.on('pointerdown', () => {
        const r = moveToParty(player, m.uid);
        if (r.ok) this.opts.onChange(r.msg); else this.flashHint(r.msg);
        this.refresh();
      });
    });

    if (player.box.length > maxRows) {
      this.listLayer.add(scene.add.text(rx, top + maxRows * ROW_H + 2,
        `还有 ${player.box.length - maxRows} 只在下面…`, {
          fontFamily: 'monospace', fontSize: '10px', color: '#77808a',
        }));
    }
  }

  /** 一行精灵：头像 + 名字等级 + HP 条 + 性格/特性摘要 */
  private drawMonsterRow(m: Monster, x: number, y: number, w: number, index: number, active: boolean) {
    const { scene } = this.opts;
    const img = scene.add.image(x + 22, y + (ROW_H - 6) / 2, `sp-${m.speciesId}`).setDisplaySize(30, 30);
    this.listLayer.add(img);

    const label = `${index >= 0 ? `${index + 1}. ` : ''}${speciesName(m.speciesId)}  Lv${m.level}`;
    this.listLayer.add(scene.add.text(x + 44, y + 6, label, {
      fontFamily: 'monospace', fontSize: '12px',
      color: active ? '#aaffcc' : m.hp > 0 ? '#ffffff' : '#776677',
    }));

    // HP 条
    const barW = 108;
    const barX = x + 44;
    const barY = y + 28;
    this.listLayer.add(scene.add.rectangle(barX, barY, barW, 5, 0x101820, 1).setOrigin(0, 0.5));
    const ratio = m.maxHp > 0 ? m.hp / m.maxHp : 0;
    this.listLayer.add(scene.add.rectangle(barX, barY, Math.max(0, barW * ratio), 5,
      ratio < 0.3 ? 0xdd4444 : ratio < 0.6 ? 0xddaa33 : 0x44dd44).setOrigin(0, 0.5));
    this.listLayer.add(scene.add.text(barX + barW + 6, barY - 5, `${m.hp}/${m.maxHp}`, {
      fontFamily: 'monospace', fontSize: '9px', color: '#aabbcc',
    }));

    // 右侧摘要：属性 + 技能数 + 是否还能打
    const summaryX = x + w - 10;
    const sp = MOVES[m.moves[0]?.moveId ?? 'tackle'];
    const usable = isUsable(m);
    this.listLayer.add(scene.add.text(summaryX, y + 7, usable ? '可用' : '无法战斗', {
      fontFamily: 'monospace', fontSize: '10px', color: usable ? '#88ffaa' : '#ff8888',
    }).setOrigin(1, 0));
    this.listLayer.add(scene.add.text(summaryX, y + 23, sp ? `${m.moves.length} 技能` : '', {
      fontFamily: 'monospace', fontSize: '9px', color: '#77889a',
    }).setOrigin(1, 0));
  }

  private flashHint(msg: string) {
    this.hintText.setText(msg).setColor('#ff8866');
    this.opts.scene.time.delayedCall(1500, () => {
      if (this.hintText.active) {
        this.hintText
          .setText('点队伍里的精灵 → 放进箱子；点箱子里的精灵 → 取进队伍。队伍最多 6 只，且不能空。')
          .setColor('#99aabb');
      }
    });
  }

  close() {
    this.root.destroy();
    this.opts.onClose();
  }

  destroy() {
    this.root.destroy();
  }

  forceRefresh() {
    this.refresh();
  }
}
