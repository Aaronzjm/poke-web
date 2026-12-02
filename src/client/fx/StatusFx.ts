import Phaser from 'phaser';
import type { Monster } from '../../shared/types';

/**
 * 异常状态特效。
 *
 * 状态**挂在精灵身体上**，不是飘在头顶：
 * - 中毒：紫色毒泡从身体往上冒 + 体表紫斑
 * - 麻痹：黄色电弧在身上随机跳过
 * - 灼伤：橙红火苗从身体窜出 + 整体偏红
 * - 睡眠：压暗 + Z 字上游
 * - 冰冻：青色冰壳包裹 + 冰棱
 *
 * 每个状态是一个独立的小系统，setStatus() 负责差量切换。
 */

type Status = Monster['status'];

interface Layer {
  objects: Phaser.GameObjects.GameObject[];
  timers: Phaser.Time.TimerEvent[];
  tweens: Phaser.Tweens.Tween[];
}

export class StatusFx {
  private scene: Phaser.Scene;
  private depth: number;
  private layers = new Map<Status, Layer>();
  private current: Status = 'none';

  /** 提供身体尺寸与当前位置，用于把特效贴在身上 */
  private getBody: () => { x: number; y: number; size: number };
  private phase = 0;

  constructor(
    scene: Phaser.Scene,
    getBody: () => { x: number; y: number; size: number },
    depth = 118,
    phase = 0,
  ) {
    this.scene = scene;
    this.getBody = getBody;
    this.depth = depth;
    this.phase = phase;
  }

  get status(): Status {
    return this.current;
  }

  /** 差量切换：只有状态真的变了才重建 */
  setStatus(next: Status): void {
    if (next === this.current) return;
    this.clearAll();
    this.current = next;
    if (next === 'none') return;

    switch (next) {
      case 'poison': this.buildPoison(); break;
      case 'paralyze': this.buildParalyze(); break;
      case 'burn': this.buildBurn(); break;
      case 'sleep': this.buildSleep(); break;
      case 'freeze': this.buildFreeze(); break;
      default: break;
    }
  }

  clearAll(): void {
    for (const layer of this.layers.values()) this.destroyLayer(layer);
    this.layers.clear();
  }

  destroy(): void {
    this.clearAll();
  }

  private destroyLayer(layer: Layer): void {
    for (const t of layer.tweens) t.remove();
    for (const e of layer.timers) e.remove();
    for (const o of layer.objects) o.destroy();
    layer.objects = [];
    layer.timers = [];
    layer.tweens = [];
  }

  private newLayer(status: Status): Layer {
    const layer: Layer = { objects: [], timers: [], tweens: [] };
    this.layers.set(status, layer);
    return layer;
  }

  // ===== 中毒：毒泡上冒 + 体表紫斑 =====
  private buildPoison(): void {
    const layer = this.newLayer('poison');
    const purple = 0xb45ddb;

    // 体表斑块（贴在身体中部，跟着精灵走）
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + this.phase;
      const blotch = this.scene.add
        .circle(0, 0, 6, purple, 0.42)
        .setDepth(this.depth);
      layer.objects.push(blotch);
      layer.tweens.push(this.scene.tweens.add({
        targets: blotch,
        alpha: { from: 0.2, to: 0.55 },
        duration: 1100 + i * 220,
        yoyo: true, repeat: -1, ease: 'Sine.inOut',
      }));
      // 用 update 里的位置同步，这里先存相对偏移
      (blotch as unknown as { _rel: { x: number; y: number } })._rel = {
        x: Math.cos(ang) * 0.22,
        y: Math.sin(ang) * 0.14 - 0.05,
      };
    }

    // 冒泡
    const timer = this.scene.time.addEvent({
      delay: 420,
      loop: true,
      callback: () => {
        const b = this.getBody();
        const startX = b.x + Math.sin(this.phase + this.scene.time.now / 400) * b.size * 0.2;
        const startY = b.y + b.size * 0.1;
        const bubble = this.scene.add
          .circle(startX, startY, 3.5, purple, 0.75)
          .setStrokeStyle(1, 0xe0b0ff, 0.8)
          .setDepth(this.depth);
        layer.objects.push(bubble);
        const tw = this.scene.tweens.add({
          targets: bubble,
          y: startY - b.size * 0.9,
          x: startX + Math.sin(this.phase + startX) * 10,
          alpha: 0, scale: 1.5,
          duration: 1300, ease: 'Sine.easeOut',
          onComplete: () => {
            bubble.destroy();
            const idx = layer.objects.indexOf(bubble);
            if (idx >= 0) layer.objects.splice(idx, 1);
          },
        });
        layer.tweens.push(tw);
      },
    });
    layer.timers.push(timer);

    // 每帧同步斑块位置
    const sync = this.scene.time.addEvent({
      delay: 16, loop: true, callback: () => {
        const b = this.getBody();
        for (const o of layer.objects) {
          const rel = (o as unknown as { _rel?: { x: number; y: number } })._rel;
          if (!rel) continue;
          const c = o as Phaser.GameObjects.Arc;
          c.setPosition(b.x + rel.x * b.size, b.y + rel.y * b.size);
        }
      },
    });
    layer.timers.push(sync);
  }

  // ===== 麻痹：黄色电弧在身上乱窜 =====
  private buildParalyze(): void {
    const layer = this.newLayer('paralyze');
    const yellow = 0xffe14d;

    const timer = this.scene.time.addEvent({
      delay: 170,
      loop: true,
      callback: () => {
        const b = this.getBody();
        const g = this.scene.add.graphics().setDepth(this.depth + 1);
        layer.objects.push(g);

        // 电弧起点绕身体转，但整条弧**收在身体范围内**。
        // 之前端点一直往外乘系数，弧会甩到身体外面去，看着像飘在旁边。
        const ang = (this.scene.time.now / 90) % (Math.PI * 2);
        const r = b.size * 0.44;

        const pts = 6;
        const arcPts: { x: number; y: number }[] = [];
        for (let i = 0; i <= pts; i++) {
          const t = i / pts;
          // 沿一条穿过身体的弦走：起点→终点都在 r 内，中间抖动
          const a0 = ang;
          const a1 = ang + 2.1;
          const a = a0 + (a1 - a0) * t;
          const rad = r * (0.55 + Math.sin(t * Math.PI) * 0.45);
          const jitter = Math.sin(i * 3.7 + ang * 5) * (b.size * 0.09);
          arcPts.push({
            x: b.x + Math.cos(a) * rad + jitter,
            y: b.y + Math.sin(a) * rad + jitter * 0.6,
          });
        }

        // 外层光晕先铺一遍，再盖实线，电弧才够「亮」
        g.lineStyle(9, yellow, 0.22);
        g.beginPath();
        g.moveTo(arcPts[0]!.x, arcPts[0]!.y);
        for (let i = 1; i < arcPts.length; i++) g.lineTo(arcPts[i]!.x, arcPts[i]!.y);
        g.strokePath();

        g.lineStyle(3.4, yellow, 1);
        g.beginPath();
        g.moveTo(arcPts[0]!.x, arcPts[0]!.y);
        for (let i = 1; i < arcPts.length; i++) g.lineTo(arcPts[i]!.x, arcPts[i]!.y);
        g.strokePath();

        // 白芯：让电弧在黄色底上有过曝感
        g.lineStyle(1.2, 0xffffff, 0.9);
        g.beginPath();
        g.moveTo(arcPts[0]!.x, arcPts[0]!.y);
        for (let i = 1; i < arcPts.length; i++) g.lineTo(arcPts[i]!.x, arcPts[i]!.y);
        g.strokePath();

        this.scene.tweens.add({
          targets: g, alpha: 0, duration: 190,
          onComplete: () => {
            g.destroy();
            const idx = layer.objects.indexOf(g);
            if (idx >= 0) layer.objects.splice(idx, 1);
          },
        });
      },
    });
    layer.timers.push(timer);
  }

  // ===== 灼伤：火苗窜出 + 体表泛红 =====
  private buildBurn(): void {
    const layer = this.newLayer('burn');
    const orange = 0xff6a2a;

    const timer = this.scene.time.addEvent({
      delay: 200,
      loop: true,
      callback: () => {
        const b = this.getBody();
        const ang = -Math.PI / 2 + Math.sin(this.scene.time.now / 500 + this.phase) * 0.6;
        const p = this.scene.add
          .circle(b.x + Math.sin(this.scene.time.now / 300) * b.size * 0.2, b.y, 4, orange, 0.9)
          .setDepth(this.depth);
        layer.objects.push(p);
        this.scene.tweens.add({
          targets: p,
          x: p.x + Math.cos(ang) * 14,
          y: p.y + Math.sin(ang) * b.size * 0.7,
          alpha: 0, scale: 0.2,
          duration: 520, ease: 'Quad.easeOut',
          onComplete: () => {
            p.destroy();
            const idx = layer.objects.indexOf(p);
            if (idx >= 0) layer.objects.splice(idx, 1);
          },
        });
      },
    });
    layer.timers.push(timer);
  }

  // ===== 睡眠：压暗 + Z 字 =====
  private buildSleep(): void {
    const layer = this.newLayer('sleep');

    // 整体压暗：直接罩一层暗色椭圆盖在精灵上，比"调贴图 tint"省事且不影响 Mesh
    const veil = this.scene.add.ellipse(0, 0, 10, 10, 0x000030, 0.3).setDepth(this.depth);
    layer.objects.push(veil);
    const sync = this.scene.time.addEvent({
      delay: 16, loop: true, callback: () => {
        const b = this.getBody();
        veil.setPosition(b.x, b.y);
        veil.setSize(b.size * 1.05, b.size * 1.05);
      },
    });
    layer.timers.push(sync);

    const timer = this.scene.time.addEvent({
      delay: 900,
      loop: true,
      callback: () => {
        const b = this.getBody();
        // 起点在身体右侧、高度贴近身体中部，整条路径压在浮动血条下沿以下
        // （血条中心在 y-42、高 22，下沿约 y-31；这里最远只到 y-0.55*size）
        const baseX = b.x + b.size * 0.46;
        const baseY = b.y - b.size * 0.05;
        for (let k = 0; k < 3; k++) {
          const z = this.scene.add.text(baseX, baseY, 'Z', {
            fontFamily: 'monospace',
            fontSize: `${12 + k * 3}px`,
            color: '#bbccff',
            stroke: '#000000',
            strokeThickness: 3,
          }).setOrigin(0.5).setDepth(this.depth + 1).setAlpha(0);
          layer.objects.push(z);
          this.scene.tweens.add({
            targets: z,
            alpha: { from: 0.95, to: 0 },
            x: baseX + 4 + k * 7,
            y: baseY - b.size * 0.18 - k * b.size * 0.12,
            scale: 1.3,
            delay: k * 190,
            duration: 1300,
            ease: 'Sine.easeOut',
            onComplete: () => {
              z.destroy();
              const idx = layer.objects.indexOf(z);
              if (idx >= 0) layer.objects.splice(idx, 1);
            },
          });
        }
      },
    });
    layer.timers.push(timer);
  }

  // ===== 冰冻：青色冰壳 + 冰棱 =====
  private buildFreeze(): void {
    const layer = this.newLayer('freeze');
    const ice = 0x9fe8ff;

    const shell = this.scene.add
      .rectangle(0, 0, 10, 10, ice, 0.28)
      .setStrokeStyle(2, ice, 0.75)
      .setDepth(this.depth);
    layer.objects.push(shell);

    // 外壳上的几根冰棱
    const shards: Phaser.GameObjects.Triangle[] = [];
    for (let i = 0; i < 5; i++) {
      const t = this.scene.add.triangle(0, 0, 0, 0, 5, 0, 2.5, -12, ice, 0.85)
        .setDepth(this.depth + 1);
      layer.objects.push(t);
      shards.push(t);
    }

    // 每帧跟随身体
    const sync = this.scene.time.addEvent({
      delay: 16, loop: true, callback: () => {
        const b = this.getBody();
        shell.setPosition(b.x, b.y);
        shell.setSize(b.size * 0.95, b.size * 0.95);
        shards.forEach((s, i) => {
          const ang = -Math.PI / 2 + (i - 2) * 0.38;
          s.setPosition(
            b.x + Math.cos(ang) * b.size * 0.42,
            b.y + Math.sin(ang) * b.size * 0.42,
          );
          s.setRotation(ang + Math.PI / 2);
        });
      },
    });
    layer.timers.push(sync);
    layer.tweens.push(this.scene.tweens.add({
      targets: shell, alpha: { from: 0.55, to: 0.9 },
      duration: 900, yoyo: true, repeat: -1,
    }));
  }
}
