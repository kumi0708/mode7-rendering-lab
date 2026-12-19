// すべての絵（地面マップ・空ストリップ・スプライト）を起動時に手続き的に生成する
// 外部画像ファイルは一切使わない。シード付き乱数なので毎回同じ絵になる

export const MAP_SIZE = 1024;      // 地面マップは 2 の累乗（ビットマスクで折り返せるように）
export const ROAD_HALF = 27;       // 路面の半幅（マップpx）
export const HAZE = [196, 214, 232]; // 霞の色。床・空・スプライトで必ず同じ色を使う
export const SUN_SKY_X = 620;      // 空ストリップ上の太陽の x 位置
export const SKY_W = 2048;
export const SKY_H = 256;

// 路面の種類（物理挙動に使う）
export const SURF = { ROAD: 0, CURB: 1, SAND: 2, GRASS: 3, WATER: 4, SHORE: 5 };

export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// タイル可能な値ノイズ（u,v は [0,1) で一周）。マップの継ぎ目が出ないように格子ごと折り返す
class TileNoise {
  constructor(rng, cellsX, cellsY = cellsX) {
    this.cx = cellsX; this.cy = cellsY;
    this.g = new Float32Array(cellsX * cellsY);
    for (let i = 0; i < this.g.length; i++) this.g[i] = rng();
  }
  sample(u, v) {
    const x = u * this.cx, y = v * this.cy;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const ix0 = ((x0 % this.cx) + this.cx) % this.cx, ix1 = (ix0 + 1) % this.cx;
    const iy0 = ((y0 % this.cy) + this.cy) % this.cy, iy1 = (iy0 + 1) % this.cy;
    const g = this.g, w = this.cx;
    const a = g[iy0 * w + ix0], b = g[iy0 * w + ix1], c = g[iy1 * w + ix0], d = g[iy1 * w + ix1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
}

class Fbm {
  constructor(rng, baseCellsX, octaves, baseCellsY = baseCellsX) {
    this.layers = [];
    for (let o = 0; o < octaves; o++) this.layers.push(new TileNoise(rng, baseCellsX << o, baseCellsY << o));
  }
  sample(u, v) {
    let s = 0, amp = 0.5, norm = 0;
    for (const l of this.layers) { s += l.sample(u, v) * amp; norm += amp; amp *= 0.5; }
    return s / norm;
  }
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const pack = (r, g, b) => (255 << 24) | (clamp(b | 0, 0, 255) << 16) | (clamp(g | 0, 0, 255) << 8) | clamp(r | 0, 0, 255);

// ------------------------------------------------------------------
// 地面マップ
// ------------------------------------------------------------------
export function generateWorld(track, seed = 7) {
  const N = MAP_SIZE;
  const rng = mulberry32(seed);
  const t0 = performance.now();

  // 1) コース中心線までの距離場（各サンプル点の周りだけ総当たり）
  const dist = new Float32Array(N * N).fill(1e9);
  const nearest = new Int32Array(N * N).fill(-1);
  const R = 70;
  for (let i = 0; i < track.count; i++) {
    const px = track.px[i], py = track.py[i];
    const x0 = Math.max(0, Math.floor(px - R)), x1 = Math.min(N - 1, Math.ceil(px + R));
    const y0 = Math.max(0, Math.floor(py - R)), y1 = Math.min(N - 1, Math.ceil(py + R));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - py;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - px;
        const d = dx * dx + dy * dy;
        const idx = y * N + x;
        if (d < dist[idx]) { dist[idx] = d; nearest[idx] = i; }
      }
    }
  }
  for (let i = 0; i < dist.length; i++) dist[i] = Math.sqrt(dist[i]);

  // 2) ノイズ類
  const nGrass = new Fbm(rng, 16, 5);
  const nFine = new TileNoise(rng, 256);
  const nForest = new Fbm(rng, 4, 3);
  const nLake = new Fbm(rng, 6, 3);
  const nSand = new Fbm(rng, 32, 3);

  // 湖：コースの内側、中心線から十分離れた場所
  const lake = { x: 470, y: 520, r: 125 };
  const lakeValue = (x, y) => {
    const dx = x - lake.x, dy = y - lake.y;
    return 1 - Math.hypot(dx, dy * 1.15) / lake.r + (nLake.sample(x / N, y / N) - 0.5) * 0.9;
  };

  // 3) 木の配置（地面に影を焼き込むので先に決める）
  const trees = [];
  const surfaceAt = (x, y) => {
    const idx = (Math.floor(y) & (N - 1)) * N + (Math.floor(x) & (N - 1));
    return { d: dist[idx], lake: lakeValue(x, y) };
  };
  for (let tries = 0; tries < 9000 && trees.length < 420; tries++) {
    const x = rng() * N, y = rng() * N;
    const s = surfaceAt(x, y);
    if (s.d < ROAD_HALF + 26 || s.lake > -0.12) continue;
    const forest = nForest.sample(x / N, y / N);
    const p = forest > 0.55 ? 0.9 : s.d < 70 ? 0.25 : 0.06;
    if (rng() > p) continue;
    if (trees.some((t) => (t.x - x) ** 2 + (t.y - y) ** 2 < 14 * 14)) continue;
    const kind = forest > 0.55 ? (rng() < 0.7 ? 'pine' : 'oak') : rng() < 0.45 ? 'pine' : rng() < 0.75 ? 'oak' : 'bush';
    trees.push({ x, y, kind, size: 0.8 + rng() * 0.45 });
  }

  // 4) ピクセルごとの色決定
  const color = new Uint32Array(N * N);
  const surface = new Uint8Array(N * N);
  const shade = new Float32Array(N * N).fill(1); // 影の乗算係数

  // 焼き込み影：太陽の反対方向へずらした楕円
  const sunAng = (SUN_SKY_X / SKY_W) * Math.PI * 2;
  const shX = -Math.cos(sunAng), shY = -Math.sin(sunAng);
  for (const t of trees) {
    const rad = (t.kind === 'bush' ? 5 : t.kind === 'oak' ? 11 : 8) * t.size;
    const len = (t.kind === 'bush' ? 3 : 12) * t.size;
    const cx = t.x + shX * len, cy = t.y + shY * len;
    const ext = rad + len;
    for (let y = Math.floor(cy - ext); y <= cy + ext; y++) {
      for (let x = Math.floor(cx - ext); x <= cx + ext; x++) {
        // 木の根元から影の先端までの線分への距離
        const ax = x - t.x, ay = y - t.y;
        const proj = clamp((ax * shX + ay * shY) / (len || 1), 0, 1);
        const qx = ax - shX * len * proj, qy = ay - shY * len * proj;
        const dd = Math.hypot(qx, qy) / rad;
        if (dd < 1) {
          const idx = (y & (N - 1)) * N + (x & (N - 1));
          shade[idx] = Math.min(shade[idx], lerp(0.55, 1, dd * dd));
        }
      }
    }
  }

  const C = {
    grassA: [104, 178, 62], grassB: [86, 158, 50], forest: [58, 118, 44], dry: [150, 170, 70],
    road: [88, 90, 98], roadDark: [70, 72, 80], line: [236, 236, 230],
    curbR: [214, 52, 44], curbW: [244, 242, 236],
    sand: [228, 204, 142], sandDark: [200, 172, 110],
    deep: [24, 78, 138], shallow: [58, 156, 196], foam: [214, 240, 250],
  };
  const flowers = [[255, 255, 255], [255, 220, 80], [255, 140, 180], [190, 160, 255]];

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const idx = y * N + x;
      const u = x / N, v = y / N;
      const d = dist[idx];
      const ni = nearest[idx];
      const fine = nFine.sample(u, v);
      let c, surf;

      // コース横のどちら側か・カーブの外側か
      let side = 0, outside = false, curv = 0, s = 0;
      if (ni >= 0) {
        const ax = x + 0.5 - track.px[ni], ay = y + 0.5 - track.py[ni];
        side = track.tx[ni] * ay - track.ty[ni] * ax; // >0 で進行方向の右側
        curv = track.curv[ni];
        outside = side * curv < 0;
        s = ni * track.spacing;
      }
      const sandWidth = outside ? 30 * clamp((Math.abs(curv) - 0.004) / 0.01, 0, 1) : 0;
      const lv = lakeValue(x, y);

      if (d < ROAD_HALF) {
        // アスファルト：細かいザラつき + 走行ライン（タイヤ跡）
        const grain = (fine - 0.5) * 18 + (rng() - 0.5) * 10;
        const racing = Math.exp(-((side / ROAD_HALF - clamp(curv * 60, -0.6, 0.6)) ** 2) * 6) * 0.35;
        c = mix3(C.road, C.roadDark, racing);
        c = [c[0] + grain, c[1] + grain, c[2] + grain];
        if (d > ROAD_HALF - 3 && d < ROAD_HALF - 1.4) c = C.line;
        // スタート/フィニッシュのチェッカー
        if (s < 12) {
          const along = Math.floor((x * track.tx[ni] + y * track.ty[ni]) / 4.5);
          const across = Math.floor((x * -track.ty[ni] + y * track.tx[ni]) / 4.5);
          c = (along + across) & 1 ? [30, 30, 34] : [245, 245, 245];
        }
        surf = SURF.ROAD;
      } else if (d < ROAD_HALF + 5) {
        // 縁石：赤白ストライプ（弧長でストライプを切る）
        c = Math.floor(s / 7) & 1 ? C.curbR : C.curbW;
        const bevel = (d - ROAD_HALF) / 5;
        c = mix3(c, [0, 0, 0], bevel * 0.18);
        surf = SURF.CURB;
      } else if (d < ROAD_HALF + 5 + sandWidth) {
        const n = nSand.sample(u, v);
        c = mix3(C.sand, C.sandDark, n * 0.8 + (rng() - 0.5) * 0.25);
        surf = SURF.SAND;
      } else if (lv > 0) {
        // 湖：深さで色を変え、ところどころ反射のきらめき
        const depth = clamp(lv / 0.6, 0, 1);
        c = mix3(C.shallow, C.deep, Math.sqrt(depth));
        const ripple = Math.sin(x * 0.35 + Math.sin(y * 0.11) * 3) * Math.sin(y * 0.29 + x * 0.05);
        if (ripple > 0.93 && fine > 0.4) c = mix3(c, C.foam, 0.7);
        if (lv < 0.05) c = mix3(c, C.foam, (1 - lv / 0.05) * 0.6);
        surf = SURF.WATER;
      } else if (lv > -0.07) {
        c = mix3(C.sand, C.sandDark, fine * 0.6);
        surf = SURF.SHORE;
      } else {
        // 芝：芝刈りのストライプ + 大きなムラ + 森の地面 + 花
        const g = nGrass.sample(u, v);
        const stripe = Math.floor((x * 0.8 + y * 0.6) / 22) & 1;
        c = stripe ? C.grassA : C.grassB;
        c = mix3(c, C.dry, clamp((g - 0.55) * 2.2, 0, 0.5));
        const forest = nForest.sample(u, v);
        c = mix3(c, C.forest, clamp((forest - 0.45) * 5, 0, 0.85));
        const k = (fine - 0.5) * 22 + (rng() - 0.5) * 14;
        c = [c[0] + k, c[1] + k, c[2] + k * 0.5];
        if (rng() < 0.004 && forest < 0.5 && d > ROAD_HALF + 12) {
          c = flowers[Math.floor(rng() * flowers.length)];
        }
        // コース脇は少し刈り込まれて明るい
        if (d < ROAD_HALF + 14) c = mix3(c, C.grassA, 0.35);
        surf = SURF.GRASS;
      }
      const sh = shade[idx];
      color[idx] = pack(c[0] * sh, c[1] * sh, c[2] * sh);
      surface[idx] = surf;
    }
  }

  // 5) 道沿いの小物（看板・旗・岩）
  const props = [];
  for (let s = 40; s < track.length; s += 85) {
    const p = track.sample(s);
    const nx = -p.ty, ny = p.tx;
    const ni = Math.round(s / track.spacing) % track.count;
    const curv = track.curv[ni];
    // カーブの外側に旗、直線には看板
    const sgn = curv > 0 ? -1 : 1;
    const off = ROAD_HALF + (Math.abs(curv) > 0.006 ? 40 : 14);
    props.push({
      x: p.x + nx * off * sgn, y: p.y + ny * off * sgn,
      kind: Math.abs(curv) > 0.006 ? 'flag' : 'sign', variant: Math.floor(s / 85) % 4,
    });
  }
  // スタートゲートの両脇のポール
  {
    const p = track.sample(4);
    const nx = -p.ty, ny = p.tx;
    props.push({ x: p.x + nx * (ROAD_HALF + 8), y: p.y + ny * (ROAD_HALF + 8), kind: 'gate', variant: 0 });
    props.push({ x: p.x - nx * (ROAD_HALF + 8), y: p.y - ny * (ROAD_HALF + 8), kind: 'gate', variant: 1 });
  }
  for (let i = 0; i < 70; i++) {
    const x = rng() * N, y = rng() * N;
    const s = surfaceAt(x, y);
    if (s.d < ROAD_HALF + 14 || s.lake > 0.02) continue;
    props.push({ x, y, kind: 'rock', variant: i % 3 });
  }
  // 空に浮かぶ気球（高さ z > 0 のスプライト）
  const balloons = [];
  for (let i = 0; i < 7; i++) {
    balloons.push({ x: 150 + rng() * 720, y: 150 + rng() * 720, z: 70 + rng() * 90, variant: i % 4, phase: rng() * 6.28 });
  }

  console.log(`world generated in ${(performance.now() - t0).toFixed(0)} ms`);
  return { color, surface, trees, props, balloons, lake };
}

// ------------------------------------------------------------------
// 空ストリップ：一周 360° が横幅 SKY_W に対応する。下端が地平線
// ------------------------------------------------------------------
export function generateSky(seed = 11) {
  const W = SKY_W, H = SKY_H;
  const rng = mulberry32(seed);
  const data = new Uint32Array(W * H);
  const nCloud = new Fbm(rng, 8, 5, 2);
  const nMount = new Fbm(rng, 10, 5, 1);
  const nRidge = new Fbm(rng, 18, 4, 1);
  const nHill = new Fbm(rng, 24, 4, 1);
  const nTrees = new TileNoise(rng, 512, 1);

  const top = [38, 104, 210], mid = [96, 160, 232], low = HAZE;
  const sunX = SUN_SKY_X, sunY = 172;

  // 列ごとの山の高さ（下端からの px）
  const far = new Float32Array(W), near = new Float32Array(W), treeline = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const u = x / W;
    const m = nMount.sample(u, 0.3);
    const ridge = 1 - Math.abs(2 * nRidge.sample(u, 0.5) - 1); // 稜線っぽい尖り
    far[x] = 14 + Math.pow(m, 2) * 55 + Math.pow(ridge, 3) * 30;
    near[x] = 11 + nHill.sample(u, 0.7) * 22;
    treeline[x] = 6 + nTrees.sample(u, 0.5) * 5 + (Math.sin(x * 0.9) * 0.5 + 0.5) * 2;
  }

  for (let y = 0; y < H; y++) {
    const fromBottom = H - 1 - y;
    for (let x = 0; x < W; x++) {
      const v = y / H;
      // 空のグラデーション（上ほど濃い青）
      let c = v < 0.6 ? mix3(top, mid, v / 0.6) : mix3(mid, low, ((v - 0.6) / 0.4) ** 1.5);
      // 太陽とその光輪（横方向は周期的に）
      let dx = x - sunX;
      if (dx > W / 2) dx -= W; if (dx < -W / 2) dx += W;
      const ds = Math.hypot(dx, (y - sunY) * 1.0);
      if (ds < 120) c = mix3(c, [255, 244, 214], clamp(1 - ds / 120, 0, 1) ** 2 * 0.7);
      if (ds < 10) c = mix3([255, 252, 236], c, ds / 10 > 0.8 ? (ds / 10 - 0.8) * 5 : 0);
      // 雲：fbm をしきい値で切り、上側を明るく
      const cu = x / W, cv = y / H;
      const cn = nCloud.sample(cu, cv * 0.9);
      const band = clamp(1 - Math.abs(v - 0.6) / 0.3, 0, 1);
      const cloud = clamp((cn - 0.52) * 7, 0, 1) * band;
      if (cloud > 0) {
        const shadeC = nCloud.sample(cu, (y + 6) / H * 0.9) > cn ? 0.85 : 1.0;
        c = mix3(c, [255 * shadeC, 255 * shadeC, 255 * shadeC * 0.99], cloud * 0.92);
      }
      // 遠景の山並み（青紫、霞で下ほど薄く）＋雪
      if (fromBottom < far[x]) {
        const h = far[x];
        const rel = fromBottom / h;
        let mc = mix3([96, 112, 162], [132, 148, 190], rel);
        if (h > 52 && fromBottom > h - (h - 52) * 0.8 - 3 - nRidge.sample(x / W, 0.9) * 4) mc = mix3([238, 242, 250], [200, 210, 235], clamp(-(far[(x + 1) % W] - far[(x - 1 + W) % W]) * 0.3, 0, 1));
        // 斜面の陰影：左右の高さの差で
        const slope = far[(x + 1) % W] - far[(x - 1 + W) % W];
        mc = mix3(mc, [70, 80, 130], clamp(-slope * 0.15, 0, 0.35));
        c = mix3(mc, HAZE, clamp(1 - rel, 0, 1) * 0.55);
      }
      // 近景の丘（緑）
      if (fromBottom < near[x]) {
        const rel = fromBottom / near[x];
        c = mix3([62, 118, 84], [96, 148, 96], rel);
        c = mix3(c, HAZE, 0.25);
      }
      // 森のシルエット
      if (fromBottom < treeline[x]) c = mix3([34, 78, 52], HAZE, 0.2);
      data[y * W + x] = pack(c[0], c[1], c[2]);
    }
  }
  return { data, w: W, h: H };
}

// ------------------------------------------------------------------
// スプライト（キャンバスに直接描く）
// ------------------------------------------------------------------
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function drawPine(size) {
  const c = canvas(48, 96), g = c.getContext('2d');
  g.fillStyle = '#5a3a22'; g.fillRect(21, 78, 6, 18);
  g.fillStyle = '#3e2615'; g.fillRect(25, 78, 2, 18);
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const yTop = 4 + i * 14, yBot = yTop + 30;
    const half = 8 + i * 3.6;
    const grad = g.createLinearGradient(24 - half, 0, 24 + half, 0);
    grad.addColorStop(0, '#2f7a3c'); grad.addColorStop(0.45, '#3f9a48'); grad.addColorStop(1, '#1d4f2a');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(24, yTop); g.lineTo(24 + half, yBot); g.lineTo(24 - half, yBot); g.closePath(); g.fill();
    g.fillStyle = 'rgba(10,40,20,0.35)';
    g.beginPath(); g.moveTo(24 - half, yBot); g.lineTo(24 + half, yBot); g.lineTo(24 + half * 0.6, yBot - 4); g.lineTo(24 - half * 0.6, yBot - 4); g.fill();
  }
  // ハイライト
  g.fillStyle = 'rgba(200,255,170,0.25)';
  g.beginPath(); g.moveTo(24, 4); g.lineTo(18, 30); g.lineTo(22, 30); g.fill();
  return c;
}

function drawOak(rng) {
  const c = canvas(64, 80), g = c.getContext('2d');
  g.fillStyle = '#6b4526'; g.fillRect(28, 50, 8, 30);
  g.fillStyle = '#4a2e18'; g.fillRect(32, 50, 4, 30);
  const blobs = [];
  for (let i = 0; i < 16; i++) blobs.push([14 + rng() * 36, 12 + rng() * 34, 9 + rng() * 9]);
  blobs.sort((a, b) => a[1] - b[1]);
  for (const [x, y, r] of blobs) {
    const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 1, x, y, r);
    grad.addColorStop(0, '#8fd45e'); grad.addColorStop(0.55, '#4e9e38'); grad.addColorStop(1, '#2a6428');
    g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return c;
}

function drawBush(rng) {
  const c = canvas(40, 26), g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const x = 8 + rng() * 24, y = 10 + rng() * 8, r = 6 + rng() * 5;
    const grad = g.createRadialGradient(x - 2, y - 3, 1, x, y, r);
    grad.addColorStop(0, '#9ad86a'); grad.addColorStop(1, '#2f6e2c');
    g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // 小さな花
  for (let i = 0; i < 5; i++) {
    g.fillStyle = ['#ff8fb8', '#fff', '#ffd84a'][i % 3];
    g.fillRect(6 + rng() * 28, 6 + rng() * 12, 2, 2);
  }
  return c;
}

function drawRock(variant) {
  const c = canvas(36, 24), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 36, 24);
  grad.addColorStop(0, '#c9c6c0'); grad.addColorStop(0.5, '#8e8b86'); grad.addColorStop(1, '#5c5a57');
  g.fillStyle = grad;
  g.beginPath();
  const pts = [[2, 24], [5, 12 - variant], [12, 5], [22, 3 + variant], [31, 9], [35, 24]];
  g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.beginPath(); g.moveTo(12, 5); g.lineTo(22, 3 + variant); g.lineTo(16, 12); g.fill();
  g.fillStyle = '#6a8f3c'; g.fillRect(0, 21, 36, 3);
  return c;
}

const FLAG_COLORS = ['#e8433a', '#2f7de1', '#f5c518', '#22b07d'];

function drawFlag(variant) {
  const c = canvas(28, 72), g = c.getContext('2d');
  g.fillStyle = '#dcdcdc'; g.fillRect(3, 2, 3, 70);
  g.fillStyle = '#8a8a8a'; g.fillRect(5, 2, 1, 70);
  g.fillStyle = FLAG_COLORS[variant];
  g.beginPath(); g.moveTo(6, 4); g.quadraticCurveTo(16, 2, 27, 8); g.lineTo(27, 26); g.quadraticCurveTo(16, 20, 6, 24); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(6, 10, 21, 3);
  return c;
}

function drawSign(variant) {
  const c = canvas(84, 52), g = c.getContext('2d');
  g.fillStyle = '#555'; g.fillRect(10, 30, 4, 22); g.fillRect(70, 30, 4, 22);
  const colors = [['#1d3f8f', '#ffd23f'], ['#c62f2f', '#ffffff'], ['#1f7a4f', '#e9ffef'], ['#222', '#ff7a1a']][variant];
  g.fillStyle = '#fff'; g.fillRect(0, 0, 84, 34);
  g.fillStyle = colors[0]; g.fillRect(2, 2, 80, 30);
  g.fillStyle = colors[1];
  g.font = 'bold 19px "Arial Black", "Trebuchet MS", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(['MODE 7', '3D?', 'SCAN', 'HDMA'][variant], 42, 18);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(2, 2, 80, 8);
  return c;
}

function drawGate(variant) {
  const c = canvas(24, 110), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 24, 0);
  grad.addColorStop(0, '#9aa0aa'); grad.addColorStop(0.5, '#eef1f5'); grad.addColorStop(1, '#6b707a');
  g.fillStyle = grad; g.fillRect(6, 0, 12, 110);
  // チェッカー
  for (let y = 0; y < 10; y++) for (let x = 0; x < 2; x++) {
    g.fillStyle = (x + y) & 1 ? '#111' : '#fff'; g.fillRect(6 + x * 6, 4 + y * 6, 6, 6);
  }
  g.fillStyle = variant ? '#e8433a' : '#2f7de1'; g.fillRect(4, 70, 16, 8);
  return c;
}

function drawBalloon(variant) {
  const c = canvas(56, 80), g = c.getContext('2d');
  const cols = [['#ff5a5f', '#ffd166'], ['#3a86ff', '#ffffff'], ['#8338ec', '#ffbe0b'], ['#06d6a0', '#ef476f']][variant];
  g.save();
  g.beginPath(); g.ellipse(28, 26, 24, 26, 0, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 8; i++) {
    g.fillStyle = cols[i & 1];
    g.fillRect(4 + i * 6, 0, 6, 60);
  }
  const grad = g.createRadialGradient(18, 14, 2, 28, 26, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.45)'); grad.addColorStop(0.5, 'rgba(255,255,255,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = grad; g.fillRect(0, 0, 56, 60);
  g.restore();
  g.fillStyle = cols[0];
  g.beginPath(); g.moveTo(10, 40); g.lineTo(46, 40); g.lineTo(33, 58); g.lineTo(23, 58); g.fill();
  g.strokeStyle = '#5a4030'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(23, 58); g.lineTo(24, 68); g.moveTo(33, 58); g.lineTo(32, 68); g.stroke();
  g.fillStyle = '#8b5a2b'; g.fillRect(22, 67, 12, 10);
  g.fillStyle = '#5e3a1a'; g.fillRect(22, 74, 12, 3);
  return c;
}

// ホバーカート（後ろ姿）。どの角度から見ても破綻しにくい丸いデザイン
export const KART_COLORS = ['#ff4d4d', '#ffcc00', '#3d9bff', '#3ddc84', '#c66bff', '#ff8c3a'];

function drawKart(color) {
  const c = canvas(64, 44), g = c.getContext('2d');
  // サイドポッド
  for (const x of [8, 56]) {
    const grad = g.createLinearGradient(x - 8, 0, x + 8, 0);
    grad.addColorStop(0, '#333'); grad.addColorStop(0.5, '#777'); grad.addColorStop(1, '#222');
    g.fillStyle = grad; g.beginPath(); g.ellipse(x, 30, 8, 9, 0, 0, Math.PI * 2); g.fill();
  }
  // ボディ
  const body = g.createLinearGradient(0, 12, 0, 40);
  body.addColorStop(0, '#ffffff'); body.addColorStop(0.25, color); body.addColorStop(1, shadeHex(color, -0.45));
  g.fillStyle = body; g.beginPath(); g.ellipse(32, 28, 26, 13, 0, 0, Math.PI * 2); g.fill();
  // キャノピー
  const dome = g.createRadialGradient(28, 12, 1, 32, 17, 13);
  dome.addColorStop(0, '#e9fbff'); dome.addColorStop(0.5, '#59b7e8'); dome.addColorStop(1, '#1a3d66');
  g.fillStyle = dome; g.beginPath(); g.ellipse(32, 18, 12, 10, 0, Math.PI, 0); g.fill();
  // ヘルメット
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 15, 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = color; g.fillRect(27, 14, 10, 2);
  // スラスター（青白い炎）
  for (const x of [22, 42]) {
    const glow = g.createRadialGradient(x, 36, 0, x, 36, 7);
    glow.addColorStop(0, '#ffffff'); glow.addColorStop(0.4, '#7fe7ff'); glow.addColorStop(1, 'rgba(60,160,255,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(x, 36, 7, 0, Math.PI * 2); g.fill();
  }
  // テールランプ
  g.fillStyle = '#ff2a2a'; g.fillRect(12, 25, 5, 3); g.fillRect(47, 25, 5, 3);
  return c;
}

function shadeHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => clamp(Math.round(v + (amt < 0 ? v * amt : (255 - v) * amt)), 0, 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// 霞の段階ごとに色を被せたバリエーションを事前計算（実行時の色変換を避ける）
export const HAZE_STEPS = 8;
function hazeVariants(src) {
  const out = [];
  for (let i = 0; i <= HAZE_STEPS; i++) {
    const c = canvas(src.width, src.height), g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = `rgba(${HAZE[0]},${HAZE[1]},${HAZE[2]},${i / HAZE_STEPS})`;
    g.fillRect(0, 0, c.width, c.height);
    out.push(c);
  }
  return out;
}

// world.trees などの kind に対応する、高さ（マップpx）と画像のセット
export function generateSprites(seed = 3) {
  const rng = mulberry32(seed);
  const defs = {
    pine: { imgs: [drawPine(), drawPine()], tall: 42 },
    oak: { imgs: [drawOak(rng), drawOak(rng), drawOak(rng)], tall: 34 },
    bush: { imgs: [drawBush(rng), drawBush(rng)], tall: 8 },
    rock: { imgs: [0, 1, 2].map(drawRock), tall: 7 },
    flag: { imgs: [0, 1, 2, 3].map(drawFlag), tall: 24 },
    sign: { imgs: [0, 1, 2, 3].map(drawSign), tall: 16 },
    gate: { imgs: [0, 1].map(drawGate), tall: 40 },
    balloon: { imgs: [0, 1, 2, 3].map(drawBalloon), tall: 30 },
    kart: { imgs: KART_COLORS.map(drawKart), tall: 9 },
  };
  for (const k in defs) defs[k].hazed = defs[k].imgs.map(hazeVariants);
  return defs;
}
