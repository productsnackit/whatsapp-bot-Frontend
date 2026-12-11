/* Document scanning on the tablet, no library: find the page in a photo, straighten it
   (perspective), and clean it up so it reads like a scanned copy.

   findCorners(canvas)            → [tl, tr, br, bl] points in the canvas's pixels (best guess)
   scanDocument(canvas, corners, mode) → a new canvas: the page, flat, "bw" (clean black & white)
                                         or "colour" (white paper, colours kept) */

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

// A small grey copy of a canvas (longest side `size`), for finding the page quickly.
function smallGray(src, size) {
  const scale = Math.min(1, size / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < g.length; i += 1, p += 4) g[i] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
  return { g, w, h, scale };
}

// Box blur of radius r (fast, two passes with running sums).
function boxBlur(g, w, h, r) {
  const tmp = new Float32Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    let sum = 0; let n = 0;
    for (let x = -r; x < w; x += 1) {
      if (x + r < w) { sum += g[y * w + x + r]; n += 1; }
      if (x - r - 1 >= 0) { sum -= g[y * w + x - r - 1]; n -= 1; }
      if (x >= 0) tmp[y * w + x] = sum / n;
    }
  }
  for (let x = 0; x < w; x += 1) {
    let sum = 0; let n = 0;
    for (let y = -r; y < h; y += 1) {
      if (y + r < h) { sum += tmp[(y + r) * w + x]; n += 1; }
      if (y - r - 1 >= 0) { sum -= tmp[(y - r - 1) * w + x]; n -= 1; }
      if (y >= 0) out[y * w + x] = sum / n;
    }
  }
  return out;
}

function otsu(g) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < g.length; i += 1) hist[g[i]] += 1;
  let sum = 0; for (let i = 0; i < 256; i += 1) sum += i * hist[i];
  let sumB = 0; let wB = 0; let best = 0; let t = 128;
  for (let i = 0; i < 256; i += 1) {
    wB += hist[i]; if (!wB) continue;
    const wF = g.length - wB; if (!wF) break;
    sumB += i * hist[i];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; t = i; }
  }
  return t;
}

const quadArea = (q) => Math.abs(q.reduce((t, [x, y], i) => { const [x2, y2] = q[(i + 1) % 4]; return t + x * y2 - x2 * y; }, 0)) / 2;

/* With a guide frame (the page held up to the camera inside the frame on screen): the background
   (a white wall, a shirt, hands) can be as bright as the paper, so here we look for the page's
   four straight edges, each one near its side of the frame. A side with no clear edge (a hand
   over it) keeps the frame's line. guide = { x, y, w, h } in the photo's pixels. */
export function findCorners(src, guide) {
  if (!guide) return findCornersIn(src);
  const frame = [[guide.x, guide.y], [guide.x + guide.w, guide.y], [guide.x + guide.w, guide.y + guide.h], [guide.x, guide.y + guide.h]];
  const { g: raw, w, h, scale } = smallGray(src, 480);
  const g = boxBlur(raw, w, h, 1);
  // Brightness change across x (gx: right minus left) and across y (gy: below minus above).
  const gx = new Float32Array(w * h); const gy = new Float32Array(w * h);
  let total = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      gx[i] = g[i + 1] - g[i - 1] + (g[i - w + 1] - g[i - w - 1] + g[i + w + 1] - g[i + w - 1]) / 2;
      gy[i] = g[i + w] - g[i - w] + (g[i + w - 1] - g[i - w - 1] + g[i + w + 1] - g[i - w + 1]) / 2;
      total += Math.abs(gx[i]) + Math.abs(gy[i]);
    }
  }
  const mean = total / (2 * w * h) || 1;
  const X = guide.x * scale; const Y = guide.y * scale; const GW = guide.w * scale; const GH = guide.h * scale;
  const inside = (x, y) => x >= 1 && y >= 1 && x < w - 1 && y < h - 1;
  // Best line for one side: try both ends of the line at many offsets, keep the strongest edge
  // that has the paper (brighter) on the inside. sign: +1 when inside is below / right.
  const side = (horizontal, base, span, from, sign) => {
    const a0 = from + span * 0.12; const a1 = from + span * 0.88;
    const size = horizontal ? GH : GW; // look a little outside the frame, more inside it
    const lo = base - size * (sign > 0 ? 0.14 : 0.22); const hi = base + size * (sign > 0 ? 0.22 : 0.14);
    const map = horizontal ? gy : gx;
    let best = { score: 0, p: base, q: base };
    for (let p = lo; p <= hi; p += 1.5) {
      for (let q = Math.max(lo, p - 30); q <= Math.min(hi, p + 30); q += 1.5) {
        let sum = 0; let n = 0;
        for (let k = 0; k <= 40; k += 1) {
          const t = k / 40; const a = a0 + (a1 - a0) * t; const b = p + (q - p) * t;
          const x = Math.round(horizontal ? a : b); const y = Math.round(horizontal ? b : a);
          if (inside(x, y)) { const v = map[y * w + x] * sign; sum += v > 0 ? v : 0; n += 1; }
        }
        const sc = n ? sum / n : 0;
        if (sc > best.score) best = { score: sc, p, q };
      }
    }
    const ok = best.score > mean * 2.2;
    const p = ok ? best.p : base; const q = ok ? best.q : base;
    return horizontal ? [[a0, p], [a1, q]] : [[p, a0], [q, a1]];
  };
  const top = side(true, Y, GW, X, 1);
  const bottom = side(true, Y + GH, GW, X, -1);
  const left = side(false, X, GH, Y, 1);
  const right = side(false, X + GW, GH, Y, -1);
  const meet = ([[x1, y1], [x2, y2]], [[x3, y3], [x4, y4]]) => {
    const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(d) < 1e-6) return null;
    const a = x1 * y2 - y1 * x2; const b = x3 * y4 - y3 * x4;
    return [(a * (x3 - x4) - (x1 - x2) * b) / d / scale, (a * (y3 - y4) - (y1 - y2) * b) / d / scale];
  };
  const q = [meet(top, left), meet(top, right), meet(bottom, right), meet(bottom, left)];
  if (q.some((p) => !p || p[0] < -5 || p[1] < -5 || p[0] > src.width + 5 || p[1] > src.height + 5)) return frame;
  const share = quadArea(q) / (guide.w * guide.h);
  return share > 0.3 && share < 1.6 ? q.map(([x, y]) => [Math.min(src.width, Math.max(0, x)), Math.min(src.height, Math.max(0, y))]) : frame;
}

// The page is usually the biggest bright patch: take it, then its four outer corners.
function findCornersIn(src) {
  const { g: raw, w, h, scale } = smallGray(src, 360);
  const g = boxBlur(raw, w, h, 2);
  const t = otsu(g);
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let best = null; let bestSize = 0;
  for (let start = 0; start < g.length; start += 1) {
    if (seen[start] || g[start] <= t) continue;
    let top = 0; stack[top++] = start; seen[start] = 1;
    let size = 0; let tl = Infinity; let br = -Infinity; let tr = -Infinity; let bl = Infinity;
    const pts = {};
    while (top) {
      const i = stack[--top]; size += 1;
      const x = i % w; const y = (i - x) / w;
      const s = x + y; const dd = x - y;
      if (s < tl) { tl = s; pts.tl = [x, y]; }
      if (s > br) { br = s; pts.br = [x, y]; }
      if (dd > tr) { tr = dd; pts.tr = [x, y]; }
      if (dd < bl) { bl = dd; pts.bl = [x, y]; }
      if (x > 0 && !seen[i - 1] && g[i - 1] > t) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < w - 1 && !seen[i + 1] && g[i + 1] > t) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && !seen[i - w] && g[i - w] > t) { seen[i - w] = 1; stack[top++] = i - w; }
      if (y < h - 1 && !seen[i + w] && g[i + w] > t) { seen[i + w] = 1; stack[top++] = i + w; }
    }
    if (size > bestSize) { bestSize = size; best = pts; }
  }
  const share = bestSize / (w * h);
  if (!best || share < 0.08 || share > 0.97) {
    // Couldn't tell the page from the table: start from a frame just inside the photo.
    const mx = src.width * 0.08; const my = src.height * 0.08;
    return [[mx, my], [src.width - mx, my], [src.width - mx, src.height - my], [mx, src.height - my]];
  }
  return [best.tl, best.tr, best.br, best.bl].map(([x, y]) => [(x + 0.5) / scale, (y + 0.5) / scale]);
}

// Solve the 8 numbers that map the flat page (u, v) onto the photo (x, y).
function homography(dst, srcPts) {
  const A = []; const b = [];
  for (let k = 0; k < 4; k += 1) {
    const [u, v] = dst[k]; const [x, y] = srcPts[k];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  for (let c = 0; c < 8; c += 1) {
    let p = c; for (let r = c + 1; r < 8; r += 1) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) return null;
    for (let r = 0; r < 8; r += 1) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k += 1) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((v, i) => v / A[i][i]);
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Straighten: the four corners become a flat rectangle the size of the page.
function warp(src, corners, maxSide) {
  const [tl, tr, br, bl] = corners;
  let W = Math.max(dist(tl, tr), dist(bl, br));
  let H = Math.max(dist(tl, bl), dist(tr, br));
  const k = Math.min(maxSide / Math.max(W, H), 1.6);
  W = Math.max(50, Math.round(W * k)); H = Math.max(50, Math.round(H * k));
  const m = homography([[0, 0], [W, 0], [W, H], [0, H]], corners);
  const sw = src.width; const sh = src.height;
  const s = src.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
  const out = document.createElement("canvas");
  out.width = W; out.height = H;
  const octx = out.getContext("2d", { willReadFrequently: true });
  const img = octx.createImageData(W, H);
  const o = img.data;
  if (!m) { octx.drawImage(src, 0, 0, W, H); return out; }
  const [a, b2, c, d, e, f, g2, h2] = m;
  for (let v = 0; v < H; v += 1) {
    for (let u = 0; u < W; u += 1) {
      const den = g2 * u + h2 * v + 1;
      let x = (a * u + b2 * v + c) / den; let y = (d * u + e * v + f) / den;
      if (x < 0) x = 0; else if (x > sw - 1.001) x = sw - 1.001;
      if (y < 0) y = 0; else if (y > sh - 1.001) y = sh - 1.001;
      const x0 = x | 0; const y0 = y | 0; const fx = x - x0; const fy = y - y0;
      const p00 = (y0 * sw + x0) * 4; const p10 = p00 + 4; const p01 = p00 + sw * 4; const p11 = p01 + 4;
      const q = (v * W + u) * 4;
      for (let ch = 0; ch < 3; ch += 1) {
        const top = s[p00 + ch] + (s[p10 + ch] - s[p00 + ch]) * fx;
        const bot = s[p01 + ch] + (s[p11 + ch] - s[p01 + ch]) * fx;
        o[q + ch] = top + (bot - top) * fy;
      }
      o[q + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

/* Clean-up: estimate the paper's brightness everywhere (shadows, uneven light), divide it out,
   so the paper turns white and the writing stays dark. */
function enhance(canvas, mode) {
  const W = canvas.width; const H = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  // Paper brightness on a small grid: brightest of each block (drops the text), spread, smoothed.
  const step = 8;
  const bw = Math.ceil(W / step); const bh = Math.ceil(H / step);
  let bg = new Uint8Array(bw * bh);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const p = (y * W + x) * 4;
      const lum = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
      const i = ((y / step) | 0) * bw + ((x / step) | 0);
      if (lum > bg[i]) bg[i] = lum;
    }
  }
  for (let pass = 0; pass < 2; pass += 1) {
    const n = new Uint8Array(bg.length);
    for (let y = 0; y < bh; y += 1) {
      for (let x = 0; x < bw; x += 1) {
        let mx = 0;
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const yy = y + dy; const xx = x + dx;
          if (yy >= 0 && yy < bh && xx >= 0 && xx < bw && bg[yy * bw + xx] > mx) mx = bg[yy * bw + xx];
        }
        n[y * bw + x] = mx;
      }
    }
    bg = n;
  }
  bg = boxBlur(bg, bw, bh, 3);
  const paperAt = (x, y) => {
    const gx = Math.min(bw - 1.001, Math.max(0, x / step - 0.5)); const gy = Math.min(bh - 1.001, Math.max(0, y / step - 0.5));
    const x0 = gx | 0; const y0 = gy | 0; const fx = gx - x0; const fy = gy - y0;
    const x1 = Math.min(bw - 1, x0 + 1); const y1 = Math.min(bh - 1, y0 + 1);
    const top = bg[y0 * bw + x0] + (bg[y0 * bw + x1] - bg[y0 * bw + x0]) * fx;
    const bot = bg[y1 * bw + x0] + (bg[y1 * bw + x1] - bg[y1 * bw + x0]) * fx;
    return Math.max(24, top + (bot - top) * fy);
  };
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const p = (y * W + x) * 4;
      const paper = paperAt(x, y);
      if (mode === "bw") {
        const lum = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
        const r = lum / paper;
        let v = (r - 0.5) / (0.9 - 0.5);
        v = v < 0 ? 0 : v > 1 ? 1 : v;
        v = clamp(Math.round(255 * v * v * (3 - 2 * v)));
        d[p] = v; d[p + 1] = v; d[p + 2] = v;
      } else {
        const k = 250 / paper;
        for (let ch = 0; ch < 3; ch += 1) d[p + ch] = clamp((d[p + ch] * k - 18) * 1.08);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Trim a thin strip all round (the page's own edge / the table showing at the corners).
function trim(canvas, share = 0.008) {
  const mx = Math.round(canvas.width * share); const my = Math.round(canvas.height * share);
  const out = document.createElement("canvas");
  out.width = canvas.width - mx * 2; out.height = canvas.height - my * 2;
  out.getContext("2d", { willReadFrequently: true }).drawImage(canvas, -mx, -my);
  return out;
}

export function scanDocument(src, corners, mode = "bw", maxSide = 1700) {
  return enhance(trim(warp(src, corners, maxSide)), mode);
}
