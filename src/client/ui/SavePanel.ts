import Phaser from 'phaser';
import type { PlayerState } from '../../shared/types';
import { speciesName } from '../../shared/data';
import { SAVE_VERSION, saveTimestamp } from '../../shared/save';

export interface SavePanelOptions {
  scene: Phaser.Scene;
  width: number;
  height: number;
  player: PlayerState;
  /** 立即存档，返回是否成功 */
  onSave: () => boolean;
  /** 清空存档并从头开始 */
  onNewGame: () => void;
  onClose: () => void;
  toast: (msg: string) => void;
}

/**
 * 存档面板：显示当前进度概况、手动存一次、重开新档。
 * 只做界面；读写规则全在 src/shared/save.ts。
 */
export class SavePanel {
  private root: Phaser.GameObjects.Container;
  private infoText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private confirmNewGame = false;

  constructor(private opts: SavePanelOptions) {
    const { scene, width, height } = opts;
    this.root = scene.add.container(0, 0).setDepth(210);
    this.root.add(scene.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.82));
    this.root.add(scene.add.rectangle(width / 2, height / 2, 700, 400, 0x182028, 0.98)
      .setStrokeStyle(2, 0x66aaff));
    this.root.add(scene.add.text(width / 2 - 330, height / 2 - 182, '存档', {
      fontFamily: 'monospace', fontSize: '17px', color: '#88ccff',
    }));
    this.root.add(this.button(width / 2 + 305, height / 2 - 180, 72, 26, 0x883333, 0xcc6666, '关闭 X',
      () => this.close()));

    this.infoText = scene.add.text(width / 2 - 330, height / 2 - 140, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#cccccc', lineSpacing: 7,
    });
    this.root.add(this.infoText);

    const y = height / 2 - 10;
    this.root.add(this.button(width / 2 - 240, y, 260, 46, 0x1e3f2a, 0x55cc77, '立即存档',
      () => this.doSave()));
    this.root.add(this.button(width / 2 + 40, y, 260, 46, 0x3a2020, 0xcc6655, '重新开始（清档）',
      () => this.doNewGame()));

    this.root.add(scene.add.text(width / 2 - 330, y + 42, '战斗结束、换怪、用药、每 15 秒都会自动存档，这里只是手动补存一次。', {
      fontFamily: 'monospace', fontSize: '10px', color: '#8899aa',
    }));
    this.root.add(scene.add.text(width / 2 - 330, y + 60, '重新开始会清空当前进度，需要点两次确认。', {
      fontFamily: 'monospace', fontSize: '10px', color: '#8899aa',
    }));

    this.statusText = scene.add.text(width / 2 - 330, height / 2 + 130, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#ffdd55', wordWrap: { width: 660 },
    });
    this.root.add(this.statusText);

    this.root.add(scene.add.text(width / 2 - 330, height / 2 + 165, '存档存在浏览器本地（localStorage），按域名+端口隔离，清浏览器数据会一起清掉。', {
      fontFamily: 'monospace', fontSize: '10px', color: '#778899',
    }));

    this.refreshInfo();
  }

  private button(
    x: number, y: number, w: number, h: number, fill: number, stroke: number, label: string, cb: () => void,
  ): Phaser.GameObjects.Container {
    const { scene } = this.opts;
    const c = scene.add.container(x, y);
    const bg = scene.add.rectangle(0, 0, w, h, fill, 1).setStrokeStyle(1, stroke)
      .setInteractive({ useHandCursor: true });
    const t = scene.add.text(0, 0, label, {
      fontFamily: 'monospace', fontSize: '13px', color: '#ffffff',
    }).setOrigin(0.5);
    bg.on('pointerover', () => bg.setFillStyle(fill, 0.75));
    bg.on('pointerout', () => bg.setFillStyle(fill, 1));
    bg.on('pointerdown', cb);
    c.add([bg, t]);
    (c as Phaser.GameObjects.Container & { label?: Phaser.GameObjects.Text }).label = t;
    return c;
  }

  private refreshInfo() {
    const p = this.opts.player;
    const active = p.party[p.activeIndex] ?? p.party[0]!;
    const dex = Object.values(p.pokedex).filter((e) => e.caught).length;
    const ts = saveTimestamp();
    this.infoText.setText([
      `队伍  ${p.party.map((m) => `${speciesName(m.speciesId)}Lv${m.level}`).join('  ')}`,
      `箱子  ${p.box.length} 只     图鉴  ${dex} 种     胜场  ${p.wins}     徽章  ${p.badges}`,
      `当前出场  ${speciesName(active.speciesId)} Lv${active.level}  HP ${active.hp}/${active.maxHp}`,
      `上次存档  ${ts ? new Date(ts).toLocaleString('zh-CN') : '（还没有存档）'}     存档版本  v${SAVE_VERSION}`,
    ].join('\n'));
  }

  private doSave() {
    const ok = this.opts.onSave();
    this.setStatus(ok ? '已存档' : '存档失败：浏览器本地存储不可用', ok ? '#88ffbb' : '#ff8888');
    this.opts.toast(ok ? '已存档' : '存档失败');
    this.refreshInfo();
  }

  private doNewGame() {
    if (!this.confirmNewGame) {
      this.confirmNewGame = true;
      this.setStatus('再点一次「重新开始」确认清空当前进度，此操作不可恢复。', '#ffaa55');
      return;
    }
    this.setStatus('已清空存档，正在重新开始…', '#88ffbb');
    this.opts.scene.time.delayedCall(400, () => this.opts.onNewGame());
  }

  private setStatus(msg: string, color: string) {
    this.statusText.setText(msg).setColor(color);
  }

  close() {
    this.root.destroy();
    this.opts.onClose();
  }

  destroy() {
    this.root.destroy();
  }
}
