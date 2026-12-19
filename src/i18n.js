// UI の文言（日本語 / 英語）
export const I18N = {
  ja: {
    title: 'Mode 7 レンダリング・ラボ',
    subtitle: '走査線ごとの射影で、平らな1枚の絵を3Dの地面に見せる',
    loading: 'ワールドを生成中…',
    lap: 'LAP', best: 'BEST',
    auto: 'AUTO', autoBtn: 'オートパイロット切替 (P)',
    controls: '操作',
    controlsBody: '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> / <kbd>WASD</kbd> で操縦（押すと手動に切替）<br><kbd>P</kbd> オートパイロット　<kbd>G</kbd> ガイド　<kbd>M</kbd> ミップ色分け　<kbd>N</kbd> ミップ無効　<kbd>H</kbd> 霞<br>スマホ：画面の左右をタッチ',
    camera: 'カメラ',
    pitch: '俯角 pitch（°）', height: '高さ height', fov: '画角 FOV（°）', dist: '自機との距離', res: '内部解像度（横）',
    presets: 'プリセット', pDef: '標準', pLow: '低空', pHigh: '高空', pTop: '真上 (90°)', reset: 'リセット',
    layers: '表示と技術トグル',
    tGuides: '走査線ガイド（行ごとの t・距離・ミップ）',
    tMipTint: 'ミップレベルを色分け',
    tMips: 'ミップマップ（オフでちらつく）',
    tHaze: '床の霞（指数フォグ）',
    tMist: '地平線の空ミスト',
    tSprites: 'ビルボードスプライト',
    tMinimap: 'ミニマップ（視野の台形）',
    how: 'しくみ（ざっくり）',
    howBody: `<ol>
      <li><b>行ごとに1回だけ計算</b>：画面の各行について、視線が地面に当たる距離から縮尺 <code>t = height / -dz</code> を出す。</li>
      <li><b>行の中は足し算だけ</b>：行の左端の世界座標と「右へ1px進む増分 <code>t·right</code>」が決まれば、あとはテクスチャを順に読むだけ。</li>
      <li><b>遠い行は縮小版を読む</b>：<code>log2(t)</code> でミップレベルを選び、ちらつきを防ぐ。</li>
      <li><b>霞で地平線を隠す</b>：床・空・スプライトを同じ霞色に寄せて継ぎ目を消す。</li>
      <li><b>スプライトも同じ式で投影</b>：奥から手前の順に描き、足元を床の点に合わせる。</li>
    </ol>`,
    readme: 'README・技術解説',
    texturesLink: '生成テクスチャを見る',
  },
  en: {
    title: 'Mode 7 Rendering Lab',
    subtitle: 'Per-scanline projection turns one flat image into a 3D ground plane',
    loading: 'Generating world…',
    lap: 'LAP', best: 'BEST',
    auto: 'AUTO', autoBtn: 'Toggle autopilot (P)',
    controls: 'Controls',
    controlsBody: '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> / <kbd>WASD</kbd> to drive (switches to manual)<br><kbd>P</kbd> autopilot　<kbd>G</kbd> guides　<kbd>M</kbd> mip tint　<kbd>N</kbd> mips off　<kbd>H</kbd> haze<br>Mobile: touch left / right half',
    camera: 'Camera',
    pitch: 'Pitch (°)', height: 'Height', fov: 'FOV (°)', dist: 'Chase distance', res: 'Internal width',
    presets: 'Presets', pDef: 'Default', pLow: 'Low', pHigh: 'High', pTop: 'Top-down (90°)', reset: 'Reset',
    layers: 'Layers & techniques',
    tGuides: 'Scanline guides (t, distance, mip per row)',
    tMipTint: 'Tint by mip level',
    tMips: 'Mipmaps (off = shimmer)',
    tHaze: 'Floor haze (exponential fog)',
    tMist: 'Sky mist at horizon',
    tSprites: 'Billboard sprites',
    tMinimap: 'Minimap (view footprint)',
    how: 'How it works (short)',
    howBody: `<ol>
      <li><b>One calculation per row</b>: for each screen row, find where the view ray hits the ground and get the scale <code>t = height / -dz</code>.</li>
      <li><b>Only additions inside a row</b>: once the row's start point and per-pixel step <code>t·right</code> are known, just walk the texture.</li>
      <li><b>Far rows read smaller copies</b>: pick a mip level with <code>log2(t)</code> to stop shimmer.</li>
      <li><b>Haze hides the horizon</b>: floor, sky and sprites fade to the same color, so there is no seam.</li>
      <li><b>Sprites use the same projection</b>: drawn far to near, feet pinned to the floor point.</li>
    </ol>`,
    readme: 'README / write-up',
    texturesLink: 'View generated textures',
  },
};
