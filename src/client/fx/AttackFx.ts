import Phaser from 'phaser';
import type { Element } from '../../shared/types';
import { ELEMENT_COLOR } from './SpriteRig';

/**
 * 攻击特效。
 *
 * 全部用 Graphics / 几何图形程序化绘制，不依赖额外素材。
 * 每种属性一套视觉语言，从攻击方飞向目标，命中时在目标身上爆开。
 *
 * 约定：所有方法都是「发射即忘」，自己管自己的销毁，
 * 调用方不需要保存返回值。场景切换时会自动清理。
 */

interface Vec {
  x: number;
  y: number;
}

export class AttackFx {
  private scene: Phaser.Scene;
  private depth: number;

  constructor(scene: Phaser.Scene, depth = 115) {
    this.scene = scene;
    this.depth = depth;
  }

  /**
   * 播放一次攻击。
   * @param element 招式属性，决定视觉风格
   * @param from    起点（攻击方位置）
   * @param to      终点（目标位置）
   * @param power   威力，影响规模大小（0 表示变化技）
   */
  play(element: Element, from: Vec, to: Vec, power = 40): void {
    const scale = Phaser.Math.Clamp(0.7 + power / 120, 0.7, 1.9);
    const color = ELEMENT_COLOR[element] ?? ELEMENT_COLOR.normal;

    switch (element) {
      case 'electric': return this.bolt(from, to, color, scale);
      case 'fire': return this.flame(from, to, color, scale);
      case 'water': return this.stream(from, to, color, scale);
      case 'grass': return this.vine(from, to, color, scale);
      case 'ice': return this.shards(from, to, color, scale);
      case 'ground':
      case 'rock': return this.rocks(from, to, color, scale);
      case 'psychic':
      case 'fairy': return this.rings(from, to, color, scale);
      case 'dark':
      case 'ghost': return this.claw(from, to, color, scale);
      case 'poison': return this.bubbles(from, to, color, scale);
      case 'flying': return this.slash(from, to, color, scale);
      case 'bug': return this.vine(from, to, color, scale);
      default: return this.shockwave(from, to, color, scale);
    }
  }

  // ===== 电系：折线闪电，命中后残留电弧 =====
  private bolt(from: Vec, to: Vec, color: number, scale: number): void {
    const g = this.scene.add.graphics().setDepth(this.depth);
    const segs = 9;
    const pts: Vec[] = [];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    // 垂直于主方向的单位向量，抖动只往垂直方向偏，闪电才不会跑到线外面
    const nx = -dy / len;
    const ny = dx / len;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      // 两端必须锁死，否则接不上起点和命中点
      let off = 0;
      if (i > 0 && i < segs) {
        // 大小交错的折角：奇数段偏得多，偶数段偏得少，才有闪电的错落感
        const amp = i % 2 === 0 ? 0.35 : 1;
        // 三个不同频率的正弦叠加，做出不规则的折线（不用随机数）
        const n =
          Math.sin(i * 2.399 + 1.1) * 0.6 +
          Math.sin(i * 5.771 + 2.3) * 0.3 +
          Math.sin(i * 11.13 + 0.7) * 0.1;
        off = n * amp * 26 * scale;
      }
      pts.push({ x: from.x + dx * t + nx * off, y: from.y + dy * t + ny * off });
    }

    let drawn = 0;
    // 逐段画出，形成「电流窜过去」的感觉
    const ev = this.scene.time.addEvent({
      delay: 26,
      repeat: segs - 1,
      callback: () => {
        drawn++;
        g.clear();
        for (let pass = 0; pass < 2; pass++) {
          g.lineStyle(pass === 0 ? 6 * scale : 2.5 * scale, color, pass === 0 ? 0.28 : 1);
          g.beginPath();
          g.moveTo(pts[0]!.x, pts[0]!.y);
          for (let i = 1; i <= Math.min(drawn, segs); i++) g.lineTo(pts[i]!.x, pts[i]!.y);
          g.strokePath();
        }
        if (drawn >= segs) {
          ev.remove();
          this.flashBurst(to, color, scale);
          this.scene.tweens.add({
            targets: g, alpha: 0, duration: 160, onComplete: () => g.destroy(),
          });
        }
      },
    });
  }

  // ===== 火系：火球飞行 + 连续火舌拖尾 + 命中爆燃 =====
  private flame(from: Vec, to: Vec, color: number, scale: number): void {
    // 拖尾用一块 Graphics 每帧重绘，形成连续的火焰尾迹（离散圆点太碎，像小圆点串）
    const tail = this.scene.add.graphics().setDepth(this.depth - 1);
    const core = this.scene.add.circle(from.x, from.y, 11 * scale, 0xffd24a, 1).setDepth(this.depth + 1);
    const halo = this.scene.add.circle(from.x, from.y, 20 * scale, color, 0.42).setDepth(this.depth);

    // 记录轨迹点，越靠后的越淡越细
    const hist: Vec[] = [{ x: from.x, y: from.y }];

    this.scene.tweens.add({
      targets: [core, halo],
      x: to.x,
      y: to.y,
      duration: 260,
      ease: 'Quad.easeIn',
      onUpdate: () => {
        halo.setPosition(core.x, core.y);
        hist.push({ x: core.x, y: core.y });
        if (hist.length > 16) hist.shift();

        tail.clear();
        // 从尾到头叠三层，宽度递减、亮度递增，看起来像一条火舌
        for (let layer = 0; layer < 3; layer++) {
          const w = (16 - layer * 4.5) * scale;
          const a = 0.16 + layer * 0.14;
          tail.lineStyle(w, layer === 2 ? 0xffd24a : color, a);
          tail.beginPath();
          for (let i = 0; i < hist.length; i++) {
            const p = hist[i]!;
            const k = i / Math.max(1, hist.length - 1); // 0 尾 .. 1 头
            // 火舌上下摆一下，避免死板直线
            const wob = Math.sin(i * 1.9 + this.scene.time.now / 90) * 4 * scale * (1 - k);
            if (i === 0) tail.moveTo(p.x, p.y + wob);
            else tail.lineTo(p.x, p.y + wob);
          }
          tail.strokePath();
        }
      },
      onComplete: () => {
        core.destroy();
        halo.destroy();
        this.scene.tweens.add({
          targets: tail, alpha: 0, duration: 200, onComplete: () => tail.destroy(),
        });
        this.flashBurst(to, color, scale);

        // 命中：向内收拢的爆燃核心 + 向上窜的火苗
        const boom = this.scene.add.circle(to.x, to.y, 26 * scale, color, 0.55).setDepth(this.depth);
        this.scene.tweens.add({
          targets: boom, scale: 0.2, alpha: 0, duration: 340, ease: 'Quad.easeOut',
          onComplete: () => boom.destroy(),
        });
        for (let i = 0; i < 9; i++) {
          const ang = -Math.PI / 2 + (i - 4) * 0.29;
          const size = (5 + (i % 3) * 3) * scale;
          const p = this.scene.add.circle(to.x, to.y, size, color, 0.95).setDepth(this.depth + 2);
          this.scene.tweens.add({
            targets: p,
            x: to.x + Math.cos(ang) * 40 * scale,
            y: to.y + Math.sin(ang) * 46 * scale,
            alpha: 0, scale: 0.25,
            duration: 400 + i * 40,
            ease: 'Quad.easeOut',
            onComplete: () => p.destroy(),
          });
        }
      },
    });
  }

  // ===== 水系：波动水带 + 飞行水滴 + 命中溅射 =====
  private stream(from: Vec, to: Vec, color: number, scale: number): void {
    const g = this.scene.add.graphics().setDepth(this.depth);
    const n = 10;
    let step = 0;
    const ev = this.scene.time.addEvent({
      delay: 22,
      repeat: n,
      callback: () => {
        step++;
        const t = Math.min(1, step / n);
        g.clear();

        // 主水带：粗而深，波幅大；内层高光细而亮，贴着主带中心走
        // 相位随时间推移，水带就一直在往前"流"
        const phase = this.scene.time.now / 90;
        const wave = (w: number, col: number, alpha: number, amp: number, phaseOff: number) => {
          g.lineStyle(w, col, alpha);
          g.beginPath();
          for (let i = 0; i <= 18; i++) {
            const s = (i / 18) * t;
            const env = Math.sin(s * Math.PI);       // 两端不动，中间起伏
            const x = from.x + (to.x - from.x) * s;
            const y =
              from.y +
              (to.y - from.y) * s +
              Math.sin(s * Math.PI * 3.2 + phase + phaseOff) * amp * env;
            if (i === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.strokePath();
        };

        wave(15 * scale, 0x1f5fa8, 0.85, 13 * scale, 0);          // 深色主体
        wave(9 * scale, color, 0.95, 13 * scale, 0);              // 亮蓝覆盖
        wave(3.5 * scale, 0xdff2ff, 0.8, 13 * scale, 0.9);        // 内层高光

        // 沿路甩出的水滴
        if (step % 3 === 0) {
          const s = t;
          const drop = this.scene.add
            .circle(
              from.x + (to.x - from.x) * s,
              from.y + (to.y - from.y) * s - 6 * scale,
              3.5 * scale, 0xcfeaff, 0.9,
            )
            .setDepth(this.depth + 1);
          this.scene.tweens.add({
            targets: drop,
            x: drop.x + Math.sin(step * 1.7) * 22 * scale,
            y: drop.y + 16 * scale,
            alpha: 0, duration: 320, onComplete: () => drop.destroy(),
          });
        }

        if (step > n) {
          ev.remove();
          this.flashBurst(to, color, scale);
          this.splash(to, color, scale);
          this.scene.tweens.add({
            targets: g, alpha: 0, duration: 140, onComplete: () => g.destroy(),
          });
        }
      },
    });
  }

  // ===== 草系：藤鞭抽出 =====
  private vine(from: Vec, to: Vec, color: number, scale: number): void {
    const g = this.scene.add.graphics().setDepth(this.depth);
    const ctrl = {
      x: (from.x + to.x) / 2 + (to.y - from.y) * 0.28,
      y: (from.y + to.y) / 2 - (to.x - from.x) * 0.28,
    };
    let t = 0;
    const ev = this.scene.time.addEvent({
      delay: 16,
      repeat: 22,
      callback: () => {
        t = Math.min(1, t + 0.1);
        g.clear();
        // 二次贝塞尔画藤蔓
        const pts: Vec[] = [];
        for (let i = 0; i <= 20; i++) {
          const s = i / 20;
          const mt = 1 - s;
          pts.push({
            x: mt * mt * from.x + 2 * mt * s * ctrl.x + s * s * to.x,
            y: mt * mt * from.y + 2 * mt * s * ctrl.y + s * s * to.y,
          });
        }
        const show = Math.max(2, Math.floor(pts.length * t));
        g.lineStyle(7 * scale, 0x2f7a2f, 0.9);
        g.beginPath();
        g.moveTo(pts[0]!.x, pts[0]!.y);
        for (let i = 1; i < show; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
        g.strokePath();
        g.lineStyle(3.5 * scale, color, 1);
        g.beginPath();
        g.moveTo(pts[0]!.x, pts[0]!.y);
        for (let i = 1; i < show; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
        g.strokePath();

        if (t >= 1) {
          ev.remove();
          this.flashBurst(to, color, scale);
          this.scene.tweens.add({
            targets: g, alpha: 0, duration: 150, onComplete: () => g.destroy(),
          });
        }
      },
    });
  }

  // ===== 冰系：冰晶飞射 =====
  private shards(from: Vec, to: Vec, color: number, scale: number): void {
    const n = 7;
    for (let i = 0; i < n; i++) {
      // 起点在身体周围散开，不要都从同一个点出发，否则飞行中看着只有一颗
      const side = (i - (n - 1) / 2) / ((n - 1) / 2); // -1 .. 1
      const sx = from.x + side * 16 * scale;
      const sy = from.y + side * 10 * scale;

      const shard = this.scene.add
        .star(sx, sy, 4, 2.6 * scale, 8 * scale, color, 0.95)
        .setDepth(this.depth);
      // 起始就转一个不同角度，飞行途中持续旋转
      shard.setRotation(i * 0.7);

      // 依次到达，形成接力飞射，而不是齐发齐到
      const delay = i * 45;
      this.scene.tweens.add({
        targets: shard,
        x: to.x + side * 16,
        y: to.y + side * 12,
        rotation: shard.rotation + 4,
        duration: 240,
        delay,
        ease: 'Quad.easeIn',
        onComplete: () => {
          shard.destroy();
          if (i === n - 1) {
            this.flashBurst(to, color, scale);
            // 命中后残留冰棱
            for (let k = 0; k < 5; k++) {
              const ang = -Math.PI / 2 + (k - 2) * 0.45;
              const spike = this.scene.add
                .triangle(
                  to.x, to.y,
                  0, 0, 7, 0, 3.5, -(20 + k * 5) * scale,
                  color, 0.85,
                )
                .setDepth(this.depth);
              spike.setRotation(ang + Math.PI / 2);
              this.scene.tweens.add({
                targets: spike, alpha: 0, duration: 500, delay: 150,
                onComplete: () => spike.destroy(),
              });
            }
          }
        },
      });
    }
  }

  // ===== 岩石/地面：石头砸落 =====
  private rocks(from: Vec, to: Vec, color: number, scale: number): void {
    for (let i = 0; i < 5; i++) {
      const startX = to.x + (i - 2) * 14 * scale;
      const rock = this.scene.add
        .rectangle(startX, to.y - 90 * scale - i * 10, 12 * scale, 12 * scale, color, 1)
        .setStrokeStyle(1.5, 0x000000, 0.4)
        .setDepth(this.depth);
      rock.setRotation(i * 0.5);
      this.scene.tweens.add({
        targets: rock,
        y: to.y + 6,
        rotation: rock.rotation + 2,
        duration: 300 + i * 40,
        ease: 'Quad.easeIn',
        onComplete: () => {
          this.dust(to, color, scale);
          rock.destroy();
          if (i === 0) this.flashBurst(to, color, scale);
        },
      });
    }
  }

  // ===== 超能/妖精：光球 + 拖尾 + 命中同心圆波纹 =====
  private rings(from: Vec, to: Vec, color: number, scale: number): void {
    // 外光晕给体积感，光球本体才不至于像一粒小点飞过 600px
    const halo = this.scene.add.circle(from.x, from.y, 20 * scale, color, 0.3).setDepth(this.depth - 1);
    const orb = this.scene.add.circle(from.x, from.y, 11 * scale, 0xffffff, 1).setDepth(this.depth + 1);

    // 沿途留光点，做出轨迹
    const trailTimer = this.scene.time.addEvent({
      delay: 30,
      loop: true,
      callback: () => {
        const p = this.scene.add
          .circle(orb.x, orb.y, 6 * scale, color, 0.55)
          .setDepth(this.depth);
        this.scene.tweens.add({
          targets: p, alpha: 0, scale: 0.3, duration: 320,
          onComplete: () => p.destroy(),
        });
      },
    });

    this.scene.tweens.add({
      targets: [orb, halo],
      x: to.x,
      y: to.y,
      duration: 320,
      ease: 'Sine.easeInOut',
      onUpdate: () => halo.setPosition(orb.x, orb.y),
      onComplete: () => {
        trailTimer.remove();
        orb.destroy();
        halo.destroy();

        // 命中：三层同心圆依次扩散
        for (let i = 0; i < 3; i++) {
          const ring = this.scene.add
            .circle(to.x, to.y, 10 * scale, color, 0)
            .setStrokeStyle(4 * scale, color, 0.9)
            .setDepth(this.depth + 1);
          this.scene.tweens.add({
            targets: ring,
            scale: 5,
            alpha: 0,
            duration: 560,
            delay: i * 110,
            ease: 'Quad.easeOut',
            onComplete: () => ring.destroy(),
          });
        }
        // 十字光芒，超能系的标志性元素
        // 同样用局部坐标 + 位移，避免 tween 的 scale 围绕原点偏移
        const g = this.scene.add.graphics({ x: to.x, y: to.y }).setDepth(this.depth + 2);
        g.lineStyle(3 * scale, 0xffffff, 0.9);
        const r = 30 * scale;
        g.lineBetween(-r, 0, r, 0);
        g.lineBetween(0, -r, 0, r);
        this.scene.tweens.add({
          targets: g,
          alpha: 0,
          scaleX: 1.9,
          scaleY: 1.9,
          duration: 420,
          onComplete: () => g.destroy(),
        });
        this.flashBurst(to, color, scale);
      },
    });
  }

  // ===== 恶/幽灵：三道爪痕 =====
  private claw(from: Vec, to: Vec, color: number, scale: number): void {
    const g = this.scene.add.graphics().setDepth(this.depth);
    // 爪痕方向垂直于攻击方向，三条平行且等长
    const dir = Math.atan2(to.y - from.y, to.x - from.x);
    const perpX = Math.cos(dir + Math.PI / 2);
    const perpY = Math.sin(dir + Math.PI / 2);
    const alongX = Math.cos(dir);
    const alongY = Math.sin(dir);
    const halfLen = 22 * scale;

    let step = 0;
    const ev = this.scene.time.addEvent({
      delay: 70,
      repeat: 2,
      callback: () => {
        // 第 step 条：沿垂直方向偏移，中间那条不偏
        const off = (step - 1) * 13 * scale;
        const cx = to.x + perpX * off;
        const cy = to.y + perpY * off;

        g.lineStyle(4 * scale, color, 0.95);
        g.lineBetween(
          cx - alongX * halfLen, cy - alongY * halfLen,
          cx + alongX * halfLen, cy + alongY * halfLen,
        );
        step++;
        if (step > 2) {
          ev.remove();
          this.flashBurst(to, color, scale);
          this.scene.tweens.add({
            targets: g, alpha: 0, duration: 260, onComplete: () => g.destroy(),
          });
        }
      },
    });
  }

  // ===== 毒系：大小不一的毒泡歪歪扭扭飘过去 =====
  private bubbles(from: Vec, to: Vec, color: number, scale: number): void {
    const n = 10;
    for (let i = 0; i < n; i++) {
      // 大小错落：几颗大的带小颗的，不是一串等大的珠子
      const big = i % 3 === 0;
      const rad = (big ? 8 : 4 + (i % 2) * 1.8) * scale;
      // 起点在身体附近散开
      const sx = from.x + Math.sin(i * 1.9) * 12 * scale;
      const sy = from.y + Math.cos(i * 2.3) * 10 * scale;

      const b = this.scene.add
        .circle(sx, sy, rad, color, 0.7)
        .setStrokeStyle(1.8, 0xe0b0ff, 0.9)
        .setDepth(this.depth);

      // 每颗走的速度不同，形成前后拉开的泡群
      const dur = 420 + (i % 4) * 110;
      const t = (i + 1) / (n + 1);

      this.scene.tweens.add({
        targets: b,
        x: from.x + (to.x - from.x) * t + Math.sin(i * 1.7) * 22 * scale,
        y: from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * 34 * scale,
        alpha: 0.9,
        scale: big ? 1.25 : 1,
        duration: dur,
        delay: i * 28,
        ease: 'Sine.easeOut',
        onComplete: () => {
          b.destroy();
          if (i === n - 1) {
            this.flashBurst(to, color, scale);
            this.splash(to, color, scale);
          }
        },
      });
    }
  }

  // ===== 飞行：风刃（沿路径依次浮现的弯月）=====
  private slash(from: Vec, to: Vec, color: number, scale: number): void {
    const dir = Math.atan2(to.y - from.y, to.x - from.x);
    // 弯月的朝向：垂直于飞行方向
    const perpX = Math.cos(dir + Math.PI / 2);
    const perpY = Math.sin(dir + Math.PI / 2);
    const alongX = Math.cos(dir);
    const alongY = Math.sin(dir);
    const r = 20 * scale;

    let i = 0;
    const total = 4;
    const ev = this.scene.time.addEvent({
      delay: 55,
      repeat: total - 1,
      callback: () => {
        const t = (i + 1) / (total + 1);
        const cx = from.x + (to.x - from.x) * t;
        const cy = from.y + (to.y - from.y) * t;

        // 关键：在局部坐标 (0,0) 周围绘制，再把整个 Graphics 摆到目标点。
        // 直接在绝对坐标绘制的话，tween 的 scale 会围绕原点把内容整体放大错位。
        const g = this.scene.add.graphics({ x: cx, y: cy }).setDepth(this.depth);

        const stroke = (w: number, alpha: number) => {
          g.lineStyle(w, color, alpha);
          g.beginPath();
          for (let k = 0; k <= 12; k++) {
            const a = -1.1 + (k / 12) * 2.2;
            const px = alongX * Math.cos(a) * r * 0.55 + perpX * Math.sin(a) * r;
            const py = alongY * Math.cos(a) * r * 0.55 + perpY * Math.sin(a) * r;
            if (k === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.strokePath();
        };
        stroke(3.5 * scale, 0.95);   // 亮刃
        stroke(9 * scale, 0.2);      // 外层淡光

        // 沿飞行方向推开并淡出（不用 scale，避免放大偏位）
        this.scene.tweens.add({
          targets: g,
          x: cx + alongX * 26 * scale,
          y: cy + alongY * 26 * scale,
          alpha: 0,
          duration: 300,
          onComplete: () => g.destroy(),
        });

        i++;
        if (i >= total) {
          ev.remove();
          this.flashBurst(to, color, scale);
        }
      },
    });
  }

  // ===== 一般系：冲击气浪 =====
  //
  // 早先版本用 arc 画「弧形波面」，但无论怎么压扁都像一对括弧，
  // 观感不是气浪。改成更直白的物理表达：起点炸出一圈声波，同时一枚气团冲向目标。
  private shockwave(from: Vec, to: Vec, color: number, scale: number): void {
    const dir = Math.atan2(to.y - from.y, to.x - from.x);
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const dur = Phaser.Math.Clamp(dist * 0.5, 200, 300);

    // 1. 起点余波：两圈同心椭圆向外推开，只出现一下就消失
    for (let i = 0; i < 2; i++) {
      const ring = this.scene.add
        .circle(from.x, from.y, 14 * scale, color, 0)
        .setStrokeStyle(3 * scale, 0xffffff, 0.55)
        .setDepth(this.depth - 1);
      ring.setScale(1, 0.65);
      this.scene.tweens.add({
        targets: ring,
        scaleX: 2.6 + i * 0.6,
        scaleY: 1.1 + i * 0.2,
        alpha: 0,
        delay: i * 70,
        duration: 260,
        ease: 'Quad.easeOut',
        onComplete: () => ring.destroy(),
      });
    }

    // 2. 气团前锋：一个柔和的白核（不描硬边，否则会变成一颗球）
    const ax = Math.cos(dir);
    const ay = Math.sin(dir);
    const head = this.scene.add
      .ellipse(from.x, from.y, 26 * scale, 20 * scale, 0xffffff, 0.55)
      .setDepth(this.depth + 1)
      .setRotation(dir);

    // 3. 尾部：单块 Graphics 每帧按历史轨迹重绘连续的锥形气流带。
    //    之前用「每 18ms 留一个椭圆」，高速下必然看成一串虚线；连续带才像气流。
    const hist: Vec[] = [{ x: from.x, y: from.y }];
    const band = this.scene.add.graphics().setDepth(this.depth);

    const drawBand = () => {
      band.clear();
      const n = hist.length;
      if (n < 2) return;
      // hist[0] 是最新的头，hist[n-1] 是最旧的尾
      // 头部收窄、尾部张开 —— 气浪是被推着走的，前缘收缩、后方扩散
      // 但最末端要收成尖，否则会被裁成一条平口
      const widthAt = (i: number) => {
        const t = i / (n - 1);
        // 0 头 → 1 尾：0.3 → 1.0，最后 18% 迅速收尖
        const base = 0.3 + t * 0.7;
        const tip = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;
        return base * (0.12 + tip * 0.88);
      };
      const alphaAt = (i: number) => {
        const t = i / (n - 1);
        // 尾部渐隐，避免出现硬边
        return t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      };
      // 分三层叠加，越靠头越亮
      for (let L = 0; L < 3; L++) {
        const wid = (1 - L * 0.26) * 24 * scale;
        const baseA = 0.075 + L * 0.055;
        // 逐段填充，每段可以独立设置 alpha，尾部才能真正渐隐
        for (let i = 0; i < n - 1; i++) {
          const a = baseA * (alphaAt(i) + alphaAt(i + 1)) * 0.5;
          if (a <= 0.002) continue;
          const w0 = wid * widthAt(i);
          const w1 = wid * widthAt(i + 1);
          const x0 = hist[i].x;
          const y0 = hist[i].y;
          const x1 = hist[i + 1].x;
          const y1 = hist[i + 1].y;
          band.fillStyle(0xffffff, a);
          band.beginPath();
          band.moveTo(x0 - ay * w0, y0 + ax * w0);
          band.lineTo(x1 - ay * w1, y1 + ax * w1);
          band.lineTo(x1 + ay * w1, y1 - ax * w1);
          band.lineTo(x0 + ay * w0, y0 - ax * w0);
          band.closePath();
          band.fillPath();
        }
      }
    };

    const total = () => dur + 60;
    let elapsed = 0;
    const onTick = (_t: number, d: number) => {
      elapsed += d;
      const p = Phaser.Math.Clamp(elapsed / dur, 0, 1);
      // 缓入：先慢后快，冲出去更有力
      const ease = p * p;
      const hx = Phaser.Math.Linear(from.x, to.x, ease);
      const hy = Phaser.Math.Linear(from.y, to.y, ease);

      // 每个渲染帧按位移距离补插中间点，速度越快补得越多，
      // 否则快速飞行时历史点间距太大，带子会被拉成一堆硬直边。
      const last = hist[0];
      const step = Math.hypot(hx - last.x, hy - last.y);
      const gap = 5;
      const sub = Math.min(6, Math.floor(step / gap));
      for (let s = 1; s <= sub; s++) {
        const t = s / (sub + 1);
        hist.unshift({
          x: Phaser.Math.Linear(last.x, hx, t),
          y: Phaser.Math.Linear(last.y, hy, t),
        });
      }
      hist.unshift({ x: hx, y: hy });
      // 按「拖尾物理长度」裁剪，而不是按点数。
      // 按点数裁会在长距离飞行时把尾部一刀切平（横向硬直边）。
      const maxTail = 150 * scale;
      let acc = 0;
      for (let i = 1; i < hist.length; i++) {
        acc += Math.hypot(hist[i].x - hist[i - 1].x, hist[i].y - hist[i - 1].y);
        if (acc > maxTail) {
          hist.length = i + 1;
          break;
        }
      }

      head.setPosition(hx, hy);
      drawBand();
    };

    this.scene.events.on('update', onTick);

    this.scene.time.delayedCall(total(), () => {
      this.scene.events.off('update', onTick);
      head.destroy();
      band.destroy();
      this.flashBurst(to, color, scale);
      this.splash(to, color, scale);
    });

    // 头飞到位后淡出，避免「啪」地消失
    this.scene.tweens.add({
      targets: head,
      alpha: 0,
      delay: dur,
      duration: 60,
    });
  }

  // ===== 通用零件 =====

  /** 命中闪光：一圈白核 + 迅速扩散的光晕 */
  private flashBurst(at: Vec, color: number, scale: number): void {
    const core = this.scene.add.circle(at.x, at.y, 13 * scale, 0xffffff, 0.95).setDepth(this.depth + 2);
    const ring = this.scene.add
      .circle(at.x, at.y, 10 * scale, color, 0)
      .setStrokeStyle(3 * scale, color, 0.9)
      .setDepth(this.depth + 1);
    this.scene.tweens.add({
      targets: core, scale: 2, alpha: 0, duration: 180, onComplete: () => core.destroy(),
    });
    this.scene.tweens.add({
      targets: ring, scale: 3.6, alpha: 0, duration: 320, onComplete: () => ring.destroy(),
    });
  }

  /** 溅射：向四周飞散的小颗粒 */
  private splash(at: Vec, color: number, scale: number): void {
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.3;
      const p = this.scene.add.circle(at.x, at.y, 3.5 * scale, color, 0.9).setDepth(this.depth);
      this.scene.tweens.add({
        targets: p,
        x: at.x + Math.cos(ang) * 30 * scale,
        y: at.y + Math.sin(ang) * 30 * scale + 14,
        alpha: 0, scale: 0.3, duration: 340,
        onComplete: () => p.destroy(),
      });
    }
  }

  /** 落地烟尘 */
  private dust(at: Vec, color: number, scale: number): void {
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const p = this.scene.add.circle(at.x, at.y + 10, 6 * scale, color, 0.5).setDepth(this.depth - 1);
      this.scene.tweens.add({
        targets: p,
        x: at.x + Math.cos(ang) * 22 * scale,
        y: at.y + 10 + Math.sin(ang) * 8 * scale - 6,
        alpha: 0, scale: 1.8, duration: 420,
        onComplete: () => p.destroy(),
      });
    }
  }
}
