import Phaser from 'phaser';
import { SPECIES, MOVES, ITEMS, ITEM_IDS, itemName, speciesName, SPECIES_IDS } from '../../shared/data';
import { createMonster, healParty, expToNext } from '../../shared/damage';
import { RNG } from '../../shared/rng';
import { createBattle, step, applyInput, TICK_MS } from '../../shared/battle';
import { saveGame, clearSave } from '../../shared/save';
import { getZone, LINK_COLOR, type Zone } from '../../shared/zones';
import { rollZoneWilds, linkAt, partyAvgLevel, anchorForSlot } from '../../shared/zonegen';
import { SavePanel } from '../ui/SavePanel';
import { ShopPanel } from '../ui/ShopPanel';
import { BoxPanel } from '../ui/BoxPanel';
import { SpriteRig } from '../fx/SpriteRig';
import { AttackFx } from '../fx/AttackFx';
import { StatusFx } from '../fx/StatusFx';
import type { BattleState, Monster, PlayerState } from '../../shared/types';

/**
 * 场上的野生精灵。
 *
 * 注意 `sprite` 是 SpriteRig 而不是 Container：
 * Mesh2D 放进 Container 会静默不渲染，所以精灵、名牌、点击热区、阴影
 * 全部是平级的独立对象，每次移动时由本实体统一同步，别再想「塞进一个容器里」。
 */
interface WildEntity {
  monster: Monster;
  /** 形变精灵本体（Mesh2D） */
  rig: SpriteRig;
  /** 头顶名牌，战斗中隐藏 */
  label: Phaser.GameObjects.Text;
  /** 点击热区，独立维护，不随形变抖动 */
  hitbox: Phaser.GameObjects.Rectangle;
  /** 异常状态特效 */
  statusFx: StatusFx;
  homeX: number;
  homeY: number;
  phase: number;
  state: 'idle' | 'walk';
  nextMoveAt: number;
  walkUntil: number;
  tx: number;
  ty: number;
  /** 走动方向，用于翻转朝向 */
  facing: number;
}

const MAP_W = 960;
const MAP_H = 540;

/** 场上的野生怪数量上限：区域要刷新时按这个上限补齐 */

/** 场上精灵的显示尺寸 */
const WILD_SIZE = 44;
const PLAYER_SIZE = 40;

export class WorldScene extends Phaser.Scene {
  private player!: PlayerState;
  private wilds: WildEntity[] = [];
  private playerRig!: SpriteRig;
  private playerStatusFx!: StatusFx;
  private attackFx!: AttackFx;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<string, Phaser.Input.Keyboard.Key>;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  private battle: BattleState | null = null;
  private battleWild: WildEntity | null = null;
  private battling = false;

  private hudText!: Phaser.GameObjects.Text;
  /** 金币单独一行放在按钮下方，避免把 HUD 主行撑到按钮上 */
  private moneyText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private logText!: Phaser.GameObjects.Text;
  private toastText!: Phaser.GameObjects.Text;

  private playerBar!: Phaser.GameObjects.Container;
  private playerHpFill!: Phaser.GameObjects.Rectangle;
  private playerHpText!: Phaser.GameObjects.Text;
  private wildBar!: Phaser.GameObjects.Container;
  private wildHpFill!: Phaser.GameObjects.Rectangle;
  private wildHpText!: Phaser.GameObjects.Text;

  private actionBar!: Phaser.GameObjects.Container;
  private skillBtns: Phaser.GameObjects.Rectangle[] = [];
  private skillNames: Phaser.GameObjects.Text[] = [];
  private skillInfos: Phaser.GameObjects.Text[] = [];
  private skillCds: Phaser.GameObjects.Rectangle[] = [];
  private spFill!: Phaser.GameObjects.Rectangle;
  private ballText!: Phaser.GameObjects.Text;

  private partyBar!: Phaser.GameObjects.Container;
  private partySlots: Phaser.GameObjects.Container[] = [];

  private tickAccumulator = 0;
  private rngSeed = 0;
  private pendingWilds: Monster[] = [];
  private respawnQueue: { at: number; index: number }[] = [];
  private staticWilds = false;
  private battleEndHandled = false;
  private ballInFlight = false;
  private bagPanel: Phaser.GameObjects.Container | null = null;
  private dexPanel: Phaser.GameObjects.Container | null = null;
  private savePanel: SavePanel | null = null;
  private shopPanel: ShopPanel | null = null;
  private boxPanel: BoxPanel | null = null;
  private autoSaveTimer?: Phaser.Time.TimerEvent;
  private suppressSave = false;

  constructor() { super('World'); }

  init(data: { player: PlayerState; wilds: Monster[]; rngSeed: number }) {
    this.player = data.player;
    this.pendingWilds = data.wilds ?? [];
    this.rngSeed = data.rngSeed;
    this.wilds = [];
    this.battle = null;
    this.battleWild = null;
    this.battling = false;
    this.tickAccumulator = 0;
    this.respawnQueue = [];
    this.partySlots = [];
  }

  create() {
    this.drawMap();
    this.createPlayer();
    this.spawnWilds(this.pendingWilds);

    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = this.input.keyboard!.addKeys('W,A,S,D') as Record<string, Phaser.Input.Keyboard.Key>;
    this.keys = this.input.keyboard!.addKeys('ONE,TWO,THREE,FOUR,FIVE,SIX,SEVEN,EIGHT,B,G,R,SPACE,P,I,D,K,M,X,ESC') as Record<string, Phaser.Input.Keyboard.Key>;

    this.createFloatingBars();
    this.createActionBar();
    this.createPartyBar();
    this.createHUD();

    this.updateHUD();
    this.refreshPartyBar();

    const params = new URLSearchParams(window.location.search);
    this.staticWilds = params.get('static') === '1';
    // ?demo=1 调试用：进图直接开打，方便截图验收战斗特效
    if (params.get('demo') === '1' && this.wilds.length > 0) {
      this.startBattle(this.wilds[0]!);
    }
    this.autoSaveTimer = this.time.addEvent({
      delay: 15000, loop: true, callback: () => { if (!this.battling) this.autoSave(); },
    });
  }

  // ============ 地图 ============
  /** 当前区域。切换地图时整个重画，不做增量更新（区域只有 4 张，重画更省心） */
  private zone: Zone = getZone(undefined);
  private mapGfx!: Phaser.GameObjects.Graphics;
  private linkTexts: Phaser.GameObjects.Text[] = [];
  private zoneNameText!: Phaser.GameObjects.Text;

  private drawMap() {
    this.zone = getZone(this.player.zone);
    this.mapGfx?.destroy();
    for (const t of this.linkTexts) t.destroy();
    this.linkTexts = [];

    const z = this.zone;
    const g = this.add.graphics().setDepth(0);
    this.mapGfx = g;

    // 地表 → 装饰 → 小径 → 草丛 → 出口 → 边框
    g.fillStyle(z.ground, 1); g.fillRect(0, 0, MAP_W, MAP_H);

    for (const d of z.decor) {
      g.fillStyle(d.color, d.alpha ?? 1); g.fillRect(d.x, d.y, d.w, d.h);
    }

    // 十字小径：横向贯通，纵向两段（避开底部 HUD 区）
    g.fillStyle(z.path, 1);
    g.fillRect(0, 250, MAP_W, 48);
    g.fillRect(458, 0, 44, MAP_H);

    for (const p of z.grassPatches) {
      g.fillStyle(z.grass, 1); g.fillRect(p.x, p.y, p.w, p.h);
      g.lineStyle(1, z.grassEdge, 0.5);
      for (let x = p.x + 6; x < p.x + p.w; x += 14) {
        for (let y = p.y + 6; y < p.y + p.h; y += 14) {
          g.lineBetween(x, y + 6, x + 3, y); g.lineBetween(x + 4, y + 6, x + 7, y + 1);
        }
      }
    }

    // 出口：画成带箭头的踏石，玩家踩上去就切图
    for (const l of z.links) {
      g.fillStyle(LINK_COLOR, 0.95); g.fillRect(l.x, l.y, l.w, l.h);
      g.lineStyle(2, 0xd8e8a0, 0.9); g.strokeRect(l.x, l.y, l.w, l.h);

      // 标签放在矩形外侧：竖着的出口在旁边，横着的在上下，
      // 放正中会因为文字比矩形宽而一半露在草地上，看起来像渲染错位
      const cy = l.y + l.h / 2;
      const vertical = l.h > l.w;
      const tall = l.h > 70;
      let textX = l.x + l.w / 2;
      let textY = cy;
      let originX = 0.5;
      if (vertical && l.x < 100) { textX = l.x + l.w + 6; originX = 0; }        // 靠左的竖出口 → 文字在右
      else if (vertical && l.x + l.w > 860) { textX = l.x - 6; originX = 1; }    // 靠右的竖出口 → 文字在左
      else if (!vertical && l.y < 100) { textY = l.y + l.h + 8; }               // 上方横出口 → 文字在下
      else if (!vertical) { textY = l.y - 8; }                                  // 下方横出口 → 文字在上

      const label = this.add.text(textX, textY, l.label, {
        fontFamily: 'monospace', fontSize: '10px', color: '#eaffb0',
        backgroundColor: '#00000088', padding: { x: 3, y: 2 },
      }).setOrigin(originX, tall ? 0.5 : 0.5).setDepth(6);
      this.linkTexts.push(label);
    }

    g.lineStyle(4, 0x203020, 1); g.strokeRect(2, 2, MAP_W - 4, MAP_H - 4);

    // 地图名放在右上角金币下面：左上角被 HUD 和战斗日志占着，右下角被按钮占着
    if (!this.zoneNameText) {
      this.zoneNameText = this.add.text(MAP_W - 12, 68, '', {
        fontFamily: 'monospace', fontSize: '11px', color: '#aaffaa',
        backgroundColor: '#00000077', padding: { x: 6, y: 3 },
      }).setOrigin(1, 0).setDepth(110);
    }
    this.zoneNameText.setText(`【${z.name}】Lv ${z.baseLevel}–${z.capLevel}`);
  }

  /**
   * 切图：重建地图、清空旧野怪、按新区域重新生成。
   *
   * 走这条路而不是 `scene.restart()`，因为 restart 会把 player 也重新 init 一遍，
   * 面板引用、自动存档定时器全要重建，得不偿失。
   */
  private travelTo(link: { to: string; spawnX: number; spawnY: number }) {
    if (this.battling) return;
    this.player.zone = link.to;

    // 旧野怪是四个平级对象，得逐个销毁（只 destroy rig 会留下可点的透明热区）
    for (const w of this.wilds) {
      w.rig.destroy(); w.label.destroy(); w.hitbox.destroy(); w.statusFx.destroy();
    }
    this.wilds = [];
    this.respawnQueue = [];

    this.drawMap();
    this.playerRig.setPosition(link.spawnX, link.spawnY);
    this.player.posX = link.spawnX;
    this.player.posY = link.spawnY;
    this.playerStatusFx.setStatus(this.player.party[this.player.activeIndex]!.status);

    const rng = new RNG((Date.now() ^ (this.rngSeed + 31)) >>> 0);
    this.spawnWilds(rollZoneWilds(this.zone, partyAvgLevel(this.player.party), rng));

    this.showToast(`进入 ${this.zone.name}`);
    this.autoSave();
  }


  private createPlayer() {
    const p = this.player.party[this.player.activeIndex]!;
    this.playerRig = new SpriteRig({
      scene: this,
      // 读档后回到存档时的坐标，而不是每次都从地图中央开始
      x: this.player.posX,
      y: this.player.posY,
      textureKey: `sp-${p.speciesId}`,
      size: PLAYER_SIZE,
      depth: 50,
      phase: 0,
    });
    this.playerRig.setFacing(1);
    // 状态特效贴着身体走，靠 getBody 每帧取位置，不需要手动同步
    this.playerStatusFx = new StatusFx(
      this,
      () => ({ x: this.playerRig.x, y: this.playerRig.y, size: this.playerRig.size }),
      118,
      0,
    );
    this.attackFx = new AttackFx(this, 112);
  }

  private updatePlayerSprite() {
    const p = this.player.party[this.player.activeIndex]!;
    this.playerRig.setTexture(`sp-${p.speciesId}`);
    // 换怪后状态特效要跟着新怪走（非战斗换怪不经过 refreshBattle）
    this.playerStatusFx.setStatus(p.status);
  }

  private spawnWilds(monsters: Monster[], slots?: number[]) {
    const targets = slots ?? monsters.map((_, i) => i);
    monsters.forEach((monster, n) => {
      const i = targets[n]!;
      const anchor = anchorForSlot(this.zone, i);
      const rng = new RNG(this.rngSeed + i * 7919 + this.respawnQueue.length * 131);
      const x = anchor.x + rng.int(-8, 8);
      const y = anchor.y + rng.int(-6, 6);

      // 精灵本体：Mesh2D，形变全靠 SpriteRig
      const rig = new SpriteRig({
        scene: this,
        x,
        y,
        textureKey: `sp-${monster.speciesId}`,
        size: WILD_SIZE,
        depth: 20,
        // 相位必传，项目禁止 Math.random，用它让每只怪不同步
        phase: (i * 1.7) % (Math.PI * 2),
      });

      // 头顶名牌：独立对象，跟随精灵但不受形变影响
      const label = this.add.text(x, y - WILD_SIZE * 0.78, `${speciesName(monster.speciesId)} Lv${monster.level}`, {
        fontFamily: 'monospace', fontSize: '11px', color: '#ffffff',
        backgroundColor: '#000000aa', padding: { x: 3, y: 2 },
      }).setOrigin(0.5).setDepth(22);

      // 点击热区：固定尺寸，不跟着形变抖
      const hitbox = this.add.rectangle(x, y, 54, 54, 0xffffff, 0)
        .setInteractive({ useHandCursor: true }).setDepth(21);
      hitbox.on('pointerdown', () => {
        const ent = this.wilds.find((w) => w.hitbox === hitbox);
        if (!this.battling && ent) this.startBattle(ent);
      });

      const rng2 = new RNG(this.rngSeed + i * 7919 + 17);
      const phase = rng2.float() * Math.PI * 2;

      const statusFx = new StatusFx(
        this,
        () => ({ x: rig.x, y: rig.y, size: rig.size }),
        118,
        phase,
      );

      this.wilds.push({
        monster, rig, label, hitbox, statusFx,
        homeX: x, homeY: y,
        phase,
        state: 'idle',
        nextMoveAt: rng2.int(2200, 6500),
        walkUntil: 0,
        tx: x, ty: y,
        facing: -1,
      });
      statusFx.setStatus(monster.status);
    });
  }

  // ============ 浮动血条 ============
  private createFloatingBars() {
    this.playerBar = this.add.container(0, 0).setDepth(60);
    this.playerBar.add(this.add.rectangle(0, 0, 116, 22, 0x101820, 0.92).setStrokeStyle(1, 0x5588cc));
    this.playerHpFill = this.add.rectangle(-53, 4, 106, 9, 0x44dd44).setOrigin(0, 0.5);
    this.playerHpText = this.add.text(0, -5, '', { fontFamily: 'monospace', fontSize: '10px', color: '#ffffff' }).setOrigin(0.5);
    this.playerBar.add([this.playerHpFill, this.playerHpText]);

    this.wildBar = this.add.container(0, 0).setDepth(60);
    this.wildBar.add(this.add.rectangle(0, 0, 116, 22, 0x101820, 0.92).setStrokeStyle(1, 0xcc7755));
    this.wildHpFill = this.add.rectangle(-53, 4, 106, 9, 0x44dd44).setOrigin(0, 0.5);
    this.wildHpText = this.add.text(0, -5, '', { fontFamily: 'monospace', fontSize: '10px', color: '#ffffff' }).setOrigin(0.5);
    this.wildBar.add([this.wildHpFill, this.wildHpText]);

    this.playerBar.setVisible(false); this.wildBar.setVisible(false);
  }

  // ============ 底部技能栏 ============
  private createActionBar() {
    const ui = this.add.container(0, 0).setDepth(100);
    const g = this.add.graphics();
    g.fillStyle(0x0c1018, 0.94); g.fillRect(0, 438, MAP_W, 102);
    g.lineStyle(2, 0x304060, 1); g.lineBetween(0, 438, MAP_W, 438);
    ui.add(g);

    ui.add(this.add.text(12, 450, 'SP', { fontFamily: 'monospace', fontSize: '10px', color: '#88aaff' }));
    this.spFill = this.add.rectangle(36, 454, 0, 8, 0x4488ff).setOrigin(0, 0.5);
    ui.add(this.spFill);

    for (let i = 0; i < 4; i++) {
      const x = 165 + i * 148;
      const btn = this.add.rectangle(x, 487, 138, 40, 0x243350, 1)
        .setStrokeStyle(1, 0x5070a0).setInteractive({ useHandCursor: true });
      const name = this.add.text(x, 477, '', { fontFamily: 'monospace', fontSize: '12px', color: '#ffffff' }).setOrigin(0.5);
      const info = this.add.text(x, 495, '', { fontFamily: 'monospace', fontSize: '9px', color: '#aaccff' }).setOrigin(0.5);
      const cd = this.add.rectangle(x, 487, 138, 40, 0x000000, 0.65).setVisible(false);
      ui.add([btn, name, info, cd]);
      btn.on('pointerdown', () => this.useSkill(i));
      this.skillBtns.push(btn); this.skillNames.push(name); this.skillInfos.push(info); this.skillCds.push(cd);
    }

    const actions = [
      { label: 'B 球', x: 790, cb: () => this.throwBall() },
      { label: 'G 防', x: 848, cb: () => { if (this.battle) applyInput(this.battle, { type: 'guard' }); } },
      { label: 'R 逃', x: 906, cb: () => { if (this.battle && applyInput(this.battle, { type: 'run' }).ok) this.endBattle(); } },
    ];
    for (const a of actions) {
      const bg = this.add.rectangle(a.x, 487, 52, 40, 0x402838, 1)
        .setStrokeStyle(1, 0x805068).setInteractive({ useHandCursor: true });
      const label = this.add.text(a.x, 487, a.label, { fontFamily: 'monospace', fontSize: '10px', color: '#ffdddd' }).setOrigin(0.5);
      ui.add([bg, label]); bg.on('pointerdown', a.cb);
    }
    this.ballText = this.add.text(12, 486, '', { fontFamily: 'monospace', fontSize: '10px', color: '#ddddaa' });
    ui.add(this.ballText);
    ui.setVisible(false);
    this.actionBar = ui;
  }

  // ============ 队伍栏（可点击换怪）============
  private createPartyBar() {
    this.partyBar = this.add.container(0, 0).setDepth(105);
  }

  private refreshPartyBar() {
    for (const s of this.partySlots) s.destroy();
    this.partySlots = [];
    this.player.party.forEach((m, i) => {
      const x = 36 + i * 62;
      const c = this.add.container(x, 76);
      const active = i === this.player.activeIndex;
      const bg = this.add.rectangle(0, 0, 58, 34, active ? 0x2a5a2a : 0x1a222c, 0.95)
        .setStrokeStyle(active ? 2 : 1, active ? 0x66dd66 : 0x445566)
        .setInteractive({ useHandCursor: true });
      const img = this.add.image(-19, 0, `sp-${m.speciesId}`).setDisplaySize(24, 24);
      const hp = this.add.rectangle(19, 8, 16, 4, 0x44dd44).setOrigin(0.5);
      hp.width = 16 * m.hp / m.maxHp;
      hp.fillColor = m.hp / m.maxHp < 0.3 ? 0xdd4444 : 0x44dd44;
      const txt = this.add.text(19, -5, `Lv${m.level}`, { fontFamily: 'monospace', fontSize: '8px', color: '#ffffff' }).setOrigin(0.5);
      c.add([bg, img, hp, txt]);
      bg.on('pointerdown', () => this.switchTo(i));
      this.partyBar.add(c);
      this.partySlots.push(c);
    });
  }

  private createHUD() {
    this.hudText = this.add.text(12, 10, '', {
      fontFamily: 'monospace', fontSize: '14px', color: '#ffffff',
      backgroundColor: '#00000099', padding: { x: 7, y: 4 },
    }).setDepth(110);
    this.hintText = this.add.text(MAP_W / 2, 424,
      'WASD 移动 · 空格 开战 · 1-4 技能 · 5-8 换怪 · B 球/G 防/R 逃 · I 背包 · D 图鉴 · M 商店 · X 箱子 · K 存档',
      { fontFamily: 'monospace', fontSize: '12px', color: '#cccccc', backgroundColor: '#00000077', padding: { x: 6, y: 3 } })
      .setOrigin(0.5).setDepth(110);
    this.logText = this.add.text(12, 38, '', {
      fontFamily: 'monospace', fontSize: '11px', color: '#aaffaa',
      backgroundColor: '#00000077', padding: { x: 5, y: 3 }, wordWrap: { width: 520 },
    }).setDepth(110);
    this.toastText = this.add.text(MAP_W / 2, 88, '', {
      fontFamily: 'monospace', fontSize: '15px', color: '#ffdd55', stroke: '#000000', strokeThickness: 3,
      backgroundColor: '#00000088', padding: { x: 8, y: 4 },
    }).setOrigin(0.5).setDepth(120).setVisible(false);

    // 可点击的背包/图鉴入口（不依赖键盘焦点）
    const btn = (x: number, label: string, cb: () => void) => {
      const bg = this.add.rectangle(x, 24, 68, 26, 0x1a3a4a, 0.9)
        .setStrokeStyle(1, 0x55aacc).setInteractive({ useHandCursor: true }).setDepth(112);
      const t = this.add.text(x, 24, label, {
        fontFamily: 'monospace', fontSize: '12px', color: '#aaddff',
      }).setOrigin(0.5).setDepth(113);
      bg.on('pointerdown', cb);
      return [bg, t];
    };
    // 五个按钮从右往左排，最右留 12px 边距（按 68 宽算中心点 = MAP_W-46）
    btn(MAP_W - 46, '存档 K', () => this.openSave());
    btn(MAP_W - 120, '箱子 X', () => this.openBox());
    btn(MAP_W - 194, '商店 M', () => this.openShop());
    btn(MAP_W - 268, '图鉴 D', () => this.openDex());
    btn(MAP_W - 342, '背包 I', () => this.openBag());

    // 金币单独一行贴在按钮下方：塞进 hudText 会让主行顶到按钮上
    this.moneyText = this.add.text(MAP_W - 12, 46, '', {
      fontFamily: 'monospace', fontSize: '13px', color: '#ffe066',
      backgroundColor: '#00000077', padding: { x: 6, y: 2 },
    }).setOrigin(1, 0).setDepth(110);
  }

  // ============ 背包面板 ============
  private openBag() {
    if (this.bagPanel) { this.closeBag(); return; }
    this.closeOthers('bag');
    const panel = this.add.container(0, 0).setDepth(200);
    const shade = this.add.rectangle(MAP_W / 2, MAP_H / 2, MAP_W, MAP_H, 0x000000, 0.78);
    panel.add(shade);
    const box = this.add.rectangle(MAP_W / 2, MAP_H / 2, 720, 460, 0x1a2430, 0.98).setStrokeStyle(2, 0x66aaff);
    panel.add(box);
    panel.add(this.add.text(MAP_W / 2 - 340, MAP_H / 2 - 210, '背包  ·  点击道具使用', {
      fontFamily: 'monospace', fontSize: '16px', color: '#88ccff',
    }));
    const closeBg = this.add.rectangle(MAP_W / 2 + 322, MAP_H / 2 - 205, 68, 26, 0x883333, 1)
      .setStrokeStyle(1, 0xcc6666).setInteractive({ useHandCursor: true });
    closeBg.on('pointerdown', () => this.closeBag());
    panel.add([closeBg, this.add.text(MAP_W / 2 + 322, MAP_H / 2 - 205, '关闭 X', {
      fontFamily: 'monospace', fontSize: '11px', color: '#ffdddd',
    }).setOrigin(0.5)]);
    const kinds: { kind: string; label: string; y: number }[] = [
      { kind: 'heal', label: '恢复道具', y: -165 },
      { kind: 'status', label: '状态道具', y: -40 },
      { kind: 'pp', label: '技能道具', y: 85 },
      { kind: 'ball', label: '精灵球', y: 175 },
    ];
    for (const section of kinds) {
      panel.add(this.add.text(MAP_W / 2 - 330, MAP_H / 2 + section.y, section.label, {
        fontFamily: 'monospace', fontSize: '12px', color: '#aaaaaa',
      }));
      const ids = ITEM_IDS.filter((id) => ITEMS[id]!.kind === section.kind);
      ids.forEach((id, i) => {
        const item = ITEMS[id]!;
        const count = this.player.items[id] ?? 0;
        const x = MAP_W / 2 - 320 + (i % 4) * 168;
        const y = MAP_H / 2 + section.y + 30 + Math.floor(i / 4) * 48;
        const card = this.add.rectangle(x, y, 158, 42, count > 0 ? 0x2a3a4a : 0x202830, 1)
          .setOrigin(0, 0).setStrokeStyle(1, count > 0 ? 0x5588aa : 0x334455)
          .setInteractive({ useHandCursor: count > 0 });
        const name = this.add.text(x + 8, y + 5, `${item.name} ×${count}`, {
          fontFamily: 'monospace', fontSize: '12px', color: count > 0 ? '#ffffff' : '#667788',
        });
        const desc = this.add.text(x + 8, y + 22, item.desc, {
          fontFamily: 'monospace', fontSize: '9px', color: '#88aacc',
        });
        panel.add([card, name, desc]);
        if (count > 0) card.on('pointerdown', () => this.useItem(id));
      });
    }
    this.bagPanel = panel;
  }

  private closeBag() {
    this.bagPanel?.destroy();
    this.bagPanel = null;
  }

  private useItem(itemId: string) {
    const item = ITEMS[itemId];
    if (!item || (this.player.items[itemId] ?? 0) <= 0) return;
    if (item.kind === 'ball') {
      this.showToast('战斗中才能扔球');
      return;
    }
    if (this.battle) {
      const res = applyInput(this.battle, { type: 'item', itemId });
      if (!res.ok) { this.showToast(res.msg); return; }
      this.player.items[itemId]!--;
      this.pushBattleLog(`使用了${item.name}`);
      this.refreshBattle();
    } else {
      const m = this.player.party[this.player.activeIndex]!;
      if (item.kind === 'heal') {
        if (m.hp >= m.maxHp) { this.showToast('HP 已满'); return; }
        const before = m.hp;
        m.hp = Math.min(m.maxHp, m.hp + (item.amount ?? 30));
        this.showToast(`${m.speciesId} 回复 ${m.hp - before} HP`);
      } else if (item.kind === 'status') {
        if (m.status === 'none' || !(item.cures ?? []).includes(m.status)) { this.showToast('状态无效'); return; }
        m.status = 'none'; m.statusTurns = 0;
        this.showToast('状态已解除');
      } else if (item.kind === 'pp') {
        let restored = 0;
        for (const s of m.moves) {
          const max = MOVES[s.moveId]?.pp ?? 20;
          const add = Math.min(item.ppAmount ?? 10, max - s.pp);
          s.pp += add; restored += add;
        }
        if (restored === 0) { this.showToast('PP 已满'); return; }
        this.showToast(`回复 ${restored} PP`);
      }
      this.player.items[itemId]!--;
      this.refreshPartyBar();
      this.updateHUD();
    }
    this.autoSave();
    this.closeBag();
  }

  // ============ 图鉴面板 ============
  private openDex() {
    if (this.dexPanel) { this.closeDex(); return; }
    this.closeOthers('dex');
    const panel = this.add.container(0, 0).setDepth(200);
    panel.add(this.add.rectangle(MAP_W / 2, MAP_H / 2, MAP_W, MAP_H, 0x000000, 0.82));
    panel.add(this.add.rectangle(MAP_W / 2, MAP_H / 2, 860, 480, 0x182028, 0.98).setStrokeStyle(2, 0x66ddaa));
    const caught = SPECIES_IDS.filter((id) => this.player.pokedex[id]?.caught).length;
    panel.add(this.add.text(MAP_W / 2 - 410, MAP_H / 2 - 224,
      `图鉴  ${caught}/${SPECIES_IDS.length} 已捕获`, {
        fontFamily: 'monospace', fontSize: '15px', color: '#88ffcc',
      }));
    const dexClose = this.add.rectangle(MAP_W / 2 + 390, MAP_H / 2 - 220, 68, 26, 0x883333, 1)
      .setStrokeStyle(1, 0xcc6666).setInteractive({ useHandCursor: true });
    dexClose.on('pointerdown', () => this.closeDex());
    panel.add([dexClose, this.add.text(MAP_W / 2 + 390, MAP_H / 2 - 220, '关闭 X', {
      fontFamily: 'monospace', fontSize: '11px', color: '#ffdddd',
    }).setOrigin(0.5)]);
    SPECIES_IDS.forEach((id, i) => {
      const sp = SPECIES[id]!;
      const entry = this.player.pokedex[id];
      const col = i % 10, row = Math.floor(i / 10);
      const x = MAP_W / 2 - 405 + col * 82;
      const y = MAP_H / 2 - 185 + row * 105;
      const known = !!entry?.seen;
      const owned = !!entry?.caught;
      const card = this.add.rectangle(x, y, 76, 96, owned ? 0x244434 : known ? 0x333344 : 0x202028, 1)
        .setOrigin(0, 0).setStrokeStyle(1, owned ? 0x66dd66 : 0x445566);
      panel.add(card);
      if (known) {
        const img = this.add.image(x + 38, y + 32, `sp-${id}`).setDisplaySize(44, 44);
        if (!owned) img.setTint(0x222222);
        panel.add(img);
        panel.add(this.add.text(x + 38, y + 60, owned ? sp.name : '???', {
          fontFamily: 'monospace', fontSize: '9px', color: owned ? '#ffffff' : '#888888',
        }).setOrigin(0.5));
        panel.add(this.add.text(x + 38, y + 76, owned ? `×${entry!.count}` : '未捕获', {
          fontFamily: 'monospace', fontSize: '8px', color: owned ? '#88ff88' : '#888888',
        }).setOrigin(0.5));
        const el = sp.element2 ? `${sp.element1}/${sp.element2}` : sp.element1;
        panel.add(this.add.text(x + 38, y + 89, el, {
          fontFamily: 'monospace', fontSize: '7px', color: '#88aacc',
        }).setOrigin(0.5));
      } else {
        panel.add(this.add.text(x + 38, y + 48, '???', {
          fontFamily: 'monospace', fontSize: '14px', color: '#556677',
        }).setOrigin(0.5));
      }
    });
    this.dexPanel = panel;
  }

  private closeDex() {
    this.dexPanel?.destroy();
    this.dexPanel = null;
  }

  // ============ 存档面板 ============
  private openSave() {
    if (this.savePanel) { this.closeSave(); return; }
    this.closeOthers('save');
    this.savePanel = new SavePanel({
      scene: this,
      width: MAP_W,
      height: MAP_H,
      player: this.player,
      toast: (msg) => this.showToast(msg),
      onSave: () => saveGame(this.player),
      onNewGame: () => this.startNewGame(),
      onClose: () => { this.savePanel = null; },
    });
  }

  private closeSave() {
    this.savePanel?.close();
    this.savePanel = null;
  }

  /** 清档后从头开始：直接重启整个游戏，让 BootScene 走「无存档」分支 */
  private startNewGame() {
    // 先掐掉定时自动存档，避免重新加载前把旧进度又写回 localStorage
    this.autoSaveTimer?.remove();
    this.autoSaveTimer = undefined;
    this.suppressSave = true;
    clearSave();
    const url = new URL(window.location.href);
    url.searchParams.set('reset', '1');
    window.location.replace(url.toString());
  }

  // ============ 商店面板 ============
  private openShop() {
    if (this.shopPanel) { this.closeShop(); return; }
    // 战斗中买球、卖怪都会破坏 battle.player.monster 的引用关系（卖掉的正是场上那只时
    // 战斗还在跑但队伍里已经没有它了），干脆和正作一样禁掉
    if (this.battling) { this.showToast('战斗中无法使用商店'); return; }
    this.closeOthers('shop');
    this.shopPanel = new ShopPanel({
      scene: this,
      width: MAP_W,
      height: MAP_H,
      player: this.player,
      // 交易成功后统一在这里收口：提示 + 刷 UI + 存档
      onChange: (msg) => {
        this.showToast(msg);
        this.refreshPartyBar();
        this.updatePlayerSprite();
        this.autoSave();
      },
      onClose: () => { this.shopPanel = null; },
    });
  }

  private closeShop() {
    this.shopPanel?.close();
    this.shopPanel = null;
  }

  // ============ 箱子面板 ============
  private openBox() {
    if (this.boxPanel) { this.closeBox(); return; }
    if (this.battling) { this.showToast('战斗中无法整理箱子'); return; }
    this.closeOthers('box');
    this.boxPanel = new BoxPanel({
      scene: this,
      width: MAP_W,
      height: MAP_H,
      player: this.player,
      onChange: (msg) => {
        this.showToast(msg);
        this.refreshPartyBar();
        // 搬动可能换掉场上的那只，精灵贴图和状态特效都得跟着换
        this.updatePlayerSprite();
        this.autoSave();
      },
      onClose: () => { this.boxPanel = null; },
    });
  }

  private closeBox() {
    this.boxPanel?.close();
    this.boxPanel = null;
  }

  /**
   * 面板互斥：开一个就关掉其余所有。
   *
   * 以前每个 openXxx 里手写 `if (this.bagPanel) this.closeBag();`，
   * 面板从 3 个涨到 5 个之后要写 4×5 组判断，漏一组就是两个面板叠着。
   */
  private closeOthers(keep: 'bag' | 'dex' | 'save' | 'shop' | 'box') {
    if (keep !== 'bag') this.closeBag();
    if (keep !== 'dex') this.closeDex();
    if (keep !== 'save') this.closeSave();
    if (keep !== 'shop') this.closeShop();
    if (keep !== 'box') this.closeBox();
  }

  // ============ 主循环 ============
  update(time: number, delta: number) {
    this.handleRespawns(time);
    if (this.battling && !this.anyPanelOpen) {
      this.tickAccumulator += Math.min(delta, 100);
      while (this.tickAccumulator >= TICK_MS && this.battle) {
        step(this.battle, TICK_MS);
        this.tickAccumulator -= TICK_MS;
      }
      this.refreshBattle();
      this.checkBattleEnd();
    }
    this.movePlayer(delta);
    // 玩家精灵自己推进形变；野怪的 update 在 moveWilds 里跟着位置同步一起做
    this.playerRig.update(delta);
    this.moveWilds(time, delta);
    this.handleKeys();
    this.updateFloatingBars();
  }

  private handleRespawns(time: number) {
    for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
      if (time >= this.respawnQueue[i]!.at) {
        const slot = this.respawnQueue[i]!.index;
        this.respawnQueue.splice(i, 1);
        const rng = new RNG(this.rngSeed + time);
        // 补怪也要按当前区域抽样，否则切图后刷新出来的是别的地图怪种
        const fresh = rollZoneWilds(this.zone, partyAvgLevel(this.player.party), rng, 1);
        this.spawnWilds(fresh, [slot]);
      }
    }
  }

  private movePlayer(delta: number) {
    const speed = this.battling ? 0.11 : 0.18;
    let dx = 0, dy = 0;
    if (this.cursors.left.isDown || this.wasd.A?.isDown) dx = -1;
    if (this.cursors.right.isDown || this.wasd.D?.isDown) dx = 1;
    if (this.cursors.up.isDown || this.wasd.W?.isDown) dy = -1;
    if (this.cursors.down.isDown || this.wasd.S?.isDown) dy = 1;
    if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }

    this.playerRig.setPosition(
      Phaser.Math.Clamp(this.playerRig.x + dx * speed * delta, 24, MAP_W - 24),
      Phaser.Math.Clamp(this.playerRig.y + dy * speed * delta, 24, 428),
    );
    // 只改朝向，不做上下平移——形变交给 SpriteRig
    if (dx !== 0) this.playerRig.setFacing(dx);

    // 坐标随手记进 player，存档才能记住玩家站在哪
    this.player.posX = this.playerRig.x;
    this.player.posY = this.playerRig.y;

    // 踩到出口就切图。放在移动之后判定，玩家停在门口时不会反复触发
    if (!this.battling && !this.anyPanelOpen) {
      const link = linkAt(this.zone.id, this.playerRig.x, this.playerRig.y);
      if (link) this.travelTo(link);
    }
  }

  private moveWilds(time: number, delta: number) {
    for (const w of this.wilds) {
      // 战斗目标原地站定，别在打架时还能散步
      const frozen = this.battling && this.battleWild === w;

      if (!this.staticWilds && !frozen) {
        if (w.state === 'idle' && time >= w.nextMoveAt) {
          // 隔一段时间才挪一小段：在当前位置附近挑一个小目标点
          const rng = new RNG(this.rngSeed + time + w.monster.uid.length * 101);
          const ang = rng.float() * Math.PI * 2;
          const dist = rng.int(18, 46);
          w.tx = Phaser.Math.Clamp(w.homeX + Math.cos(ang) * dist, 40, MAP_W - 40);
          w.ty = Phaser.Math.Clamp(w.homeY + Math.sin(ang) * dist * 0.7, 60, 400);
          w.walkUntil = time + 900;
          w.state = 'walk';
        }

        if (w.state === 'walk') {
          const dx = w.tx - w.homeX;
          const dy = w.ty - w.homeY;
          const d = Math.hypot(dx, dy);
          const stepLen = 34 * delta / 1000; // 走动速度慢，像散步
          if (d <= stepLen || time > w.walkUntil) {
            w.homeX = w.tx; w.homeY = w.ty;
            w.state = 'idle';
            const rng = new RNG(this.rngSeed + time + 7 + w.monster.uid.length);
            w.nextMoveAt = time + rng.int(2600, 7000); // 原地待机 2.6–7 秒
          } else {
            w.homeX += (dx / d) * stepLen;
            w.homeY += (dy / d) * stepLen;
            if (dx !== 0) w.facing = dx > 0 ? 1 : -1;
          }
        }
      }

      const walking = !this.staticWilds && w.state === 'walk' && !frozen;
      // 战斗中不碰 pose，否则会顶掉受击/出招的限时姿态
      if (!frozen) w.rig.setPose(walking ? 'walk' : 'idle');
      w.rig.setFacing(w.facing);
      w.rig.setPosition(w.homeX, w.homeY);
      w.rig.update(delta);

      // 名牌与热区是平级对象，位置靠这里手动同步
      w.label.setPosition(w.homeX, w.homeY - WILD_SIZE * 0.78);
      w.hitbox.setPosition(w.homeX, w.homeY);
    }
  }

  private handleKeys() {
    const K = Phaser.Input.Keyboard.JustDown;
    if (K(this.keys.P)) { this.autoSave(); this.showToast('已存档'); }
    if (K(this.keys.ESC)) { this.closeTopPanel(); return; }
    if (K(this.keys.I)) { this.openBag(); return; }
    if (K(this.keys.D)) { this.openDex(); return; }
    if (K(this.keys.M)) { this.openShop(); return; }
    if (K(this.keys.X)) { this.openBox(); return; }
    if (K(this.keys.K)) { this.openSave(); return; }
    // 面板打开时屏蔽战斗操作
    if (this.anyPanelOpen) return;
    if (this.battle) {
      if (K(this.keys.ONE)) this.useSkill(0);
      if (K(this.keys.TWO)) this.useSkill(1);
      if (K(this.keys.THREE)) this.useSkill(2);
      if (K(this.keys.FOUR)) this.useSkill(3);
      if (K(this.keys.FIVE)) this.switchTo(this.player.activeIndex + 1);
      if (K(this.keys.SIX)) this.switchTo(this.player.activeIndex + 2);
      if (K(this.keys.SEVEN)) this.switchTo(this.player.activeIndex + 3);
      if (K(this.keys.EIGHT)) this.switchTo(this.player.activeIndex + 4);
      if (K(this.keys.B)) this.throwBall();
      if (K(this.keys.G)) applyInput(this.battle, { type: 'guard' });
      if (K(this.keys.R) && applyInput(this.battle, { type: 'run' }).ok) this.endBattle();
    } else if (K(this.keys.SPACE) && this.wilds.length > 0) {
      let nearest = this.wilds[0]!, min = Infinity;
      for (const w of this.wilds) {
        const d = Phaser.Math.Distance.Between(this.playerRig.x, this.playerRig.y, w.rig.x, w.rig.y);
        if (d < min) { min = d; nearest = w; }
      }
      this.startBattle(nearest);
    }
  }

  // ============ 战斗 ============
  private startBattle(wild: WildEntity | undefined) {
    if (!wild || this.battling) return;
    const active = this.player.party[this.player.activeIndex]!;
    if (active.hp <= 0) { this.showToast('这只宝可梦已倒下，换一只吧'); return; }
    // 图鉴：见过
    const seen = this.player.pokedex[wild.monster.speciesId];
    if (!seen) this.player.pokedex[wild.monster.speciesId] = { seen: true, caught: false, count: 0 };
    else seen.seen = true;
    const seed = (Date.now() ^ (this.rngSeed << 3)) >>> 0;
    this.battle = createBattle(active, wild.monster, seed);
    // 逻辑层只上报「谁、打了什么」，具体怎么演由渲染层决定
    this.battle.onMove = (side, moveId) => this.playMoveFx(side, moveId);
    this.battleWild = wild;
    this.battling = true;
    this.battleEndHandled = false;
    this.ballInFlight = false;
    this.tickAccumulator = 0;
    this.actionBar.setVisible(true);
    this.playerBar.setVisible(true);
    this.wildBar.setVisible(true);
    this.hintText.setVisible(false);
    this.logText.setVisible(true);
    // 战斗中隐藏目标头顶名牌，避免与浮动血条重叠（血条已经显示名字和等级）
    wild.label.setVisible(false);
    // 双方相对而站，先摆好朝向再让特效从「攻击方」飞出去
    this.playerRig.setFacing(wild.rig.x > this.playerRig.x ? 1 : -1);
    wild.rig.setFacing(this.playerRig.x > wild.rig.x ? 1 : -1);
    this.showToast(`野生的 ${speciesName(wild.monster.speciesId)} 出现了！`);
  }

  private useSkill(index: number) {
    if (!this.battle) return;
    const slot = this.battle.player.monster.moves[index];
    if (!slot) return;
    const res = applyInput(this.battle, { type: 'skill', moveId: slot.moveId });
    if (!res.ok) this.showToast(res.msg); else this.flashTarget();
  }

  /**
   * 真正「演」一次出招：姿态 + 属性特效 + 命中反馈。
   * 由 BattleState.onMove 回调进来，玩家和野怪走同一条路径。
   */
  private playMoveFx(side: 'player' | 'wild', moveId: string) {
    const move = MOVES[moveId];
    const wild = this.battleWild;
    if (!move || !wild) return;

    const fromRig = side === 'player' ? this.playerRig : wild.rig;
    const toRig = side === 'player' ? wild.rig : this.playerRig;
    // 变化技是「施法」，攻击技是「前倾撞出去」，姿态不同
    fromRig.setPose(move.power === 0 ? 'cast' : 'attack', 420);
    this.time.delayedCall(150, () => {
      // 变化技没有伤害，受击反应轻一点，别像被打了
      toRig.setPose('hurt', move.power === 0 ? 180 : 300);
    });

    // 从身体中心略偏上发射，视觉上更像从胸口/嘴里喷出来
    this.attackFx.play(
      move.element,
      { x: fromRig.x, y: fromRig.y - fromRig.size * 0.08 },
      { x: toRig.x, y: toRig.y - toRig.size * 0.08 },
      move.power || 24,
    );
  }

  private throwBall() {
    if (!this.battle || this.battle.phase !== 'fighting' || this.ballInFlight) return;
    const ball = this.player.items.ultra > 0 ? 'ultra' : this.player.items.great > 0 ? 'great'
      : this.player.items.poke > 0 ? 'poke' : null;
    if (!ball || (this.player.items[ball] ?? 0) <= 0) { this.showToast('没有球了！'); return; }
    const res = applyInput(this.battle, { type: 'ball', ballType: ball });
    if (!res.ok) { this.showToast(res.msg); return; }
    this.player.items[ball]!--;
    this.ballInFlight = true;
    this.refreshBattle();
    this.autoSave();
    if (!this.battleWild) { this.ballInFlight = false; return; }
    const tx = this.battleWild.rig.x;
    const ty = this.battleWild.rig.y - 10;
    const ballSprite = this.add.circle(this.playerRig.x, this.playerRig.y - 10, 7, 0xff5544)
      .setStrokeStyle(2, 0xffffff).setDepth(130);
    this.tweens.add({
      targets: ballSprite, x: tx, y: ty, duration: 260, ease: 'Quad.easeOut',
      onComplete: () => {
        ballSprite.destroy();
        this.ballInFlight = false;
        this.flashTarget();
      },
    });
  }

  private switchTo(index: number) {
    if (index < 0 || index >= this.player.party.length || index === this.player.activeIndex) return;
    const next = this.player.party[index]!;
    if (next.hp <= 0) { this.showToast(`${speciesName(next.speciesId)} 已经倒下了`); return; }
    this.player.activeIndex = index;
    this.updatePlayerSprite();
    this.refreshPartyBar();
    this.refreshBattle();
    this.autoSave();
    if (this.battle) {
      // 换怪后重建玩家战斗单位，保留野怪与日志
      const fresh = createBattle(next, this.battle.wild.monster, this.battle.rngSeed);
      fresh.log = this.battle.log;
      fresh.elapsedMs = this.battle.elapsedMs;
      fresh.tick = this.battle.tick;
      fresh.phase = this.battle.phase;
      fresh.catchAttempts = this.battle.catchAttempts;
      fresh.wild = this.battle.wild;
      this.battle = fresh;
      this.pushBattleLog(`${speciesName(next.speciesId)}，上吧！`);
    }
    this.showToast(`换上 ${speciesName(next.speciesId)}`);
  }

  private pushBattleLog(msg: string) {
    if (!this.battle) return;
    this.battle.log.push(msg);
    if (this.battle.log.length > 40) this.battle.log.shift();
  }

  private flashTarget() {
    if (!this.battleWild) return;
    // 受击抖动交给 SpriteRig 的 hurt 姿态（顶点级形变），这里只负责跳伤害数字
    const m = this.battle?.log[this.battle.log.length - 1] ?? '';
    const dmg = m.match(/造成 (\d+) 点伤害/)?.[1];
    if (dmg) {
      const t = this.battleWild.rig;
      const floater = this.add.text(t.x, t.y - 30, `-${dmg}`, {
        fontFamily: 'monospace', fontSize: '18px', color: '#ffdd55', stroke: '#000000', strokeThickness: 3,
      }).setOrigin(0.5).setDepth(120);
      this.tweens.add({ targets: floater, y: floater.y - 36, alpha: 0, duration: 750, onComplete: () => floater.destroy() });
    }
  }

  private refreshBattle() {
    const b = this.battle;
    if (!b) return;
    this.spFill.width = 140 * b.player.sp / b.player.maxSp;
    this.ballText.setText(`球 ${this.player.items.poke ?? 0}普/${this.player.items.great ?? 0}超/${this.player.items.ultra ?? 0}高`);
    this.logText.setText(b.log.slice(-2).join('\n'));

    b.player.monster.moves.forEach((slot, i) => {
      const move = MOVES[slot.moveId]!;
      if (!move) return;
      this.skillNames[i]!.setText(`${i + 1} ${move.name}`);
      const cdMs = b.player.cooldowns[slot.moveId] ?? 0;
      this.skillInfos[i]!.setText(cdMs > 0 ? `冷却 ${(cdMs / 1000).toFixed(1)}s` : `威力${move.power} PP${slot.pp} SP${move.spCost}`);
      this.skillCds[i]!.setVisible(cdMs > 0 || slot.pp <= 0 || b.player.sp < move.spCost);
    });

    // 异常状态特效贴在身体上，这里同步双方当前状态（setStatus 内部是差量，重复调用不重建）
    this.playerStatusFx.setStatus(b.player.monster.status);
    this.battleWild?.statusFx.setStatus(b.wild.monster.status);
  }

  private checkBattleEnd() {
    if (!this.battle || this.battle.phase === 'fighting' || this.battleEndHandled) return;
    this.battleEndHandled = true;
    const phase = this.battle.phase;
    const labels: Record<string, string> = { caught: '捕捉成功！', playerWin: '胜利！', playerLose: '战败…', fled: '逃走了' };
    this.showToast(labels[phase] ?? phase);
    if (phase === 'caught') {
      const caught = this.battle.wild.monster;
      caught.hp = caught.maxHp; caught.status = 'none';
      if (this.player.party.length < 6) this.player.party.push(caught);
      else this.player.box.push(caught);
      const dex = this.player.pokedex[caught.speciesId] ?? { seen: true, caught: false, count: 0 };
      dex.seen = true; dex.caught = true; dex.count++;
      this.player.pokedex[caught.speciesId] = dex;
      this.refreshPartyBar();
    }
    if (phase === 'playerWin') {
      this.player.wins++;
      this.grantDrops();
    }
    if (phase === 'playerLose') {
      // 倒下的那只摆出倒地姿态，换上的那只自动回到 idle（setTexture 不重置 pose，
      // 所以这里显式清一次，否则下一只出来就是躺着的）
      this.playerRig.setPose('faint');
      const next = this.player.party.findIndex((m) => m.hp > 0);
      if (next >= 0) {
        this.player.activeIndex = next;
        this.updatePlayerSprite();
        this.playerRig.setPose('idle');
      } else { healParty(this.player.party); this.playerRig.setPose('idle'); this.showToast('全队力竭，已自动恢复'); }
      this.refreshPartyBar();
    }
    if (this.battleWild) {
      const slot = this.wilds.indexOf(this.battleWild);
      // 精灵、名牌、热区、状态特效都是平级对象，得逐个销毁，
      // 只 destroy rig 会留下一块可点击的透明热区和残留中毒特效
      this.battleWild.rig.destroy();
      this.battleWild.label.destroy();
      this.battleWild.hitbox.destroy();
      this.battleWild.statusFx.destroy();
      const idx = this.wilds.indexOf(this.battleWild);
      if (idx >= 0) this.wilds.splice(idx, 1);
      if (slot >= 0) this.respawnQueue.push({ at: this.time.now + 5000, index: slot });
      this.battleWild = null;
    }
    this.time.delayedCall(1000, () => this.endBattle());
  }

  // 胜利后掉落补给，保证资源可持续
  private grantDrops() {
    const rng = new RNG((Date.now() ^ (this.player.wins * 7919)) >>> 0);
    const drops: string[] = [];
    if (rng.chance(0.7)) drops.push('poke');
    if (rng.chance(0.35)) drops.push('potion');
    if (rng.chance(0.12)) drops.push('great');
    if (rng.chance(0.08)) drops.push('superPotion');
    if (rng.chance(0.04)) drops.push('fullHeal');
    if (drops.length === 0) drops.push('potion');
    for (const id of drops) this.player.items[id] = (this.player.items[id] ?? 0) + 1;

    // 金币按对手等级给：打低级怪攒不了钱，逼着去打高级怪
    const lv = this.battleWild?.monster.level ?? 5;
    const coin = 20 + lv * 8 + rng.int(0, 20);
    this.player.money += coin;

    this.showToast(`获得补给：${drops.map(itemName).join('、')}  +${coin} 金币`);
    this.updateHUD();
  }

  private endBattle() {
    this.actionBar.setVisible(false);
    this.playerBar.setVisible(false);
    this.wildBar.setVisible(false);
    this.hintText.setVisible(true);
    this.logText.setText('');
    this.battle = null;
    this.battleWild = null;
    this.battling = false;
    // 战斗里摆过的出招/受击/倒地姿态都要收回，否则回到大地图还在抖
    this.playerRig.setPose('idle');
    for (const w of this.wilds) w.label.setVisible(true);
    this.updateHUD();
    this.autoSave();
  }

  private updateFloatingBars() {
    const p = this.player.party[this.player.activeIndex]!;
    this.playerBar.setPosition(this.playerRig.x, this.playerRig.y - 42);
    this.playerHpFill.width = 106 * p.hp / p.maxHp;
    this.playerHpFill.fillColor = p.hp / p.maxHp < 0.3 ? 0xdd4444 : p.hp / p.maxHp < 0.6 ? 0xddaa33 : 0x44dd44;
    this.playerHpText.setText(`${speciesName(p.speciesId)} Lv${p.level} ${p.hp}/${p.maxHp}`);
    if (this.battleWild && this.battling) {
      const w = this.battleWild.monster;
      this.wildBar.setPosition(this.battleWild.rig.x, this.battleWild.rig.y - 48);
      this.wildHpFill.width = 106 * w.hp / w.maxHp;
      this.wildHpFill.fillColor = w.hp / w.maxHp < 0.3 ? 0xdd4444 : w.hp / w.maxHp < 0.6 ? 0xddaa33 : 0x44dd44;
      this.wildHpText.setText(`${speciesName(w.speciesId)} Lv${w.level} ${w.hp}/${w.maxHp}`);
    }
  }

  private showToast(msg: string) {
    this.toastText.setText(msg).setVisible(true);
    this.time.delayedCall(1800, () => this.toastText.setVisible(false));
  }

  private get anyPanelOpen(): boolean {
    return !!(this.bagPanel || this.dexPanel || this.savePanel || this.shopPanel || this.boxPanel);
  }

  /** ESC 只关最上层面板，没有面板时返回 false */
  private closeTopPanel(): boolean {
    if (this.savePanel) { this.closeSave(); return true; }
    if (this.shopPanel) { this.closeShop(); return true; }
    if (this.boxPanel) { this.closeBox(); return true; }
    if (this.bagPanel) { this.closeBag(); return true; }
    if (this.dexPanel) { this.closeDex(); return true; }
    return false;
  }

  private autoSave() {
    if (this.suppressSave) return;
    saveGame(this.player);
    this.updateHUD();
  }

  private updateHUD() {
    const p = this.player.party[this.player.activeIndex]!;
    const expNeed = expToNext(p.level + 1);
    this.hudText.setText(
      `队伍 ${this.player.party.length}/6 · ${speciesName(p.speciesId)} Lv${p.level} HP ${p.hp}/${p.maxHp} EXP ${p.exp}/${expNeed} · 球 ${this.player.items.poke ?? 0}普/${this.player.items.great ?? 0}超/${this.player.items.ultra ?? 0}高`,
    );
    this.moneyText.setText(`金币 ${this.player.money}`);
  }
}
