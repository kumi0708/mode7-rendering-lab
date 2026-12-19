#!/usr/bin/env python3
"""README 用の解説図（SVG）を生成する。数値はレンダラーと同じ式で計算しているので図と実装がずれない。"""
import math
import os

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs", "images")
os.makedirs(OUT, exist_ok=True)

BG = "#0f1524"
GRID = "#243049"
TEXT = "#e6ebf5"
MUTED = "#93a0bb"
YEL = "#ffd23f"
BLUE = "#5ab0ff"
RED = "#ff6b6b"
GREEN = "#50dc78"
MIP = ["#ff5a5a", "#ffdc3c", "#50dc78", "#5a96ff"]
FONT = "font-family='ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'"


class Svg:
    def __init__(self, w, h, title):
        self.w, self.h = w, h
        self.parts = [
            f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 {w} {h}' width='{w}' height='{h}'>",
            "<defs><marker id='ar' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='7' markerHeight='7' orient='auto-start-reverse'>"
            "<path d='M0,0 L10,5 L0,10 z' fill='context-stroke'/></marker>"
            f"<marker id='arY' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='7' markerHeight='7' orient='auto-start-reverse'><path d='M0,0 L10,5 L0,10 z' fill='{YEL}'/></marker>"
            f"<marker id='arB' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='7' markerHeight='7' orient='auto-start-reverse'><path d='M0,0 L10,5 L0,10 z' fill='{BLUE}'/></marker>"
            f"<marker id='arR' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='7' markerHeight='7' orient='auto-start-reverse'><path d='M0,0 L10,5 L0,10 z' fill='{RED}'/></marker>"
            f"<marker id='arW' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='7' markerHeight='7' orient='auto-start-reverse'><path d='M0,0 L10,5 L0,10 z' fill='{TEXT}'/></marker>"
            "</defs>",
            f"<rect width='{w}' height='{h}' rx='14' fill='{BG}'/>",
            f"<text x='24' y='36' fill='{YEL}' font-size='18' font-weight='700' {FONT}>{title}</text>",
        ]

    def add(self, s):
        self.parts.append(s)

    def line(self, x1, y1, x2, y2, color=TEXT, w=2, dash=None, arrow=None, opacity=1):
        d = f" stroke-dasharray='{dash}'" if dash else ""
        m = f" marker-end='url(#{arrow})'" if arrow else ""
        self.add(f"<line x1='{x1:.1f}' y1='{y1:.1f}' x2='{x2:.1f}' y2='{y2:.1f}' stroke='{color}' stroke-width='{w}'{d}{m} opacity='{opacity}'/>")

    def text(self, x, y, s, color=TEXT, size=13, anchor="start", weight=400):
        s = s.replace("&", "&amp;").replace("<", "&lt;")
        self.add(f"<text x='{x:.1f}' y='{y:.1f}' fill='{color}' font-size='{size}' text-anchor='{anchor}' font-weight='{weight}' {FONT}>{s}</text>")

    def circle(self, x, y, r, fill, stroke="none"):
        self.add(f"<circle cx='{x:.1f}' cy='{y:.1f}' r='{r}' fill='{fill}' stroke='{stroke}'/>")

    def poly(self, pts, fill, stroke="none", opacity=1, w=1.5):
        p = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
        self.add(f"<polygon points='{p}' fill='{fill}' stroke='{stroke}' stroke-width='{w}' opacity='{opacity}'/>")

    def path(self, d, color, w=2, fill="none", dash=None):
        ds = f" stroke-dasharray='{dash}'" if dash else ""
        self.add(f"<path d='{d}' stroke='{color}' stroke-width='{w}' fill='{fill}'{ds}/>")

    def box(self, x, y, w, h, title, sub="", color=BLUE):
        self.add(f"<rect x='{x}' y='{y}' width='{w}' height='{h}' rx='10' fill='#18213a' stroke='{color}' stroke-width='2'/>")
        lines = sub.split("\n") if sub else []
        top = y + h / 2 - (len(lines) * 15) / 2 + 2
        self.text(x + w / 2, top, title, color, 14, "middle", 700)
        for i, line in enumerate(lines):
            self.text(x + w / 2, top + 20 + i * 15, line, MUTED, 11.5, "middle")

    def save(self, name):
        self.parts.append("</svg>")
        with open(os.path.join(OUT, name), "w") as f:
            f.write("\n".join(self.parts))
        print("wrote", name)


# ------------------------------------------------------------------
# 1) 横から見たカメラ：高さ・俯角・焦点距離・行 → 地面の距離
# ------------------------------------------------------------------
def camera_side():
    s = Svg(980, 470, "Side view: one screen row = one ray = one ground distance")
    gy = 400
    C = (190, 140)
    p = math.radians(13)
    F = 170
    ax, ay = math.cos(p), math.sin(p)
    nx, ny = -math.sin(p), math.cos(p)  # 画面の下方向
    S = (C[0] + F * ax, C[1] + F * ay)
    # 地面
    s.add(f"<rect x='20' y='{gy}' width='940' height='50' fill='#1d3a24'/>")
    for i in range(0, 940, 24):
        s.line(20 + i, gy, 32 + i, gy + 10, "#2f5a36", 2)
    s.line(20, gy, 960, gy, GREEN, 2)
    s.text(930, gy + 30, "ground (z = 0)", GREEN, 13, "end")
    # 高さ
    s.line(C[0] - 40, C[1], C[0] - 40, gy, YEL, 2, arrow="arY")
    s.line(C[0] - 40, gy, C[0] - 40, C[1], YEL, 2, arrow="arY")
    s.text(C[0] - 50, (C[1] + gy) / 2, "height h", YEL, 13, "end")
    # 水平線（地平線方向）
    s.line(C[0], C[1], 950, C[1], MUTED, 1.5, dash="6 6")
    s.text(940, C[1] + 70, "horizon ray (parallel to ground → never hits)", MUTED, 12, "end")
    # 光軸
    s.line(C[0], C[1], C[0] + 300 * ax, C[1] + 300 * ay, BLUE, 2, dash="10 5")
    s.text(C[0] + 230 * ax + 6, C[1] + 230 * ay + 22, "optical axis", BLUE, 12)
    # 俯角の弧
    r = 70
    s.path(f"M{C[0] + r},{C[1]} A{r},{r} 0 0 1 {C[0] + r * ax:.1f},{C[1] + r * ay:.1f}", YEL, 2)
    s.text(C[0] + r + 6, C[1] + 16, "pitch p", YEL, 13)
    # 画面（イメージプレーン）
    top, bot = -120, 120
    s.line(S[0] + top * nx, S[1] + top * ny, S[0] + bot * nx, S[1] + bot * ny, TEXT, 4)
    s.text(S[0] + bot * nx + 8, S[1] + bot * ny + 16, "screen (rows)", TEXT, 12)
    for k in range(top, bot + 1, 12):
        s.line(S[0] + k * nx - 4 * ax, S[1] + k * ny - 4 * ay, S[0] + k * nx + 4 * ax, S[1] + k * ny + 4 * ay, MUTED, 1)
    # 焦点距離
    s.text((C[0] + S[0]) / 2 - 4, (C[1] + S[1]) / 2 + 26, "focal f", BLUE, 12)
    # 地平線の行
    hy = -F * math.tan(p)
    Hp = (S[0] + hy * nx, S[1] + hy * ny)
    s.circle(*Hp, 5, YEL)
    s.text(Hp[0] + 10, Hp[1] - 8, "horizon row", YEL, 12)
    # 例の行（2本）：近い行と遠い行
    for dy, col, lab in ((70, RED, "near row → small t"), (30, "#ff9f43", "far row → large t")):
        P = (S[0] + dy * nx, S[1] + dy * ny)
        dx, dyv = P[0] - C[0], P[1] - C[1]
        tt = (gy - C[1]) / dyv
        G = (C[0] + dx * tt, C[1] + dyv * tt)
        s.line(C[0], C[1], G[0], G[1], col, 2)
        s.circle(*P, 4.5, col)
        s.circle(*G, 6, col)
        s.text(G[0], G[1] - 14, lab, col, 12.5, "middle", 700)
    s.circle(*C, 9, "#fff", YEL)
    s.text(C[0] - 4, C[1] - 18, "camera", TEXT, 13, "middle", 700)
    # 式
    bx = 560
    s.add(f"<rect x='{bx - 14}' y='54' width='410' height='160' rx='10' fill='#141c30' stroke='{GRID}'/>")
    for i, (t, c) in enumerate([
        ("dz    = −f·sin p − (py − cy)·cos p", TEXT),
        ("floor  ⇔  dz < 0", MUTED),
        ("t     = h / −dz      (map px per screen px)", YEL),
        ("along = f·cos p − (py − cy)·sin p", TEXT),
        ("d     = t · along    (distance of the row)", RED),
        ("horizon = cy − f·tan p", YEL),
    ]):
        s.text(bx, 80 + i * 24, t, c, 13)
    s.save("diagram_camera_side.svg")


# ------------------------------------------------------------------
# 2) 上から見た走査線：行の開始点と 1px ごとの歩幅
# ------------------------------------------------------------------
def scanline_top():
    s = Svg(980, 560, "Top view: each row is a straight line across the map")
    W, H = 32, 18      # 説明用に粗い画面
    f = (W / 2) / math.tan(math.radians(77) / 2)
    h, p = 1.6, math.radians(6)
    sp, cp = math.sin(p), math.cos(p)
    cx, cy = W / 2, H / 2
    cam = (0.0, 0.0)
    fwd, right = (0.0, -1.0), (1.0, 0.0)  # 図では上が前方
    scale = 16.5
    ox, oy = 360, 520

    def tp(x, y):
        return ox + x * scale, oy + y * scale

    # 方眼（マップ）
    for i in range(-24, 25):
        x, _ = tp(i, 0)
        s.line(x, 60, x, 540, GRID, 1)
    for j in range(-30, 2):
        _, y = tp(0, j)
        if y > 56:
            s.line(20, y, 700, y, GRID, 1)
    rows = []
    for yy in range(H):
        py = yy + 0.5
        dz = -f * sp - (py - cy) * cp
        if dz >= 0:
            continue
        t = h / -dz
        along = f * cp - (py - cy) * sp
        d = t * along
        if d > 27:
            continue
        sx = cam[0] + t * (along * fwd[0] + (0.5 - cx) * right[0])
        sy = cam[1] + t * (along * fwd[1] + (0.5 - cx) * right[1])
        rows.append((yy, t, d, sx, sy, t * right[0], t * right[1]))
    # 視野の台形
    first, last = rows[0], rows[-1]
    pts = [tp(last[3], last[4]), tp(last[3] + last[5] * W, last[4] + last[6] * W),
           tp(first[3] + first[5] * W, first[4] + first[6] * W), tp(first[3], first[4])]
    s.poly(pts, YEL, YEL, 0.10)
    s.poly(pts, "none", YEL, 0.9)
    for idx, (yy, t, d, sx, sy, stx, sty) in enumerate(rows):
        lvl = max(0, min(3, int(math.floor(math.log2(t / min(r[1] for r in rows))))))
        col = MIP[lvl]
        a = tp(sx, sy)
        b = tp(sx + stx * W, sy + sty * W)
        s.line(a[0], a[1], b[0], b[1], col, 1.4, opacity=0.85)
        for k in range(W):
            q = tp(sx + stx * (k + 0.5), sy + sty * (k + 0.5))
            if 20 < q[0] < 700:
                s.circle(q[0], q[1], 1.8, col)
    # 1本だけ詳しく
    yy, t, d, sx, sy, stx, sty = rows[2]
    a = tp(sx, sy)
    s.circle(a[0], a[1], 6, "none", "#fff")
    s.line(a[0], a[1], *tp(sx + stx * 2, sy + sty * 2), "#fff", 3, arrow="arW")
    s.text(a[0] - 12, a[1] + 4, f"row {yy}: start", TEXT, 12.5, "end", 700)
    s.text(a[0] + 10, a[1] - 14, "step = t·right →", TEXT, 12.5, weight=700)
    # カメラ
    c = tp(*cam)
    s.circle(c[0], c[1], 8, "#fff", YEL)
    s.line(c[0], c[1], c[0], c[1] - 60, BLUE, 3, arrow="arB")
    s.text(c[0] + 10, c[1] - 40, "fwd", BLUE, 13, weight=700)
    s.line(c[0], c[1], c[0] + 50, c[1], RED, 3, arrow="arR")
    s.text(c[0] + 56, c[1] + 4, "right", RED, 13, weight=700)
    s.text(c[0] - 12, c[1] + 4, "camera", TEXT, 12, "end")
    # 説明
    bx = 720
    s.add(f"<rect x='{bx - 10}' y='60' width='256' height='470' rx='10' fill='#141c30' stroke='{GRID}'/>")
    lines = [
        ("Per row (once):", YEL, 700),
        ("start = cam + t·(along·fwd", TEXT, 400),
        ("        + (0.5−cx)·right)", TEXT, 400),
        ("step  = t·right", TEXT, 400),
        ("", TEXT, 400),
        ("Per pixel (W times):", YEL, 700),
        ("texel = map[floor(u),floor(v)]", TEXT, 400),
        ("u += step.x ; v += step.y", TEXT, 400),
        ("", TEXT, 400),
        ("Rotation lives only in", MUTED, 400),
        ("fwd/right; per-row scale", MUTED, 400),
        ("lives only in t. That's", MUTED, 400),
        ("why SNES HDMA could do it", MUTED, 400),
        ("by rewriting the matrix", MUTED, 400),
        ("between scanlines.", MUTED, 400),
        ("", TEXT, 400),
        ("dots = sample points", MUTED, 400),
        ("(32×18 toy screen)", MUTED, 400),
    ]
    for i, (t, c, wgt) in enumerate(lines):
        s.text(bx, 86 + i * 23, t, c, 12.5, weight=wgt)
    s.text(30, 80, "near rows: dense samples (small t)", MIP[0], 12)
    s.text(30, 100, "far rows: sparse samples (large t) → need mips", MIP[3], 12)
    s.text(30, 120, "color = log2(t) step relative to the nearest row", MUTED, 12)
    s.save("diagram_scanline_top.svg")


# ------------------------------------------------------------------
# 3) 行ごとの t とミップレベル
# ------------------------------------------------------------------
def mip_chart():
    s = Svg(980, 400, "Scale t per row → mip level = clamp(floor(log2 t), 0, 3)")
    W, H = 480, 270
    f = (W / 2) / math.tan(math.radians(77) / 2)
    h, p = 24, math.radians(6)
    sp, cp = math.sin(p), math.cos(p)
    cy = H / 2
    x0, y0, pw, ph = 90, 70, 840, 270
    tmax = 16
    # 軸
    s.line(x0, y0 + ph, x0 + pw, y0 + ph, MUTED, 1.5)
    s.line(x0, y0, x0, y0 + ph, MUTED, 1.5)
    horizon = cy - f * math.tan(p)
    first = int(math.ceil(horizon))
    rows = list(range(first, H))
    rx = lambda r: x0 + (r - first) / (H - 1 - first) * pw
    ty = lambda t: y0 + ph - (math.log2(t) + 3) / (math.log2(tmax) + 3) * ph
    # レベル帯
    for L, (a, b) in enumerate(((1 / 8, 2), (2, 4), (4, 8), (8, tmax))):
        ya, yb = ty(min(b, tmax)), ty(a)
        s.add(f"<rect x='{x0}' y='{ya:.1f}' width='{pw}' height='{yb - ya:.1f}' fill='{MIP[L]}' opacity='0.10'/>")
        s.text(x0 + pw - 8, (ya + yb) / 2 + 4, f"L{L}  ({N_LABEL[L]})", MIP[L], 12.5, "end", 700)
    for tv in (0.125, 0.25, 0.5, 1, 2, 4, 8, 16):
        y = ty(tv)
        s.line(x0 - 5, y, x0 + pw, y, GRID, 1)
        s.text(x0 - 10, y + 4, f"{tv:g}", MUTED, 11, "end")
    s.text(26, y0 + ph / 2, "t", YEL, 15, weight=700)
    d = []
    for r in rows:
        py = r + 0.5
        dz = -f * sp - (py - cy) * cp
        if dz >= 0:
            continue
        t = h / -dz
        d.append(f"{'M' if not d else 'L'}{rx(r):.1f},{ty(min(t, tmax)):.1f}")
    s.path(" ".join(d), YEL, 3)
    for r in range(first, H, 20):
        s.text(rx(r), y0 + ph + 18, str(r), MUTED, 11, "middle")
    s.text(x0 + pw / 2, y0 + ph + 40, f"screen row (480×270, pitch 6°, height 24) — horizon at {horizon:.1f}", MUTED, 12, "middle")
    s.save("diagram_mip_chart.svg")


N_LABEL = ["1024²", "512²", "256²", "128²"]


# ------------------------------------------------------------------
# 4) 霞のカーブ
# ------------------------------------------------------------------
def haze_chart():
    s = Svg(980, 380, "Haze: k = 1 − exp(−max(d − 220, 0) / 640), quantized to 16 steps")
    x0, y0, pw, ph = 90, 70, 840, 240
    dmax = 3000
    s.line(x0, y0 + ph, x0 + pw, y0 + ph, MUTED, 1.5)
    s.line(x0, y0, x0, y0 + ph, MUTED, 1.5)
    X = lambda d: x0 + d / dmax * pw
    Y = lambda k: y0 + ph - k * ph
    for k in (0, 0.25, 0.5, 0.75, 1):
        s.line(x0, Y(k), x0 + pw, Y(k), GRID, 1)
        s.text(x0 - 10, Y(k) + 4, f"{k:g}", MUTED, 11, "end")
    for d in range(0, dmax + 1, 500):
        s.text(X(d), y0 + ph + 18, str(d), MUTED, 11, "middle")
    s.text(x0 + pw / 2, y0 + ph + 40, "row distance d (map px)", MUTED, 12, "middle")
    s.add(f"<defs><linearGradient id='hz' x1='0' x2='1'><stop offset='0' stop-color='#4f9a2e'/><stop offset='1' stop-color='#c4d6e8'/></linearGradient></defs>")
    s.add(f"<rect x='{x0}' y='{y0 + ph + 50}' width='{pw}' height='10' fill='url(#hz)' rx='3'/>")
    smooth, step = [], []
    for i in range(0, 601):
        d = dmax * i / 600
        k = 1 - math.exp(-max(d - 220, 0) / 640)
        smooth.append(f"{'M' if i == 0 else 'L'}{X(d):.1f},{Y(k):.1f}")
        q = round(k * 16) / 16
        step.append(f"{'M' if i == 0 else 'L'}{X(d):.1f},{Y(q):.1f}")
    s.path(" ".join(smooth), MUTED, 1.5, dash="5 4")
    s.path(" ".join(step), YEL, 3)
    s.line(X(220), y0, X(220), y0 + ph, BLUE, 1.5, dash="4 4")
    s.text(X(220) + 6, y0 + 16, "haze starts at 220", BLUE, 12)
    k15 = 1 - math.exp(-(1500 - 220) / 640)
    s.circle(X(1500), Y(k15), 5, RED)
    s.text(X(1500) + 8, Y(k15) + 18, f"d=1500 → k≈{k15:.2f}", RED, 12)
    s.text(x0 + pw - 6, Y(1) - 8, "the sky's lowest rows fade to the SAME color → no seam", GREEN, 12, "end")
    s.save("diagram_haze.svg")


# ------------------------------------------------------------------
# 5) 1フレームの処理の流れ
# ------------------------------------------------------------------
def pipeline():
    s = Svg(980, 350, "One frame")
    y = 70
    s.box(24, y, 170, 80, "Fixed-step sim", "physics · autopilot\nlap · rivals", BLUE)
    s.box(220, y, 170, 80, "Chase camera", "pos, heading (lagged)\nheight · pitch · focal", BLUE)
    s.box(416, y, 250, 80, "Per row  (CPU)", "dz ≥ 0 → sky strip\ndz < 0 → floor scanline", YEL)
    s.box(692, y, 264, 80, "putImageData", "Uint32Array → canvas\n(480×270, pixelated)", BLUE)
    for x in (194, 390, 666):
        s.line(x + 2, y + 40, x + 24, y + 40, TEXT, 2, arrow="arW")
    y2 = 200
    s.box(24, y2, 300, 110, "Sprites", "project with the same camera\nsort far→near · pick haze variant\nfeet on floor point · cap scale", GREEN)
    s.box(350, y2, 280, 110, "Player kart", "fixed under camera\nbank by rotating the SPRITE\n(the camera never rolls)", RED)
    s.box(656, y2, 300, 110, "Overlay", "scanline guides (t, d, L)\nminimap with view footprint\nHUD", MUTED)
    s.path(f"M824,{y + 80} L824,{y + 105} L174,{y + 105} L174,{y2}", TEXT, 2)
    s.line(174, y2 - 2, 174, y2, TEXT, 2, arrow="arW")
    s.line(324, y2 + 45, 348, y2 + 45, TEXT, 2, arrow="arW")
    s.line(630, y2 + 45, 654, y2 + 45, TEXT, 2, arrow="arW")
    s.save("diagram_pipeline.svg")


camera_side()
scanline_top()
mip_chart()
haze_chart()
pipeline()
