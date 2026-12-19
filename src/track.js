// コース（閉じたスプライン）の定義と、弧長パラメータでの位置・接線の取得
// 地面テクスチャ生成・AI走行・オートパイロット・周回判定のすべてがこの1本の中心線を共有する

// 1024x1024 マップ上の制御点（時計回り）
const CONTROL_POINTS = [
  [190, 560], [205, 360], [285, 220], [430, 165], [575, 210],
  [640, 330], [760, 290], [875, 365], [895, 545], [840, 700],
  [705, 790], [585, 735], [500, 840], [345, 875], [225, 790],
];

// 一様 Catmull-Rom 補間
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a, b, c, d) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

export class Track {
  constructor(points = CONTROL_POINTS, spacing = 2) {
    // 1) スプラインを細かく評価
    const dense = [];
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const p0 = points[(i - 1 + n) % n];
      const p1 = points[i];
      const p2 = points[(i + 1) % n];
      const p3 = points[(i + 2) % n];
      for (let k = 0; k < 64; k++) dense.push(catmullRom(p0, p1, p2, p3, k / 64));
    }
    // 2) 弧長で等間隔に再サンプリング
    const cum = [0];
    for (let i = 1; i <= dense.length; i++) {
      const a = dense[i - 1];
      const b = dense[i % dense.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.length = cum[cum.length - 1];
    const count = Math.round(this.length / spacing);
    this.spacing = this.length / count;
    this.count = count;
    this.px = new Float32Array(count);
    this.py = new Float32Array(count);
    let j = 0;
    for (let i = 0; i < count; i++) {
      const s = i * this.spacing;
      while (cum[j + 1] < s) j++;
      const f = (s - cum[j]) / (cum[j + 1] - cum[j]);
      const a = dense[j];
      const b = dense[(j + 1) % dense.length];
      this.px[i] = a[0] + (b[0] - a[0]) * f;
      this.py[i] = a[1] + (b[1] - a[1]) * f;
    }
    // 3) 接線と曲率（平滑化）
    this.tx = new Float32Array(count);
    this.ty = new Float32Array(count);
    this.curv = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i - 1 + count) % count;
      const b = (i + 1) % count;
      const dx = this.px[b] - this.px[a];
      const dy = this.py[b] - this.py[a];
      const l = Math.hypot(dx, dy) || 1;
      this.tx[i] = dx / l;
      this.ty[i] = dy / l;
    }
    const raw = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const b = (i + 1) % count;
      // 隣接接線の外積 = 符号付きの向き変化
      raw[i] = (this.tx[i] * this.ty[b] - this.ty[i] * this.tx[b]) / this.spacing;
    }
    const R = 12;
    for (let i = 0; i < count; i++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += raw[(i + k + count) % count];
      this.curv[i] = s / (2 * R + 1);
    }
  }

  wrapS(s) {
    return ((s % this.length) + this.length) % this.length;
  }

  // 弧長 s における中心線上の点・接線（線形補間）
  sample(s) {
    s = this.wrapS(s);
    const f = s / this.spacing;
    const i = Math.floor(f) % this.count;
    const k = (i + 1) % this.count;
    const u = f - Math.floor(f);
    return {
      x: this.px[i] + (this.px[k] - this.px[i]) * u,
      y: this.py[i] + (this.py[k] - this.py[i]) * u,
      tx: this.tx[i] + (this.tx[k] - this.tx[i]) * u,
      ty: this.ty[i] + (this.ty[k] - this.ty[i]) * u,
    };
  }

  // 最寄りサンプルのインデックス。hint があればその周辺だけ探す
  nearestIndex(x, y, hint = -1) {
    let best = -1;
    let bestD = Infinity;
    const scan = (i) => {
      const dx = this.px[i] - x;
      const dy = this.py[i] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    };
    if (hint >= 0) {
      for (let k = -60; k <= 60; k++) scan((hint + k + this.count) % this.count);
      if (bestD < 90 * 90) return best;
    }
    for (let i = 0; i < this.count; i++) scan(i);
    return best;
  }
}
