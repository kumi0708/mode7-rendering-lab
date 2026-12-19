#!/usr/bin/env python3
"""README 用の画像を全部作り直すスクリプト。

前提: リポジトリ直下で `python3 -m http.server 8777` を起動しておく。
ヘッドレス Chrome で URL パラメータ付きのページを撮影し、Pillow で比較画像・GIF に加工する。
"""
import os
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "images")
TMP = os.path.join(OUT, "_tmp")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
os.makedirs(TMP, exist_ok=True)

FONT_PATHS = ["/System/Library/Fonts/Menlo.ttc", "/System/Library/Fonts/Helvetica.ttc"]
FONT = next((p for p in FONT_PATHS if os.path.exists(p)), None)


def font(size):
    return ImageFont.truetype(FONT, size) if FONT else ImageFont.load_default()


def shot(query, name, w=960, h=540):
    # 生成が終わる前に撮れてしまうことがあるので、ほぼ真っ黒ならやり直す
    for budget in (8000, 15000, 25000, 40000):
        img = _shot(query, name, w, h, budget)
        small = img.resize((32, 18)).convert("L")
        if sum(small.getdata()) / (32 * 18) > 30 and _ready(img):
            return img
    return img


def _ready(img):
    # 「…」だけのローディング画面かどうか：中央が黒一色なら未完成
    c = img.crop((img.width // 4, img.height // 4, img.width * 3 // 4, img.height * 3 // 4)).convert("L")
    return max(c.getdata()) - min(c.getdata()) > 40


def _shot(query, name, w, h, budget):
    path = os.path.join(TMP, name)
    subprocess.run([
        CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
        "--force-device-scale-factor=1", f"--window-size={w},{h}",
        f"--virtual-time-budget={budget}", f"--screenshot={path}",
        f"http://127.0.0.1:8777/?{query}",
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("shot", name, query)
    return Image.open(path).convert("RGB")


def tag(img, text, pos="tl", color=(255, 210, 63)):
    d = ImageDraw.Draw(img)
    f = font(20)
    tw = d.textlength(text, font=f)
    x = 12 if pos == "tl" else img.width - tw - 24
    y = 12
    d.rounded_rectangle([x - 6, y - 4, x + tw + 8, y + 28], 6, fill=(0, 0, 0))
    d.text((x, y), text, font=f, fill=color)
    return img


def side_by_side(a, b, la, lb, gap=8):
    tag(a, la)
    tag(b, lb)
    out = Image.new("RGB", (a.width + b.width + gap, max(a.height, b.height)), (14, 19, 32))
    out.paste(a, (0, 0))
    out.paste(b, (a.width + gap, 0))
    return out


def save(img, name):
    img.save(os.path.join(OUT, name), optimize=True)
    print("saved", name)


BASE = "ui=0&pause&sim=600"
BASE2 = "ui=0&pause&sim=1180"

# --- ヒーロー（UI 付き全体） ---
save(shot("pause&sim=900&lang=ja", "hero_ja.png", 1400, 820), "hero_ja.png")
save(shot("pause&sim=900&lang=en", "hero_en.png", 1400, 820), "hero_en.png")

# --- 通常画面・ガイド・ミップ色分け ---
save(shot(BASE2, "view.png"), "view.png")
save(shot(BASE2 + "&debug=guides,nominimap,nohud", "guides.png"), "guides.png")
save(shot(BASE2 + "&pitch=22&height=80&dist=50&debug=mip,guides,nosprites,nominimap,nohud", "miptint.png"), "miptint.png")

# --- レイヤー分解：空+床 → +スプライト ---
a = shot(BASE2 + "&debug=nosprites,nominimap,nohud", "l1.png")
b = shot(BASE2 + "&debug=nominimap,nohud", "l2.png")
save(side_by_side(a, b, "sky + floor (Mode 7)", "+ billboard sprites"), "layers.png")

# --- ミップあり/なし：地平線付近を拡大して比較（解像度を上げてちらつきを強調） ---
q = "ui=0&pause&sim=1180&pitch=18&height=70&dist=50&debug=nosprites,nominimap,nohud"
a = shot(q + ",nomip,nohaze", "nomip.png")
b = shot(q + ",nohaze", "mip.png")
crop = (240, 40, 720, 140)
a = a.crop(crop).resize((960, 200), Image.NEAREST)
b = b.crop(crop).resize((960, 200), Image.NEAREST)
tag(a, "mipmaps OFF: far rows alias / shimmer")
tag(b, "mipmaps ON: log2(t) picks a 2x2-averaged copy")
out = Image.new("RGB", (960, a.height * 2 + 8), (14, 19, 32))
out.paste(a, (0, 0))
out.paste(b, (0, a.height + 8))
save(out, "mip_compare.png")

# --- 霞あり/なし ---
a = shot(BASE2 + "&debug=nohaze,nomist,nominimap,nohud", "nohaze.png")
b = shot(BASE2 + "&debug=nominimap,nohud", "haze.png")
save(side_by_side(a, b, "haze OFF: hard horizon", "haze ON: floor/sky meet in one color"), "haze_compare.png")

# --- カメラの違い ---
a = shot("ui=0&pause&sim=1180&pitch=2&height=10&dist=30&debug=nominimap,nohud", "low.png")
b = shot("ui=0&pause&sim=1180&pitch=28&height=90&dist=60&debug=nominimap,nohud", "high.png")
c = shot("ui=0&pause&sim=1180&pitch=90&height=260&dist=0&debug=nominimap,nohud", "top.png")
for img, t in ((a, "pitch 2°, height 10"), (b, "pitch 28°, height 90"), (c, "pitch 90°, height 260")):
    tag(img, t)
w3 = 640
row = Image.new("RGB", (w3 * 3 + 16, 360), (14, 19, 32))
for i, img in enumerate((a, b, c)):
    row.paste(img.resize((w3, 360), Image.LANCZOS), (i * (w3 + 8), 0))
save(row, "cameras.png")

# --- 生成テクスチャ ---
save(shot("ui=0&view=textures&part=ground", "tex_ground.png", 600, 620).crop((0, 0, 600, 600)), "tex_ground.png")
save(shot("ui=0&view=textures&part=mips", "tex_mips.png", 1160, 360), "tex_mips.png")
save(shot("ui=0&view=textures&part=sky", "tex_sky.png", 1080, 340), "tex_sky.png")
save(shot("ui=0&view=textures&part=sprites", "tex_sprites.png", 1400, 560), "tex_sprites.png")

# --- 走行 GIF ---
N, COLS = 72, 8
sheet = shot(f"sim=420&record={N}&every=3&cols={COLS}&res=480", "sheet.png", 480 * COLS, 270 * (N // COLS))
frames = []
for i in range(N):
    x, y = (i % COLS) * 480, (i // COLS) * 270
    frames.append(sheet.crop((x, y, x + 480, y + 270)).quantize(colors=200, method=Image.MEDIANCUT, dither=Image.NONE))
frames[0].save(os.path.join(OUT, "drive.gif"), save_all=True, append_images=frames[1:], duration=50, loop=0, optimize=True)
print("saved drive.gif")

if "--keep" not in sys.argv:
    for f in os.listdir(TMP):
        os.remove(os.path.join(TMP, f))
    os.rmdir(TMP)
