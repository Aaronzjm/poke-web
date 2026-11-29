// 可复现随机：同一 seed 必须得到同一序列
// 联机时客户端与服务端必须算出同样的暴击/命中，所以不能用 Math.random()

export class RNG {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  // mulberry32
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // 返回 [0, 1) 的浮点
  float(): number {
    return this.next();
  }

  // 返回 [min, max] 的整数
  int(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)]!;
  }

  get seed(): number {
    return this.state;
  }

  set seed(s: number) {
    this.state = s >>> 0;
  }
}
