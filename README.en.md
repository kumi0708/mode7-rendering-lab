# Mode 7 Rendering Lab

[日本語](README.md) | **English**

A browser demo of **Mode 7 pseudo-3D**: one flat map image becomes a ground plane that stretches to the horizon, using a **per-scanline (per screen row) projection**.
No libraries and no image files: the ground, sky, trees, karts and everything else are generated procedurally in JavaScript at startup.

### ▶ [Play in your browser (GitHub Pages)](https://kumi0708.github.io/mode7-rendering-lab/)

![Driving demo](docs/images/drive.gif)

![App screen](docs/images/hero_en.png)

Reference: [Mode 7: a pseudo-3D floor (SpriteCook blog)](https://www.spritecook.ai/blog/mode-7-pseudo-3d-floor)
The article's formulas (per-row scale, mip selection, haze, sky strip, sprite projection) are implemented here as a **CPU scanline loop** instead of a GPU shader, and every technique can be toggled on and off to compare.

---

## Contents

1. [How to play](#how-to-play)
2. [Architecture](#architecture)
3. [Techniques](#techniques)
   1. [Camera and horizon](#1-camera-and-horizon)
   2. [The floor: compute once per row](#2-the-floor-compute-once-per-row)
   3. [Texture wrapping](#3-texture-wrapping)
   4. [Mipmaps against far-row shimmer](#4-mipmaps-against-far-row-shimmer)
   5. [Haze and hiding the horizon seam](#5-haze-and-hiding-the-horizon-seam)
   6. [360° sky strip](#6-360-sky-strip)
   7. [Billboard sprites](#7-billboard-sprites)
   8. [Banking the player (the camera never rolls)](#8-banking-the-player-the-camera-never-rolls)
   9. [Procedural art](#9-procedural-art)
   10. [The game part](#10-the-game-part)
4. [Changing the camera](#changing-the-camera)
5. [Debug URL parameters](#debug-url-parameters)
6. [Files](#files)
7. [Run locally / rebuild the images](#run-locally--rebuild-the-images)

---

## How to play

| Action | Key |
|---|---|
| Drive | `↑` `↓` `←` `→` or `W` `A` `S` `D` (switches to manual) |
| Toggle autopilot | `P` |
| Scanline guides | `G` |
| Tint by mip level | `M` |
| Disable mipmaps (see the shimmer) | `N` |
| Haze on/off | `H` |
| Mobile | Touch the left / right half of the screen (accelerates while touching) |

The side panel has sliders for the camera **pitch, height, FOV, chase distance and internal resolution**, and switches for each technique.
It starts on autopilot, so you can just watch.

---

## Architecture

![One frame](docs/images/diagram_pipeline.svg)

The screen is four layers, back to front.

| Layer | What it is | Techniques |
|---|---|---|
| Sky | A 2048 px wide 360° panorama | Horizontal scroll by heading, mist at the horizon |
| Floor | A single 1024×1024 map image | **Mode 7 projection** (per-row scale), mipmaps, haze |
| Sprites | Trees, signs, flags, balloons, rivals, particles | Same camera projection as the floor, drawn far to near |
| Player | The kart | Fixed at the bottom of the screen, the sprite banks in turns |

![Sky + floor only (left), and with sprites (right)](docs/images/layers.png)

Left: sky + floor only. Right: with sprites. **The floor really is just a flat image**; most of the depth comes from the sprites and the haze.

---

## Techniques

### 1. Camera and horizon

The camera is just these values.

| Symbol | Meaning | Default |
|---|---|---|
| `cam` | Position on the map (map px) | 42 px behind the player |
| `heading` | Direction (radians, 0 = +x) | Follows the player with a slight lag |
| `h` | Height above the ground | 24 |
| `p` | Pitch (tilt downwards) | 6° |
| `f` | Focal length (screen px) | Gives a 77° horizontal FOV |
| `cx, cy` | Screen center | 240, 135 |

From the heading we get `fwd = (cos heading, sin heading)` and `right = (−fwd.y, fwd.x)`.

![Side view of the camera](docs/images/diagram_camera_side.svg)

The ray through screen row `py` either hits the ground (floor) or not (sky).
If its vertical component `dz = −f·sin p − (py − cy)·cos p` is **negative, it is floor**; otherwise it is sky.
The row whose ray is parallel to the ground is the horizon: `horizon = cy − f·tan p` (row 103.3 by default).

> The floor/sky test uses the sign of `dz`, not `horizon`. At `p = 90°` (looking straight down) `tan p` blows up, but `dz` is always negative, so it still renders fine.

### 2. The floor: compute once per row

The heart of Mode 7: **within one screen row, the ground scale and direction are constant**.
As long as the camera does not roll, one screen row maps to **one straight line** on the map, and you just read along it at even steps.

![Top view of scanlines](docs/images/diagram_scanline_top.svg)

This is all that is computed per row ([`src/mode7.js`](src/mode7.js)):

```js
const dz = -f * sp - dy * cp;          // dy = py - cy
const t = h / -dz;                     // scale: map px per screen px
const along = f * cp - dy * sp;        // depth along the view direction
const d = t * along;                   // distance of this row (used for haze)
// world position of the row's left edge, and the step per pixel (constant in the row)
const wx0 = cam.x + t * (along * fx + (0.5 - cx) * rx);
const wy0 = cam.y + t * (along * fy + (0.5 - cx) * ry);
const stx = t * rx, sty = t * ry;
```

Then the inner loop is only additions and texture reads:

```js
for (let x = 0; x < W; x++) {
  buf[row + x] = tex[((Math.floor(v) & mask) << shift) | (Math.floor(u) & mask)];
  u += du; v += dv;
}
```

- Near rows have small `t` (the map looks magnified); far rows have large `t` (minified).
- Rotation lives only in `fwd` / `right`, and scale lives only in `t`.
  That is why the SNES could do it with **HDMA** (DMA that rewrites registers between scanlines): only the scale changes from row to row.

Press `G` for **scanline guides**: the real per-row `t`, distance `d`, mip level and haze amount are drawn on screen.

![Scanline guides](docs/images/guides.png)

In the minimap (bottom right), the yellow trapezoid is the part of the floor currently on screen, and the red lines are the map lines that some rows are reading.

### 3. Texture wrapping

The map is 1024×1024 (a power of two), so wrapping is just `Math.floor(u) & 1023`.
JavaScript bitwise ops work on 32-bit two's-complement integers, so **negative coordinates wrap correctly** too (`-1 & 1023 = 1023`).
The article warns that `%` on negative integers is undefined in shaders and drew garbage past the map edge; a power-of-two size plus a bit mask avoids that entirely.

Because the floor repeats forever, sprites are also projected at **the copy nearest to the camera** (`dx -= Math.round(dx / N) * N`).

### 4. Mipmaps against far-row shimmer

On far rows one screen pixel skips many map pixels. Reading just the nearest texel means the sampled texels change whenever the camera moves a little, so the ground **shimmers (aliases)**.

At startup we build three half-size copies by 2×2 averaging (1024² → 512² → 256² → 128²), and each row picks one with `level = clamp(floor(log2(t)), 0, 3)`.

![t and mip level per row](docs/images/diagram_mip_chart.svg)

| Tint by mip level (`M`) | Generated mip levels |
|---|---|
| ![Mip tint](docs/images/miptint.png) | ![Mip levels](docs/images/tex_mips.png) |

Red = L0 (full size), yellow = L1, green = L2, blue = L3. Rows switch to smaller copies as they approach the horizon (shot with a slightly higher camera).

![With and without mipmaps](docs/images/mip_compare.png)

Top: mipmaps off. Bottom: on (zoomed near the horizon). Without mips the far road and lake break into jagged fragments and flicker as you drive. Turn "Mipmaps" off in the panel and drive to see it.

### 5. Haze and hiding the horizon seam

The haze amount comes from the row distance `d`, and the ground color is mixed toward the haze color:

```
k = 1 − exp(−max(d − 220, 0) / 640)   → quantized to 16 steps
color = mix(texel, haze, k)
```

![Haze curve](docs/images/diagram_haze.svg)

`k` is constant per row, so per pixel it is just a multiply-add (rows with `k = 0` skip the mix entirely).

The key point: **floor, sky and sprites all fade to the same haze color (`HAZE = [196, 214, 232]`)**.
The 9 sky rows just above the horizon are also pulled toward that color with `k = clamp(1 − (horizon − y − 1)/9)^1.6` (8 steps), so the floor/sky boundary melts away.

![Haze off / on](docs/images/haze_compare.png)

Left: haze off (a hard, straight horizon line, and the repeating map is visible far away). Right: haze on.

### 6. 360° sky strip

The sky is one 2048 px wide image where **one full turn equals the image width**.

![Sky strip](docs/images/tex_sky.png)

```js
const skyScale = sky.w / (2 * Math.PI * f);          // screen px → sky px
const headOff = (heading / (2 * Math.PI)) * sky.w;   // scroll by heading
sx = floor((x + 0.5 − cx) * skyScale + headOff) mod sky.w
sy = clamp(floor(sky.h − skyCut − (horizon − y)), 0, sky.h − 1)
```

The article maps 1 screen px to 1 sky px; here `skyScale` **matches the sky's angular scale to the floor's**, so mountains and ground move consistently even when you change the FOV.
Vertically, the strip's bottom is pinned to the horizon row, with `skyCut` (6 rows) hidden below it.

### 7. Billboard sprites

Trees, signs, flags, balloons, rival karts and thruster particles are all flat boards projected with **the same camera formula** as the floor.

```js
const vx = wx - cam.x, vy = wy - cam.y;
const ahead = vx * fx + vy * fy;            // forward component
const side  = vx * rx + vy * ry;            // right component
const vz = z - cam.height;
const depth = ahead * cp - vz * sp;         // camera-space depth
screenX = cx + f * side / depth;
screenY = cy - f * (ahead * sp + vz * cp) / depth;
scale   = tall * f / depth / imageHeight;   // clamped when very close
```

- **Feet on the floor point**: project the `z = 0` point and put the bottom of the image there, so trees stand in the ground.
- **Far to near**: sort by `depth` and draw the farthest first (painter's algorithm). The floor is flat, so this alone gives correct floor/sprite ordering.
- **Haze on sprites**: the same haze formula picks one of 9 pre-tinted variants **baked at startup**, so drawing is just picking an image.
- **Height `z > 0`**: balloons float in the air, with a separate projected shadow ellipse on the ground.
- **Baked shadows**: tree shadows are baked straight into the map texture, pointing away from where the sun sits in the sky strip.

![Sprites](docs/images/tex_sprites.png)

### 8. Banking the player (the camera never rolls)

Rolling the camera would break "one screen row = one straight map line", and the per-row trick stops working.
So, as the article suggests, turns are shown by **rotating only the player sprite**. The camera heading follows the player with a small lag, which makes turning feel good.

### 9. Procedural art

There is not a single image file. A seeded RNG (mulberry32) generates the same world every time ([`src/textures.js`](src/textures.js)).

![Ground map](docs/images/tex_ground.png)

- **Track**: a closed Catmull-Rom spline through 15 control points, resampled every 2 px of arc length.
- **Distance field**: for every pixel, the distance to the center line and the nearest sample (arc length, tangent, curvature), used to paint
  - asphalt (the rubbered-in racing line shifts to the inside of corners), white edge lines, the start checkerboard
  - red/white curbs (striped by arc length)
  - sand run-off **only on the outside of corners** (wider for tighter corners).
- **Grass**: mowing stripes (great for reading perspective) + tileable value-noise fbm patches + forest floor + random flowers.
- **Lake**: a noise-warped circle, colored by depth, with a foamy shore and ripple sparkles.
- **Sky**: gradient + sun halo + fbm clouds + ridged-noise mountains (snow and slope shading) + near hills and a tree-line silhouette.
- **All noise is tileable** (the lattice wraps), so there is no seam at the map edges.
- A per-pixel surface type (road, curb, sand, grass, water) is generated at the same time for physics.

### 10. The game part

- Fixed 1/60 s physics step (`?sim=N` reproduces the exact same state — every README image was captured that way).
- Max speed depends on the surface (slower on grass, sand and water).
- The autopilot just steers toward a point 75 px ahead on the center line.
- Five rivals follow the center line with a lateral offset.
- Laps and best lap are measured by accumulating arc-length progress.

---

## Changing the camera

Same map, same formulas — only the parameters change.

![Camera variations](docs/images/cameras.png)

From left: low (pitch 2°, height 10), high (28°, 90), top-down (90°, 260). Looking straight down every row has the same `t`, and it becomes a plain 2D top-down view.

---

## Debug URL parameters

| Parameter | Example | Meaning |
|---|---|---|
| `pitch` `height` `fov` `dist` `res` | `?pitch=28&height=90` | Camera and internal resolution |
| `debug` | `?debug=guides,mip` | `guides` `mip` `nomip` `nohaze` `nomist` `nosprites` `nominimap` `nohud` |
| `sim` | `?sim=600&pause` | Run N fixed steps, then pause |
| `s` | `?s=0.5` | Start position (fraction of a lap) |
| `ui` | `?ui=0` | Hide the panel and show only the view |
| `lang` | `?lang=en` | UI language |
| `view` | `?view=textures` | Show the generated textures |
| `record` | `?record=72&every=3` | Lay frames out on one sheet (for the GIF) |

---

## Files

```
index.html          Page and UI
style.css
src/main.js         Game loop, input, sprite drawing, guides, minimap, UI
src/mode7.js        Mode 7 renderer (floor, sky, projection, mip building)
src/textures.js     Procedural ground, sky and sprites
src/track.js        Track spline
src/i18n.js         Japanese / English UI strings
tools/capture.py    Screenshots and GIF for the README (headless Chrome + Pillow)
tools/make_diagrams.py  Explanatory SVG diagrams
tools/shot.sh       Take a single screenshot
docs/images/        README images
```

Plain ES modules with no build step, so it runs on GitHub Pages as is.

## Run locally / rebuild the images

```bash
python3 -m http.server 8777
```

Open http://127.0.0.1:8777/ (ES modules do not load from `file://`).

To rebuild the README images (needs Google Chrome and Pillow):

```bash
python3 tools/make_diagrams.py
```

```bash
python3 tools/capture.py
```

## License

MIT
