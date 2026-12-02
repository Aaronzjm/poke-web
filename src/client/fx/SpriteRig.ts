import Phaser from 'phaser';
import type { Element } from '../../shared/types';

/**
 * 可形变精灵。
 *
 * 用 Phaser 4.2 的 Mesh2D 把贴图切成网格，逐帧改写顶点做形变，
 * 这样「精灵本身在动」而不是整体上下平移。
 *
 * ===== Mesh2D 的四条硬约束（踩过的坑，别忘）=====
 *
 * 1) indices 必须按 `TL,BL,TR` + `BL,TR,BR` 的顺序提交。
 *    渲染器 SubmitterMeshToQuad 按 (a,b,c,d) = TL,BL,TR,BR 取角，
 *    顺序错了贴图会被拉成斜的，而且不会报错。
 *
 * 2) **不能放进 Container**。放进 Container 后完全不渲染（静默失败）。
 *    所以本类自身持有多个平级对象，靠 `setPosition()` 统一同步位置。
 *
 * 3) 必须手写 `setSize(w,h)`。Mesh2D 不会从顶点推导尺寸，
 *    width/height 是 0 时 setOrigin 完全失效。
 *
 * 4) 顶点是「局部坐标」，绕 origin 的偏移要自己加。
 *    这里顶点以 (0,0) 为中心（-w/2..w/2），配合 origin(0.5,0.5)。
 */

export type RigPose =
  | 'idle'      // 待机呼吸
  | 'walk'      // 走动
  | 'hurt'      // 受击
  | 'attack'    // 出招（前倾蓄力）
  | 'cast'      // 施法（后仰蓄气）
  | 'faint';    // 倒下

const COLS = 6;
const ROWS = 6;

/** 整体缩放与形变幅度都按这个基准走，换尺寸只改这里 */
const BASE_SIZE = 40;

interface RigConfig {
  scene: Phaser.Scene;
  x: number;
  y: number;
  textureKey: string;
  /** 显示边长（像素），默认 40 */
  size?: number;
  /** 地面阴影宽度，0 = 不画 */
  shadowWidth?: number;
  depth?: number;
  /** 动画相位偏移，让多只怪不同步。必须传，项目禁止 Math.random */
  phase?: number;
}

export class SpriteRig {
  readonly scene: Phaser.Scene;
  readonly mesh: Phaser.GameObjects.Mesh2D;
  readonly shadow: Phaser.GameObjects.Ellipse | null;

  x: number;
  y: number;
  size: number;

  private baseVerts: number[] = [];
  private pose: RigPose = 'idle';
  private poseUntil = 0;
  private phase: number;
  private facing = 1;
  private textureKey: string;

  /** 走路时用来算迈步幅度的相位推进量 */
  private walkPhase = 0;
  /** 受击/出招的冲击强度，0..1，随时间衰减 */
  private impact = 0;
  private impactDecay = 0.006;

  constructor(cfg: RigConfig) {
    this.scene = cfg.scene;
    this.x = cfg.x;
    this.y = cfg.y;
    this.size = cfg.size ?? BASE_SIZE;
    this.textureKey = cfg.textureKey;
    this.phase = cfg.phase ?? 0;

    const depth = cfg.depth ?? 20;

    const shadowWidth = cfg.shadowWidth ?? this.size * 0.75;
    if (shadowWidth > 0) {
      this.shadow = cfg.scene.add
        .ellipse(cfg.x, cfg.y + this.size * 0.44, shadowWidth, shadowWidth * 0.32, 0x000000, 0.34)
        .setDepth(depth - 1);
    } else {
      this.shadow = null;
    }

    const { verts, idx } = buildGrid(this.size);
    this.baseVerts = verts.slice();

    this.mesh = cfg.scene.add.mesh2d(cfg.x, cfg.y, cfg.textureKey, verts, idx, true);
    this.mesh.setSize(this.size, this.size);
    this.mesh.setOrigin(0.5, 0.5);
    this.mesh.setDepth(depth);
    // 顶点取整会让形变出现抖动，这里关掉
    this.mesh.setVertexRoundMode('off');
  }

  /** 换贴图（进化 / 换怪） */
  setTexture(key: string): void {
    if (key === this.textureKey) return;
    this.textureKey = key;
    this.mesh.setTexture(key);
  }

  getTextureKey(): string {
    return this.textureKey;
  }

  setDepth(depth: number): void {
    this.mesh.setDepth(depth);
    this.shadow?.setDepth(depth - 1);
  }

  setPosition(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.mesh.setPosition(x, y);
    this.shadow?.setPosition(x, y + this.size * 0.44);
  }

  /** 朝向：1 = 面向右，-1 = 面向左 */
  setFacing(dir: number): void {
    this.facing = dir >= 0 ? 1 : -1;
  }

  /**
   * 切换姿态。duration 毫秒后自动回到 idle（faint 不自动回）。
   */
  setPose(pose: RigPose, duration = 0): void {
    this.pose = pose;
    this.poseUntil = duration > 0 ? this.scene.time.now + duration : 0;
    if (pose === 'hurt') {
      this.impact = 1;
      this.impactDecay = 0.006;
    } else if (pose === 'attack' || pose === 'cast') {
      this.impact = 0.75;
      this.impactDecay = 0.004;
    }
  }

  setVisible(v: boolean): void {
    this.mesh.setVisible(v);
    this.shadow?.setVisible(v);
  }

  destroy(): void {
    this.mesh.destroy();
    this.shadow?.destroy();
  }

  /**
   * 每帧调用。dt 为毫秒。
   * 返回值没意义，纯粹为了可以链式调用。
   */
  update(dt: number): void {
    const now = this.scene.time.now;

    if (this.poseUntil > 0 && now >= this.poseUntil && this.pose !== 'faint') {
      this.pose = 'idle';
      this.poseUntil = 0;
    }

    const t = now / 1000;

    // 走路相位：只有在 walk 姿态下推进
    if (this.pose === 'walk') this.walkPhase += dt * 0.011;
    else this.walkPhase *= 0.85;

    if (this.impact > 0) this.impact = Math.max(0, this.impact - dt * this.impactDecay);

    this.applyDeform(t);
  }

  /** 逐顶点写入形变 */
  private applyDeform(t: number): void {
    const v = this.mesh.vertices;
    const base = this.baseVerts;
    const W = this.size;
    const half = W / 2;
    const step = this.walkPhase;
    const imp = this.impact;

    // 各姿态的整体参数
    let breatheAmp = 0.012;   // 呼吸：竖向缩放
    let swayAmp = 1.1;        // 摇摆：横向位移
    let swaySpeed = 2.2;
    let leanX = 0;            // 前倾（正 = 向右）
    let squashY = 0;          // 竖向挤压

    switch (this.pose) {
      case 'walk':
        breatheAmp = 0.028;
        swayAmp = 1.6;
        swaySpeed = 2.6 + Math.sin(step * 2) * 1.4;
        break;
      case 'hurt':
        squashY = -0.10 * imp;
        swayAmp = 2.2 * imp;
        swaySpeed = 14;
        break;
      case 'attack':
        // 蓄力后猛地前倾
        leanX = -0.14 * imp * this.facing;
        squashY = 0.06 * imp;
        swayAmp = 0.8;
        break;
      case 'cast':
        leanX = 0.10 * imp * this.facing;
        breatheAmp = 0.03;
        swayAmp = 1.8;
        swaySpeed = 3.4;
        break;
      case 'faint':
        squashY = -0.28;
        breatheAmp = 0;
        swayAmp = 0;
        break;
      case 'idle':
      default:
        break;
    }

    // 呼吸：以底部为支点做竖向缩放，叠加轻微横向膨胀
    const breathScale = 1 + Math.sin(t * 2.6 + this.phase) * breatheAmp;
    const widthScale = 1 + Math.sin(t * 2.6 + this.phase) * breatheAmp * -0.7;

    for (let i = 0; i < base.length; i += 4) {
      const bx = base[i]!;
      const by = base[i + 1]!;

      // 归一化：底部 = 1（不动），顶部 = 0（动得最多）
      const ny = (by + half) / W;          // 0 顶 .. 1 底
      const wTop = 1 - ny;                 // 顶部权重
      const wTop2 = wTop * wTop;

      // 横向摇摆：越靠上幅度越大，做成鞭状
      const sway =
        Math.sin(t * swaySpeed + this.phase + bx / W * 2.4) * swayAmp * wTop2;

      // 走路：左右腿交替的上下摆动（用 x 分左右两侧）
      let walkLift = 0;
      if (this.pose === 'walk') {
        const side = bx < 0 ? 0 : Math.PI;     // 左右两侧反相
        walkLift = Math.max(0, Math.sin(step + side)) * 1.9 * ny * ny;
      }

      // 前倾：绕底部支点旋转一个小角度
      const leanShift = -leanX * W * ny;

      // 竖向：呼吸缩放 + 受击挤压（底部固定）
      const ySquash = by * breathScale * (1 + squashY);
      const xSquash = bx * widthScale;

      // 受击时整体抖一下
      const shakeX = imp > 0 && this.pose === 'hurt'
        ? Math.sin(t * 70) * 2.4 * imp * wTop
        : 0;

      v[i] = xSquash + sway + leanShift + shakeX;
      v[i + 1] = ySquash - walkLift;
    }
  }
}

/** 生成以 (0,0) 为中心的网格顶点与索引 */
function buildGrid(size: number): { verts: number[]; idx: number[] } {
  const half = size / 2;
  const verts: number[] = [];
  for (let r = 0; r <= ROWS; r++) {
    for (let c = 0; c <= COLS; c++) {
      const u = c / COLS;
      const v = r / ROWS;
      verts.push(-half + u * size, -half + v * size, u, v);
    }
  }
  const idx: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      // 右上角必须写 TL,BL,TR / BL,TR,BR —— 顺序反了贴图会斜
      const tl = r * (COLS + 1) + c;
      const tr = tl + 1;
      const bl = tl + (COLS + 1);
      const br = bl + 1;
      idx.push(tl, bl, tr, 0);
      idx.push(bl, tr, br, 0);
    }
  }
  return { verts, idx };
}

/** 属性 -> 主色调，特效和状态都用这套配色 */
export const ELEMENT_COLOR: Record<Element, number> = {
  normal: 0xd8d0c0,
  fire: 0xff6a2a,
  water: 0x4a9eff,
  grass: 0x5fd35f,
  electric: 0xffe14d,
  ice: 0x9fe8ff,
  fighting: 0xd8623c,
  poison: 0xb45ddb,
  ground: 0xd0a868,
  flying: 0xa8c8f0,
  psychic: 0xff7ab8,
  bug: 0xa8c840,
  rock: 0xb8a878,
  ghost: 0x8a6fd0,
  dragon: 0x6a5ae0,
  dark: 0x6a5a7a,
  steel: 0xb8c8d8,
  fairy: 0xf0a8d8,
};
