// Mode 7 レンダラー（CPU 版・走査線ごと）
// 床：行ごとに「縮尺 t」「行の開始点」「1px あたりの歩幅」を1回だけ計算し、あとは足し算でテクスチャを読む
// 空：方位角に応じて横スクロールする 360° ストリップ
// スプライト：同じカメラ式で投影するビルボード

import { HAZE, HAZE_STEPS } from './textures.js';

export const MIP_LEVELS = 4;
// デバッグ表示用：ミップレベルごとの色
const MIP_TINT = [[255, 90, 90], [255, 220, 60], [80, 220, 120], [90, 150, 255]];

export class Mode7Renderer {
  constructor(ground, mapSize, sky) {
    this.N = mapSize;
    this.mips = buildMips(ground, mapSize, MIP_LEVELS);
    this.sky = sky;
    this.setResolution(480, 270);
  }

  setResolution(W, H) {
    this.W = W; this.H = H;
    this.image = new ImageData(W, H);
    this.buf = new Uint32Array(this.image.data.buffer);
    // オーバーレイ・解説用に行ごとの値を保存しておく
    this.rowT = new Float32Array(H);
    this.rowD = new Float32Array(H);
    this.rowLevel = new Int8Array(H);
    this.rowHaze = new Float32Array(H);
    this.rowStart = new Float32Array(H * 2);
    this.rowStep = new Float32Array(H * 2);
  }

  // カメラの基底ベクトルと各種定数をまとめる
  setCamera(cam) {
    const W = this.W, H = this.H;
    this.cam = cam;
    this.cx = W / 2; this.cy = H / 2;
    this.sp = Math.sin(cam.pitch); this.cp = Math.cos(cam.pitch);
    this.fx = Math.cos(cam.heading); this.fy = Math.sin(cam.heading); // 前方
    this.rx = -this.fy; this.ry = this.fx;                             // 右方向
    // 地平線の行（pitch が 90° に近いと発散するので空判定には使わない）
    this.horizon = this.cy - cam.focal * Math.tan(Math.min(cam.pitch, 1.55));
  }

  render(opts) {
    const { W, H, cx, cy, sp, cp, fx, fy, rx, ry } = this;
    const cam = this.cam;
    const f = cam.focal, h = cam.height;
    const buf = this.buf;
    const [hr, hg, hb] = HAZE;
    const sky = this.sky;
    const skyScale = sky.w / (2 * Math.PI * f);              // 画面px → 空px（床と同じ画角になる倍率）
    const headOff = (cam.heading / (2 * Math.PI)) * sky.w;  // 向きによる横スクロール
    const hazeNear = opts.hazeNear, hazeScale = opts.hazeScale;

    for (let y = 0; y < H; y++) {
      const py = y + 0.5;
      const dy = py - cy;
      const row = y * W;
      // この行を通る視線の鉛直成分。負なら地面に当たる
      const dz = -f * sp - dy * cp;

      if (dz > -1e-6) {
        // ---------- 空 ----------
        this.rowT[y] = 0; this.rowLevel[y] = -1;
        let sy = Math.floor(sky.h - opts.skyCut - (this.horizon - y));
        sy = sy < 0 ? 0 : sy > sky.h - 1 ? sky.h - 1 : sy;
        // 地平線直上の数行を霞色へ寄せる（床の霞と同じ色で継ぎ目を消す）
        let k = 0;
        if (opts.mist && opts.mistRows > 0) {
          k = 1 - (this.horizon - y - 1) / opts.mistRows;
          k = k < 0 ? 0 : k > 1 ? 1 : k;
          k = Math.ceil(Math.pow(k, 1.6) * 8) / 8;
        }
        this.rowHaze[y] = k;
        const srow = sy * sky.w;
        const ik = 1 - k;
        for (let x = 0; x < W; x++) {
          let sx = Math.floor((x + 0.5 - cx) * skyScale + headOff) % sky.w;
          if (sx < 0) sx += sky.w;
          const c = sky.data[srow + sx];
          if (k === 0) buf[row + x] = c;
          else buf[row + x] = mixHaze(c, ik, k * hr, k * hg, k * hb);
        }
        continue;
      }

      // ---------- 床 ----------
      const t = h / -dz;                 // この行の縮尺：画面1pxあたりのマップpx
      const along = f * cp - dy * sp;    // 視線方向の奥行き成分
      const d = t * along;               // 行までの距離（マップpx）
      let level = 0;
      if (opts.mips) {
        level = Math.floor(Math.log2(t));
        level = level < 0 ? 0 : level > MIP_LEVELS - 1 ? MIP_LEVELS - 1 : level;
      }
      // 行の左端の世界座標と、右へ1px進むごとの増分（行内では一定！）
      const wx0 = cam.x + t * (along * fx + (0.5 - cx) * rx);
      const wy0 = cam.y + t * (along * fy + (0.5 - cx) * ry);
      const stx = t * rx, sty = t * ry;
      this.rowT[y] = t; this.rowD[y] = d; this.rowLevel[y] = level;
      this.rowStart[y * 2] = wx0; this.rowStart[y * 2 + 1] = wy0;
      this.rowStep[y * 2] = stx; this.rowStep[y * 2 + 1] = sty;

      // 霞（指数フォグ、16段階に量子化）
      let k = 0;
      if (opts.haze) {
        k = 1 - Math.exp(-Math.max(d - hazeNear, 0) / hazeScale);
        k = Math.round(k * 16) / 16;
      }
      this.rowHaze[y] = k;

      const tex = this.mips[level];
      const inv = 1 / (1 << level);      // ミップレベル L の座標 = 世界座標 / 2^L
      const size = this.N >> level;
      const mask = size - 1;             // 2の累乗なので & で折り返し（負の座標も正しく巻き戻る）
      const shift = Math.log2(size);
      let u = wx0 * inv, v = wy0 * inv;
      const du = stx * inv, dv = sty * inv;

      if (opts.mipTint) {
        const tc = MIP_TINT[level];
        for (let x = 0; x < W; x++) {
          const c = tex[((Math.floor(v) & mask) << shift) | (Math.floor(u) & mask)];
          buf[row + x] = tintColor(c, tc);
          u += du; v += dv;
        }
      } else if (k === 0) {
        for (let x = 0; x < W; x++) {
          buf[row + x] = tex[((Math.floor(v) & mask) << shift) | (Math.floor(u) & mask)];
          u += du; v += dv;
        }
      } else {
        const ik = 1 - k, ar = k * hr, ag = k * hg, ab = k * hb;
        for (let x = 0; x < W; x++) {
          const c = tex[((Math.floor(v) & mask) << shift) | (Math.floor(u) & mask)];
          buf[row + x] = mixHaze(c, ik, ar, ag, ab);
          u += du; v += dv;
        }
      }
    }
  }

  // 世界座標 (x, y, 高さ z) → 画面座標と奥行き。床と全く同じカメラ式
  project(wx, wy, z) {
    const cam = this.cam;
    const vx = wx - cam.x, vy = wy - cam.y;
    const ahead = vx * this.fx + vy * this.fy;
    const side = vx * this.rx + vy * this.ry;
    const vz = z - cam.height;
    const depth = ahead * this.cp - vz * this.sp;
    if (depth <= 0.5) return null;
    return {
      x: this.cx + (cam.focal * side) / depth,
      y: this.cy - (cam.focal * (ahead * this.sp + vz * this.cp)) / depth,
      depth,
      dist: Math.hypot(vx, vy),
    };
  }

  // 床と同じ霞係数をスプライトにも使う
  hazeFor(dist, opts) {
    if (!opts.haze) return 0;
    const k = 1 - Math.exp(-Math.max(dist - opts.hazeNear, 0) / opts.hazeScale);
    return Math.round(k * HAZE_STEPS);
  }
}

function mixHaze(c, ik, ar, ag, ab) {
  const r = (c & 255) * ik + ar;
  const g = ((c >> 8) & 255) * ik + ag;
  const b = ((c >> 16) & 255) * ik + ab;
  return (255 << 24) | (b << 16) | (g << 8) | r;
}

function tintColor(c, tc) {
  const l = ((c & 255) * 0.3 + ((c >> 8) & 255) * 0.55 + ((c >> 16) & 255) * 0.15) / 255;
  const s = 0.35 + l * 0.9;
  const r = Math.min(255, tc[0] * s), g = Math.min(255, tc[1] * s), b = Math.min(255, tc[2] * s);
  return (255 << 24) | (b << 16) | (g << 8) | r;
}

// 2x2 平均で縮小コピーを作る（遠くの行のちらつき＝エイリアシング対策）
export function buildMips(base, N, levels) {
  const mips = [base];
  for (let l = 1; l < levels; l++) {
    const src = mips[l - 1];
    const sN = N >> (l - 1), dN = sN >> 1;
    const dst = new Uint32Array(dN * dN);
    for (let y = 0; y < dN; y++) {
      for (let x = 0; x < dN; x++) {
        const a = src[(2 * y) * sN + 2 * x], b = src[(2 * y) * sN + 2 * x + 1];
        const c = src[(2 * y + 1) * sN + 2 * x], d = src[(2 * y + 1) * sN + 2 * x + 1];
        const r = ((a & 255) + (b & 255) + (c & 255) + (d & 255)) >> 2;
        const g = (((a >> 8) & 255) + ((b >> 8) & 255) + ((c >> 8) & 255) + ((d >> 8) & 255)) >> 2;
        const bl = (((a >> 16) & 255) + ((b >> 16) & 255) + ((c >> 16) & 255) + ((d >> 16) & 255)) >> 2;
        dst[y * dN + x] = (255 << 24) | (bl << 16) | (g << 8) | r;
      }
    }
    mips.push(dst);
  }
  return mips;
}
