// エントリポイント：ワールド生成・ゲームループ・入力・スプライト描画・デバッグ表示・UI
import { Track } from './track.js';
import {
  MAP_SIZE, ROAD_HALF, SURF, HAZE, SKY_W, SKY_H,
  generateWorld, generateSky, generateSprites, mulberry32,
} from './textures.js';
import { Mode7Renderer, MIP_LEVELS } from './mode7.js';
import { I18N } from './i18n.js';

const params = new URLSearchParams(location.search);
const N = MAP_SIZE;
const DEG = Math.PI / 180;

// ------------------------------------------------------------------
// 設定（UI と URL パラメータから変更可能）
// ------------------------------------------------------------------
const settings = {
  res: Number(params.get('res') || 480),
  pitch: Number(params.get('pitch') ?? 6),     // 度
  height: Number(params.get('height') ?? 24),  // マップpx
  fov: Number(params.get('fov') ?? 77),        // 横方向の画角（度）
  camDist: Number(params.get('dist') ?? 42),
  haze: true, mist: true, mips: true, mipTint: false,
  guides: false, minimap: true, sprites: true,
  hazeNear: 220, hazeScale: 640, skyCut: 6, mistRows: 9,
};
const debug = (params.get('debug') || '').split(',').filter(Boolean);
for (const d of debug) {
  if (d === 'nohaze') settings.haze = false;
  if (d === 'nomist') settings.mist = false;
  if (d === 'nomip') settings.mips = false;
  if (d === 'mip') settings.mipTint = true;
  if (d === 'guides') settings.guides = true;
  if (d === 'nominimap') settings.minimap = false;
  if (d === 'nosprites') settings.sprites = false;
}
let lang = params.get('lang') || ((navigator.language || 'ja').startsWith('ja') ? 'ja' : 'en');

// ------------------------------------------------------------------
// DOM
// ------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const view = $('view'), overlay = $('overlay'), minimap = $('minimap');
const vctx = view.getContext('2d');
const octx = overlay.getContext('2d');
const mctx = minimap.getContext('2d');
if (params.get('ui') === '0') document.body.classList.add('bare');
if (debug.includes('nohud')) document.body.classList.add('nohud');

// ------------------------------------------------------------------
// 生成
// ------------------------------------------------------------------
const loading = $('loading');
await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const track = new Track();
const world = generateWorld(track);
const sky = generateSky();
const sprites = generateSprites();
const renderer = new Mode7Renderer(world.color, N, sky);
loading.remove();
window.__m7 = { renderer, settings, world, track };

if (params.get('view') === 'textures') {
  showTextures();
} else {
  startGame();
}

// ------------------------------------------------------------------
// ゲーム
// ------------------------------------------------------------------
function startGame() {
  const rng = mulberry32(99);
  const startS = track.wrapS(Number(params.get('s') || 0) * track.length - 40);
  const p0 = track.sample(startS);
  const player = {
    x: p0.x, y: p0.y, heading: Math.atan2(p0.ty, p0.tx), speed: 0, steer: 0,
    hint: -1, s: startS, lap: 0, lapStart: 0, best: null, auto: params.get('auto') !== '0',
    progress: startS,
  };
  const camera = { x: 0, y: 0, heading: player.heading };
  const rivals = [];
  for (let i = 0; i < 5; i++) {
    rivals.push({
      s: startS + 50 + i * 38, lane: (i % 2 ? 1 : -1) * (6 + rng() * 10),
      speed: 150 + rng() * 45, color: i + 1, wob: rng() * 6.28, x: 0, y: 0, heading: 0,
    });
  }
  const particles = [];
  const keys = new Set();
  let simTime = 0;
  let paused = params.has('pause');

  // ---- 入力 ----
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) player.auto = false;
    if (k === 'p') player.auto = !player.auto;
    if (k === 'm') toggle('mipTint');
    if (k === 'h') toggle('haze');
    if (k === 'g') toggle('guides');
    if (k === 'n') toggle('mips');
    keys.add(k);
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  // タッチ：画面の左右を押すとハンドル、押している間はアクセル
  const stage = $('stage');
  const touches = new Map();
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    player.auto = false;
    touches.set(e.pointerId, e.clientX);
  });
  stage.addEventListener('pointermove', (e) => touches.has(e.pointerId) && touches.set(e.pointerId, e.clientX));
  const endTouch = (e) => touches.delete(e.pointerId);
  stage.addEventListener('pointerup', endTouch);
  stage.addEventListener('pointercancel', endTouch);

  function readControls() {
    let steer = 0, throttle = 0, brake = 0;
    if (keys.has('arrowleft') || keys.has('a')) steer -= 1;
    if (keys.has('arrowright') || keys.has('d')) steer += 1;
    if (keys.has('arrowup') || keys.has('w')) throttle = 1;
    if (keys.has('arrowdown') || keys.has('s') || keys.has(' ')) brake = 1;
    if (touches.size) {
      const r = stage.getBoundingClientRect();
      throttle = 1;
      for (const x of touches.values()) steer += x < r.left + r.width / 2 ? -1 : 1;
      steer = Math.max(-1, Math.min(1, steer));
    }
    return { steer, throttle, brake };
  }

  // オートパイロット：中心線の少し先を狙ってハンドルを切る
  function autopilot() {
    const target = track.sample(player.s + 75);
    const want = Math.atan2(target.y - player.y, target.x - player.x);
    let diff = want - player.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    return { steer: Math.max(-1, Math.min(1, diff * 3.2)), throttle: 1, brake: Math.abs(diff) > 0.5 && player.speed > 140 ? 1 : 0 };
  }

  function surfaceAt(x, y) {
    return world.surface[(Math.floor(y) & (N - 1)) * N + (Math.floor(x) & (N - 1))];
  }

  // ---- 固定ステップの物理 ----
  const DT = 1 / 60;
  function step() {
    simTime += DT;
    const ctl = player.auto ? autopilot() : readControls();
    const surf = surfaceAt(player.x, player.y);
    const maxSpeed = { [SURF.ROAD]: 230, [SURF.CURB]: 200, [SURF.SAND]: 90, [SURF.GRASS]: 120, [SURF.WATER]: 70, [SURF.SHORE]: 100 }[surf];
    player.speed += ctl.throttle * 170 * DT - ctl.brake * 320 * DT;
    if (player.speed > maxSpeed) player.speed -= (player.speed - maxSpeed) * 2.5 * DT;
    player.speed -= player.speed * 0.25 * DT * (1 - ctl.throttle);
    player.speed = Math.max(0, player.speed);
    player.steer += (ctl.steer - player.steer) * Math.min(1, 10 * DT);
    const grip = Math.min(1, player.speed / 70);
    player.heading += player.steer * 2.3 * grip * DT;
    player.x += Math.cos(player.heading) * player.speed * DT;
    player.y += Math.sin(player.heading) * player.speed * DT;
    player.x = ((player.x % N) + N) % N;
    player.y = ((player.y % N) + N) % N;

    // 周回判定（弧長の進み具合を積算）
    player.hint = track.nearestIndex(player.x, player.y, player.hint);
    const s = player.hint * track.spacing;
    let ds = s - player.s;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    player.progress += ds;
    player.s = s;
    if (player.progress >= track.length) {
      player.progress -= track.length;
      if (player.lap > 0) {
        const t = simTime - player.lapStart;
        player.best = player.best ? Math.min(player.best, t) : t;
      }
      player.lap++;
      player.lapStart = simTime;
    }

    // ライバル：中心線＋横オフセットに沿って走るだけ
    for (const r of rivals) {
      r.s += r.speed * DT;
      const p = track.sample(r.s);
      const off = r.lane + Math.sin(simTime * 0.7 + r.wob) * 6;
      r.x = p.x - p.ty * off; r.y = p.y + p.tx * off;
      r.heading = Math.atan2(p.ty, p.tx);
    }

    // スラスターの粒子（世界空間に置くビルボード）
    if (player.speed > 20) {
      for (let i = 0; i < 2; i++) {
        const back = -6, side = (i ? 1 : -1) * 3;
        particles.push({
          x: player.x + Math.cos(player.heading) * back - Math.sin(player.heading) * side,
          y: player.y + Math.sin(player.heading) * back + Math.cos(player.heading) * side,
          z: 1.5, life: 0.45, max: 0.45, splash: surf === SURF.WATER || surf === SURF.SAND,
        });
      }
    }
    for (const p of particles) { p.life -= DT; p.z += DT * (p.splash ? 10 : 3); }
    while (particles.length && particles[0].life <= 0) particles.shift();

    // カメラ：プレイヤーの後方に置き、向きは少し遅れて追従（旋回の気持ちよさ）
    let dh = player.heading - camera.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    camera.heading += dh * Math.min(1, 6 * DT);
  }

  // URL ?sim=N：決まったフレーム数だけ進めてから描く（README 用の撮影に使用）
  const simFrames = Number(params.get('sim') || 0);
  for (let i = 0; i < simFrames; i++) step();

  // ---- 描画 ----
  let last = performance.now(), acc = 0, fpsT = 0, fpsN = 0, fps = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused) {
      acc += dt;
      while (acc >= DT) { step(); acc -= DT; }
    }
    draw();
    fpsN++; fpsT += dt;
    if (fpsT > 0.5) { fps = fpsN / fpsT; fpsN = 0; fpsT = 0; }
    updateHud();
    requestAnimationFrame(frame);
  }

  function currentCamera() {
    const W = settings.res, H = Math.round(W * 9 / 16);
    if (renderer.W !== W) {
      renderer.setResolution(W, H);
      view.width = W; view.height = H;
    }
    const focal = (W / 2) / Math.tan((settings.fov * DEG) / 2);
    camera.x = player.x - Math.cos(camera.heading) * settings.camDist;
    camera.y = player.y - Math.sin(camera.heading) * settings.camDist;
    return { x: camera.x, y: camera.y, heading: camera.heading, height: settings.height, pitch: settings.pitch * DEG, focal };
  }

  function draw() {
    const cam = currentCamera();
    renderer.setCamera(cam);
    renderer.render(settings);
    vctx.putImageData(renderer.image, 0, 0);
    if (settings.sprites) drawSprites(cam);
    drawOverlay(cam);
    minimap.style.display = settings.minimap ? '' : 'none';
    if (settings.minimap) drawMinimap(cam);
  }

  // スプライト：投影 → 奥から手前へソート → 霞バリエーションを選んで描く
  function drawSprites(cam) {
    const list = [];
    const shadows = [];
    const W = renderer.W, H = renderer.H;
    const add = (x, y, z, def, img, extra = {}) => {
      // 床は無限に繰り返すので、スプライトもカメラに一番近い「複製」を使う
      let dx = x - cam.x, dy = y - cam.y;
      dx -= Math.round(dx / N) * N; dy -= Math.round(dy / N) * N;
      const wx = cam.x + dx, wy = cam.y + dy;
      const p = renderer.project(wx, wy, z);
      if (!p || p.dist > 1400) return;
      // カメラの目の前にある物は画面を覆ってしまうので描かない（自機は除く）
      if (p.depth < 10 && !extra.player) return;
      const src = def.imgs[img];
      if (!src) { list.push({ p, ...extra }); return; }
      let scale = (def.tall * cam.focal) / p.depth / src.height;
      const maxScale = (H * 1.3) / src.height;
      if (scale > maxScale) scale = maxScale;
      const w = src.width * scale, h = src.height * scale;
      if (p.x + w / 2 < 0 || p.x - w / 2 > W || p.y - h > H || p.y < -h * 0.2 - 400) return;
      list.push({ p, w, h, def, img, haze: renderer.hazeFor(p.dist, settings), ...extra });
      if (extra.shadow) {
        const g = renderer.project(wx, wy, 0);
        if (g) shadows.push({ g, r: (extra.shadow * cam.focal) / g.depth, ratio: Math.min(1, Math.max(0.18, cam.height / g.dist + Math.sin(cam.pitch))) });
      }
    };

    for (let i = 0; i < world.trees.length; i++) {
      const t = world.trees[i];
      const def = sprites[t.kind];
      add(t.x, t.y, 0, { ...def, tall: def.tall * t.size }, i % def.imgs.length);
    }
    for (const pr of world.props) add(pr.x, pr.y, 0, sprites[pr.kind], pr.variant % sprites[pr.kind].imgs.length);
    for (const b of world.balloons) {
      const z = b.z + Math.sin(performance.now() / 1300 + b.phase) * 5;
      add(b.x, b.y, z, sprites.balloon, b.variant, { shadow: 7 });
    }
    for (const r of rivals) add(r.x, r.y, 1.2, sprites.kart, r.color, { shadow: 6 });
    for (const pa of particles) {
      const a = pa.life / pa.max;
      add(pa.x, pa.y, pa.z, { imgs: [null], tall: 2.5 * (1.6 - a) }, 0, { particle: a, splash: pa.splash });
    }
    add(player.x, player.y, 1.2, sprites.kart, 0, { shadow: 6.5, player: true });

    // 影は先に全部
    vctx.save();
    vctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (const s of shadows) {
      vctx.beginPath();
      vctx.ellipse(s.g.x, s.g.y, s.r, s.r * s.ratio, 0, 0, Math.PI * 2);
      vctx.fill();
    }
    vctx.restore();

    list.sort((a, b) => b.p.depth - a.p.depth);
    vctx.imageSmoothingEnabled = true;
    vctx.imageSmoothingQuality = 'high';
    for (const s of list) {
      if (s.particle !== undefined) {
        const r = Math.max(0.6, (1.4 * (1.6 - s.particle) * renderer.cam.focal) / s.p.depth);
        vctx.fillStyle = s.splash ? `rgba(230,240,255,${s.particle * 0.8})` : `rgba(140,230,255,${s.particle * 0.7})`;
        vctx.beginPath(); vctx.arc(s.p.x, s.p.y - r, r, 0, Math.PI * 2); vctx.fill();
        continue;
      }
      const img = s.def.hazed[s.img][s.haze];
      if (s.player) {
        // 記事どおり：カメラはロールさせず、自機スプライトだけ傾ける
        vctx.save();
        vctx.translate(s.p.x, s.p.y - s.h / 2);
        vctx.rotate(player.steer * 0.18);
        vctx.drawImage(img, -s.w / 2, -s.h / 2, s.w, s.h);
        vctx.restore();
      } else {
        vctx.drawImage(img, Math.round(s.p.x - s.w / 2), Math.round(s.p.y - s.h), Math.round(s.w), Math.round(s.h));
      }
    }
  }

  // 走査線ガイド：地平線、行ごとの縮尺 t・距離 d・ミップレベル
  function drawOverlay(cam) {
    const r = overlay.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    const OW = Math.round(r.width * dpr), OH = Math.round(r.height * dpr);
    if (overlay.width !== OW || overlay.height !== OH) { overlay.width = OW; overlay.height = OH; }
    octx.clearRect(0, 0, OW, OH);
    if (!settings.guides) return;
    const sx = OW / renderer.W, sy = OH / renderer.H;
    const colors = ['#ff5a5a', '#ffdc3c', '#50dc78', '#5a96ff'];
    // 左端の帯：ミップレベル
    for (let y = 0; y < renderer.H; y++) {
      const l = renderer.rowLevel[y];
      if (l < 0) continue;
      octx.fillStyle = colors[l];
      octx.fillRect(0, y * sy, 8 * dpr, sy + 0.5);
    }
    // 地平線
    const hy = renderer.horizon * sy;
    if (hy > 0 && hy < OH) {
      octx.strokeStyle = '#ffe066'; octx.lineWidth = 2 * dpr; octx.setLineDash([8 * dpr, 6 * dpr]);
      octx.beginPath(); octx.moveTo(0, hy); octx.lineTo(OW, hy); octx.stroke(); octx.setLineDash([]);
      label(`horizon y = ${renderer.horizon.toFixed(1)}`, 14 * dpr, hy - 8 * dpr, '#ffe066');
    }
    // 代表的な行
    octx.font = `${11 * dpr}px ui-monospace, Menlo, monospace`;
    const firstFloor = Math.max(0, Math.ceil(renderer.horizon));
    const rows = [];
    for (let i = 1; i <= 6; i++) {
      const y = Math.round(firstFloor + (renderer.H - firstFloor) * (1 - Math.pow(1 - i / 7, 1.0)) * (i === 1 ? 0.15 : 1));
      if (y >= 0 && y < renderer.H && renderer.rowLevel[y] >= 0) rows.push(y);
    }
    for (const y of rows) {
      const yy = (y + 0.5) * sy;
      octx.strokeStyle = 'rgba(255,255,255,0.75)'; octx.lineWidth = 1 * dpr;
      octx.beginPath(); octx.moveTo(10 * dpr, yy); octx.lineTo(OW, yy); octx.stroke();
      const txt = `row ${y}  t=${renderer.rowT[y].toFixed(3)}  d=${renderer.rowD[y].toFixed(0)}  L${renderer.rowLevel[y]}  haze=${renderer.rowHaze[y].toFixed(2)}`;
      label(txt, 18 * dpr, yy - 4 * dpr, colors[renderer.rowLevel[y]]);
    }
    function label(t, x, y, col) {
      octx.font = `${11 * dpr}px ui-monospace, Menlo, monospace`;
      const w = octx.measureText(t).width;
      octx.fillStyle = 'rgba(0,0,0,0.6)';
      octx.fillRect(x - 4 * dpr, y - 12 * dpr, w + 8 * dpr, 16 * dpr);
      octx.fillStyle = col; octx.fillText(t, x, y);
    }
  }

  // ミニマップ：地面テクスチャ全体と、いま画面に写っている床の範囲（台形）
  const mapImg = document.createElement('canvas');
  {
    const L = 2, size = N >> L;
    mapImg.width = size; mapImg.height = size;
    const id = new ImageData(size, size);
    new Uint32Array(id.data.buffer).set(renderer.mips[L]);
    mapImg.getContext('2d').putImageData(id, 0, 0);
  }
  function drawMinimap(cam) {
    const S = minimap.width;
    const k = S / N;
    mctx.imageSmoothingEnabled = true;
    mctx.drawImage(mapImg, 0, 0, S, S);
    // 床の見えている範囲：各行の左端と右端（距離 1400 まで）
    const left = [], right = [];
    for (let y = renderer.H - 1; y >= 0; y--) {
      if (renderer.rowLevel[y] < 0 || renderer.rowD[y] > 650) continue;
      const x0 = renderer.rowStart[y * 2], y0 = renderer.rowStart[y * 2 + 1];
      const stx = renderer.rowStep[y * 2], sty = renderer.rowStep[y * 2 + 1];
      left.push([x0, y0]);
      right.push([x0 + stx * renderer.W, y0 + sty * renderer.W]);
    }
    if (left.length) {
      // 床が繰り返すので、カメラが写る位置にずらして描く
      const ox = cam.x - (((cam.x % N) + N) % N), oy = cam.y - (((cam.y % N) + N) % N);
      for (const [tx, ty] of [[0, 0], [-N, 0], [N, 0], [0, -N], [0, N]]) {
        mctx.beginPath();
        for (const [x, y] of left) mctx.lineTo((x - ox + tx) * k, (y - oy + ty) * k);
        for (const [x, y] of right.reverse()) mctx.lineTo((x - ox + tx) * k, (y - oy + ty) * k);
        right.reverse();
        mctx.closePath();
        mctx.fillStyle = 'rgba(255,240,120,0.22)'; mctx.fill();
        mctx.strokeStyle = 'rgba(255,240,120,0.9)'; mctx.lineWidth = 1.2; mctx.stroke();
      }
      // 走査線の例（数本）
      mctx.strokeStyle = 'rgba(255,120,120,0.9)';
      for (let i = 0; i < left.length; i += Math.max(1, Math.floor(left.length / 6))) {
        const ox2 = cam.x - (((cam.x % N) + N) % N), oy2 = cam.y - (((cam.y % N) + N) % N);
        mctx.beginPath();
        mctx.moveTo((left[i][0] - ox2) * k, (left[i][1] - oy2) * k);
        mctx.lineTo((right[i][0] - ox2) * k, (right[i][1] - oy2) * k);
        mctx.stroke();
      }
    }
    const dot = (x, y, c, r) => { mctx.fillStyle = c; mctx.beginPath(); mctx.arc(x * k, y * k, r, 0, Math.PI * 2); mctx.fill(); };
    for (const r of rivals) dot(((r.x % N) + N) % N, ((r.y % N) + N) % N, '#fff', 2);
    const cx = ((cam.x % N) + N) % N, cy = ((cam.y % N) + N) % N;
    dot(cx, cy, '#111', 3.2); dot(cx, cy, '#ffe066', 2.2);
    dot(player.x, player.y, '#ff4d4d', 3);
  }

  function updateHud() {
    const T = I18N[lang];
    $('hud-speed').textContent = `${Math.round(player.speed * 0.6)} km/h`;
    $('hud-lap').textContent = `${T.lap} ${Math.max(1, player.lap)}`;
    const t = player.lap > 0 ? simTime - player.lapStart : simTime;
    $('hud-time').textContent = fmt(t) + (player.best ? `  ·  ${T.best} ${fmt(player.best)}` : '');
    $('hud-fps').textContent = `${fps.toFixed(0)} fps · ${renderer.W}×${renderer.H}`;
    $('hud-auto').style.display = player.auto ? '' : 'none';
  }
  const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

  // URL ?record=N&every=K：K ステップごとに N フレームを1枚のシートに並べる（GIF 作成用）
  if (params.has('record')) {
    const n = Number(params.get('record')), every = Number(params.get('every') || 3);
    const cols = Number(params.get('cols') || 8);
    draw();
    const tw = renderer.W, th = renderer.H;
    const sheet = document.createElement('canvas');
    sheet.width = tw * cols; sheet.height = th * Math.ceil(n / cols);
    const sg = sheet.getContext('2d');
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < every; k++) step();
      draw();
      const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
      sg.drawImage(view, x, y);
      if (settings.minimap) sg.drawImage(minimap, x + tw - 78, y + th - 78, 72, 72);
    }
    document.body.innerHTML = '';
    document.body.style.margin = '0';
    sheet.style.display = 'block';
    document.body.append(sheet);
    window.__ready = true;
    return;
  }

  $('btn-auto').addEventListener('click', () => { player.auto = !player.auto; });
  requestAnimationFrame(frame);
  if (paused) { draw(); updateHud(); }
  window.__ready = true;
}

// ------------------------------------------------------------------
// UI（スライダー・トグル・言語切替）
// ------------------------------------------------------------------
function toggle(key) {
  settings[key] = !settings[key];
  syncUi();
}

function syncUi() {
  for (const el of document.querySelectorAll('[data-toggle]')) el.checked = !!settings[el.dataset.toggle];
  for (const el of document.querySelectorAll('[data-range]')) {
    el.value = settings[el.dataset.range];
    const out = document.querySelector(`[data-out="${el.dataset.range}"]`);
    if (out) out.textContent = el.value;
  }
}

function applyLang() {
  const T = I18N[lang];
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.innerHTML = T[el.dataset.i18n] ?? el.dataset.i18n;
  $('btn-lang').textContent = lang === 'ja' ? 'English' : '日本語';
}

for (const el of document.querySelectorAll('[data-toggle]')) {
  el.addEventListener('change', () => { settings[el.dataset.toggle] = el.checked; });
}
for (const el of document.querySelectorAll('[data-range]')) {
  el.addEventListener('input', () => {
    settings[el.dataset.range] = Number(el.value);
    const out = document.querySelector(`[data-out="${el.dataset.range}"]`);
    if (out) out.textContent = el.value;
  });
}
$('btn-lang').addEventListener('click', () => { lang = lang === 'ja' ? 'en' : 'ja'; applyLang(); });
$('btn-reset').addEventListener('click', () => {
  Object.assign(settings, { pitch: 6, height: 24, fov: 77, camDist: 42, res: 480 });
  syncUi();
});
document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
  const p = { top: { pitch: 90, height: 260, camDist: 0 }, high: { pitch: 28, height: 90, camDist: 60 }, low: { pitch: 2, height: 10, camDist: 30 }, def: { pitch: 6, height: 24, camDist: 42 } }[b.dataset.preset];
  Object.assign(settings, p);
  syncUi();
}));
syncUi();
applyLang();

// ------------------------------------------------------------------
// テクスチャ一覧ページ（?view=textures）
// ------------------------------------------------------------------
function showTextures() {
  document.body.classList.add('textures');
  const root = $('texture-view');
  root.hidden = false;
  const toCanvas = (data, w, h, cssW) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const id = new ImageData(w, h);
    new Uint32Array(id.data.buffer).set(data);
    c.getContext('2d').putImageData(id, 0, 0);
    if (cssW) c.style.width = cssW + 'px';
    return c;
  };
  const section = (title, ...els) => {
    const s = document.createElement('section');
    const h = document.createElement('h3'); h.textContent = title; s.append(h);
    const row = document.createElement('div'); row.className = 'tex-row'; row.append(...els); s.append(row);
    root.append(s);
  };
  const fig = (el, cap) => {
    const f = document.createElement('figure'); const c = document.createElement('figcaption');
    c.textContent = cap; f.append(el, c); return f;
  };
  const what = params.get('part');
  if (!what || what === 'ground') section('Ground map 1024×1024 (procedural)', fig(toCanvas(renderer.mips[0], N, N, 512), 'level 0'));
  if (!what || what === 'mips') {
    section('Mip levels (2×2 box filter)', ...renderer.mips.map((m, i) => {
      const s = N >> i;
      const c = toCanvas(m, s, s, 256);
      c.style.imageRendering = 'pixelated';
      return fig(c, `L${i}: ${s}×${s}`);
    }));
  }
  if (!what || what === 'sky') section(`Sky strip ${SKY_W}×${SKY_H} (360°)`, fig(toCanvas(sky.data, SKY_W, SKY_H, 1024), 'x = heading · 2048 / 2π'));
  if (!what || what === 'sprites') {
    const els = [];
    for (const k of ['pine', 'oak', 'bush', 'rock', 'flag', 'sign', 'gate', 'balloon', 'kart']) {
      for (const img of sprites[k].imgs) {
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        c.getContext('2d').drawImage(img, 0, 0);
        c.style.height = img.height * 2 + 'px';
        c.style.imageRendering = 'pixelated';
        els.push(fig(c, k));
      }
    }
    section('Billboard sprites', ...els);
    const hz = [];
    sprites.oak.hazed[0].forEach((c, i) => {
      const cc = document.createElement('canvas'); cc.width = c.width; cc.height = c.height;
      cc.getContext('2d').drawImage(c, 0, 0); cc.style.height = c.height * 2 + 'px';
      hz.push(fig(cc, `haze ${i}/8`));
    });
    section('Pre-baked haze variants', ...hz);
  }
  window.__ready = true;
}
