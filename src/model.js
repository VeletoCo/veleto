import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Digital approximations only. Final shades must be matched to approved physical samples.
export const palette = {
  black: { cover: '#191919', paper: '#222322', edge: '#2e2f2e', ribbon: '#1c1c1c' },
  maroon: { cover: '#450e1d', paper: '#521a27', edge: '#5e2532', ribbon: '#5c1528' },
  slate: { cover: '#3e4749', paper: '#434c4e', edge: '#525b5d', ribbon: '#3c4547' },
};

// Proportions follow an A5 hardcover: boards overhang the page block on three sides.
const PW = 2.35, PH = 3.4;            // page block footprint
const BW = PW + .07, BH = PH + .1;    // cover board footprint
const T = .05, PB = .2;               // board thickness, page block thickness
const TOP = T + PB;                   // top of the page block
const GUTTER = .02;                   // page block inset from the spine
const CORNER = .13;                   // rounded fore-edge corners
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const smooth = t => t * t * (3 - 2 * t);

// The lift of an open page: it dives into the gutter, then rises and relaxes toward the fore edge.
const curve = u => -.034 * Math.exp(-u * 9) + .021 * Math.sin(Math.PI * Math.min(1, u * 1.1)) * (1 - .25 * u);

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

function roundedRect(ctx, x, y, w, h, rl, rr) {
  ctx.beginPath();
  ctx.moveTo(x + rl, y); ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr); ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rl, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rl);
  ctx.lineTo(x, y + rl); ctx.quadraticCurveTo(x, y, x + rl, y); ctx.closePath();
}

// ---------- Page artwork: a 5 mm white dot grid plus optional white gel-pen sketches ----------
const PAGE_W = 1024, PAGE_H = Math.round(1024 * PH / PW);
const GRID = PAGE_W / 29.6;
const COLS = 29, ROWS = Math.floor((PAGE_H - 50) / GRID) + 1;
const MX = (PAGE_W - (COLS - 1) * GRID) / 2, MY = (PAGE_H - (ROWS - 1) * GRID) / 2;
const P = (i, j) => [MX + i * GRID, MY + j * GRID];
const INK = '#f4f0e8';
const SERIF = '"Cormorant Garamond", Georgia, serif';
const SANS = 'Manrope, Arial, sans-serif';
const CORNER_PX = CORNER / PW * PAGE_W;

function pageClip(c, left) {
  // Fore-edge corners are rounded; spine corners stay square.
  roundedRect(c, 0, 0, PAGE_W, PAGE_H, left ? CORNER_PX : 0, left ? 0 : CORNER_PX);
}

function sketcher(c, seed) {
  const rand = rng(seed);
  // Densify a path and add a slow, hand-held wobble.
  const path = (pts, closed = false) => {
    const src = closed ? [...pts, pts[0]] : pts, out = [];
    const phase = rand() * 6, amp = .7 + rand() * .7;
    let dist = 0;
    for (let k = 0; k < src.length - 1; k++) {
      const [x0, y0] = src[k], [x1, y1] = src[k + 1];
      const len = Math.hypot(x1 - x0, y1 - y0), steps = Math.max(1, Math.round(len / 9));
      const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
      for (let s = k ? 1 : 0; s <= steps; s++) {
        const t = s / steps, d = dist + len * t;
        const w = Math.sin(d * .021 + phase) * amp + Math.sin(d * .067 + phase * 2) * amp * .35;
        out.push([x0 + (x1 - x0) * t + nx * w, y0 + (y1 - y0) * t + ny * w]);
      }
      dist += len;
    }
    return out;
  };
  const stroke = (pts, { w = 3.1, closed = false, dash = null, alpha = .95 } = {}) => {
    const p = path(pts, closed);
    c.save(); c.strokeStyle = INK; c.lineCap = 'round'; c.lineJoin = 'round';
    if (dash) c.setLineDash(dash);
    // A soft halo pass, then the body of the gel line.
    c.globalAlpha = alpha * .22; c.lineWidth = w * 1.9; c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
    c.globalAlpha = alpha; c.lineWidth = w; c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
    c.restore();
  };
  const line = (a, b, o) => stroke([a, b], o);
  const poly = (pts, o) => stroke(pts, { ...o, closed: true });
  const rect = (x, y, w, h, o) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], o);
  const ellipse = (cx, cy, rx, ry, o = {}, a0 = 0, a1 = Math.PI * 2) => {
    const pts = [], n = Math.max(24, Math.round((rx + ry) * Math.abs(a1 - a0) / 14));
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
    stroke(pts, o);
  };
  const bezier = (p0, p1, p2, p3, o) => {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40, m = 1 - t; pts.push([0, 1].map(k => m * m * m * p0[k] + 3 * m * m * t * p1[k] + 3 * m * t * t * p2[k] + t * t * t * p3[k])); }
    stroke(pts, o);
  };
  const arrow = (a, b, o) => {
    line(a, b, o);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), s = 13;
    stroke([[b[0] - Math.cos(ang - .45) * s, b[1] - Math.sin(ang - .45) * s], b, [b[0] - Math.cos(ang + .45) * s, b[1] - Math.sin(ang + .45) * s]], o);
  };
  // Hand lettering: each glyph drifts a little in angle, size, and baseline.
  const write = (text, x, y, { size = 26, serif = false, italic = serif, weight = serif ? 400 : 500, track = 0, alpha = .95 } = {}) => {
    // Lettering must stay legible once the page is seen at product scale.
    size *= serif ? 1.3 : 1.2;
    c.save(); c.fillStyle = INK; c.globalAlpha = alpha;
    c.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${serif ? SERIF : SANS}`;
    let cx = x;
    for (const ch of text) {
      const w = c.measureText(ch).width;
      c.save(); c.translate(cx, y + (rand() - .5) * size * .07); c.rotate((rand() - .5) * .07 + (serif ? -.03 : 0));
      const s = 1 + (rand() - .5) * .07; c.scale(s, s); c.fillText(ch, 0, 0); c.restore();
      cx += w + track + (rand() - .5) * size * .04;
    }
    c.restore(); return cx;
  };
  const dimension = (a, b, label, offset = 28) => {
    const horizontal = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
    const o = horizontal ? [0, offset] : [offset, 0];
    const A = [a[0] + o[0], a[1] + o[1]], B = [b[0] + o[0], b[1] + o[1]];
    line([a[0] + o[0] * .3, a[1] + o[1] * .3], [A[0] + o[0] * .25, A[1] + o[1] * .25], { w: 1.7, alpha: .8 });
    line([b[0] + o[0] * .3, b[1] + o[1] * .3], [B[0] + o[0] * .25, B[1] + o[1] * .25], { w: 1.7, alpha: .8 });
    line(A, B, { w: 1.7, alpha: .85 });
    [A, B].forEach(p => line([p[0] - 7, p[1] + 7], [p[0] + 7, p[1] - 7], { w: 2.2 }));
    if (horizontal) write(label, (A[0] + B[0]) / 2 - label.length * 6, A[1] + 30, { size: 19, track: 2 });
    else { c.save(); c.translate(A[0] + 30, (A[1] + B[1]) / 2 + label.length * 6); c.rotate(-Math.PI / 2); write(label, 0, 0, { size: 19, track: 2 }); c.restore(); }
  };
  return { stroke, line, poly, rect, ellipse, bezier, arrow, write, dimension, rand };
}

function drawPage(c, spread, side) {
  c.clearRect(0, 0, PAGE_W, PAGE_H);
  c.save(); pageClip(c, side === 0); c.clip();
  // The product itself: a white 5 mm dot grid on colored paper.
  c.fillStyle = 'rgba(246,242,234,.62)';
  for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) { const [x, y] = P(i, j); c.beginPath(); c.arc(x, y, 2.35, 0, Math.PI * 2); c.fill(); }
  const k = sketcher(c, 101 + spread * 17 + side * 5);
  const { line, poly, rect, ellipse, bezier, arrow, write, dimension, stroke } = k;
  if (spread === 0 && side === 0) {
    // A pavilion study: elevation with dimensions, then a small plan.
    write('Pavilion, study 01', ...P(3, 3.4), { size: 50, serif: true });
    write('SOUTH ELEVATION  1:50', ...P(3, 5.2), { size: 17, track: 3 });
    const g = (i, j) => P(i, j);
    line(g(2, 22), g(26, 22));
    poly([g(5, 22), g(5, 14), g(14, 8), g(23, 14), g(23, 22)]);
    line(g(3.5, 15), g(14, 7.6)); line(g(14, 7.6), g(24.5, 15));
    rect(...g(7, 16), GRID * 3, GRID * 4); line(g(8.5, 16), g(8.5, 20)); line(g(7, 18), g(10, 18));
    rect(...g(18, 16), GRID * 3, GRID * 4); line(g(19.5, 16), g(19.5, 20)); line(g(18, 18), g(21, 18));
    rect(...g(12.5, 15.5), GRID * 3, GRID * 6.5);
    ellipse(...g(14, 11.6), GRID * 1.1, GRID * 1.1);
    for (let i = 0; i < 9; i++) line(g(2.5 + i * 2.8, 22), g(1.7 + i * 2.8, 22.8), { w: 1.6, alpha: .7 });
    dimension(g(5, 22), g(23, 22), '7 200', 40);
    dimension(g(23, 14), g(23, 22), '3 000', 52);
    write('PLAN', ...P(3, 28.6), { size: 17, track: 3 });
    rect(...g(5, 30), GRID * 18, GRID * 9);
    rect(...g(5.5, 30.5), GRID * 17, GRID * 8, { w: 1.8, alpha: .75 });
    line(g(14, 30.5), g(14, 35)); line(g(5.5, 35), g(10, 35)); line(g(17, 35), g(22.5, 35));
    ellipse(...g(14, 38.5), GRID * 3, GRID * 3, { w: 1.8, dash: [10, 9], alpha: .7 }, Math.PI, Math.PI * 1.5);
    write('keep the roof low.', ...P(16, 41), { size: 32, serif: true });
  } else if (spread === 0 && side === 1) {
    write('Dec 5', ...P(21, 3.4), { size: 34, serif: true });
    write('more light from the north', ...P(3, 7.4), { size: 34, serif: true });
    write('timber, not steel?', ...P(3, 10), { size: 34, serif: true });
    line(P(3, 10.8), P(12, 10.7), { w: 2.2, alpha: .8 });
    arrow(P(4, 12.4), P(8, 14.6));
    write('ask on Friday', ...P(8.6, 15.2), { size: 30, serif: true });
  } else if (spread === 1 && side === 0) {
    // An object in mind: a chair in two orthographic views.
    write('Chair 02', ...P(3, 3.4), { size: 52, serif: true });
    write('FRONT', ...P(3, 6.6), { size: 17, track: 3 }); write('SIDE', ...P(16, 6.6), { size: 17, track: 3 });
    const g = P;
    rect(...g(4, 15), GRID * 8, GRID * .8); line(g(4.5, 15.8), g(4.5, 25)); line(g(11.5, 15.8), g(11.5, 25));
    rect(...g(4.5, 8), GRID * 7, GRID * 5.5); line(g(4.5, 13.5), g(4.5, 15)); line(g(11.5, 13.5), g(11.5, 15));
    for (let i = 0; i < 4; i++) line(g(5.5 + i * 1.7, 9), g(5.5 + i * 1.7, 12.5), { w: 1.8, alpha: .75 });
    line(g(16, 15), g(23, 15)); line(g(16, 15.8), g(23, 15.8)); line(g(16.5, 15.8), g(16.5, 25)); line(g(22.5, 15.8), g(21.5, 25));
    line(g(22.5, 15), g(24.2, 8)); line(g(23.3, 15), g(25, 8)); line(g(24.2, 8), g(25, 8));
    line(g(2, 25), g(27, 25));
    dimension(g(4, 25), g(12, 25), '460', 40);
    dimension(g(16, 25), g(23, 25), '520', 40);
    write('the back leans 12°', ...P(13, 31), { size: 32, serif: true });
    arrow(P(24, 29.6), P(24.9, 12.2));
  } else if (spread === 1 && side === 1) {
    write('what if it folds?', ...P(3, 3.6), { size: 40, serif: true });
    // An isometric box study with hidden edges.
    const o = P(13, 15), a = GRID * 6, b = GRID * 3.4, h = GRID * 5;
    const iso = (x, y, z) => [o[0] + (x - y) * .866, o[1] + (x + y) * .5 - z];
    poly([iso(0, 0, h), iso(a, 0, h), iso(a, b, h), iso(0, b, h)]);
    line(iso(a, 0, h), iso(a, 0, 0)); line(iso(a, b, h), iso(a, b, 0)); line(iso(0, b, h), iso(0, b, 0));
    line(iso(a, 0, 0), iso(a, b, 0)); line(iso(a, b, 0), iso(0, b, 0));
    line(iso(0, 0, h), iso(0, 0, 0), { w: 1.8, dash: [9, 9], alpha: .7 }); line(iso(0, 0, 0), iso(a, 0, 0), { w: 1.8, dash: [9, 9], alpha: .7 }); line(iso(0, 0, 0), iso(0, b, 0), { w: 1.8, dash: [9, 9], alpha: .7 });
    const lid = [iso(0, 0, h), iso(a, 0, h), iso(a, -b * .2, h + b * .95), iso(0, -b * .2, h + b * .95)];
    poly(lid, { w: 2.4 });
    bezier(iso(a * .9, 0, h + 10), iso(a * 1.25, 0, h + 70), iso(a * 1.2, -b * .2, h + b * 1.2), iso(a * .95, -b * .2, h + b * 1.05), { w: 1.8, alpha: .8 });
    write('hinge here', ...P(18.5, 30), { size: 30, serif: true });
    arrow(P(18.2, 29.2), P(15.2, 20.6));
  } else if (spread === 2 && side === 0) {
    write('Notes to myself', ...P(3, 3.6), { size: 52, serif: true });
    const items = ['Take the longer way home.', 'Notice where the light falls.', 'Make something without', 'knowing what it becomes.', 'Call back by Thursday.'];
    const box = [true, true, false, null, false];
    items.forEach((t, i) => {
      const j = 8 + i * 2.6 - (i > 2 ? .9 : 0) + (i > 3 ? .9 : 0);
      if (box[i] !== null) { k.rect(...P(3, j - .6), GRID * .7, GRID * .7, { w: 2.2 }); if (box[i]) stroke([P(3.1, j - .3), P(3.35, j), P(3.9, j - 1)], { w: 2.6 }); }
      write(t, ...P(4.6, j), { size: 34, serif: true });
    });
    line(P(3, 24), P(26, 24), { w: 1.8, alpha: .7 });
    write('Tuesday, somewhere quiet.', ...P(3, 27), { size: 30, serif: true, alpha: .85 });
  } else if (spread === 2 && side === 1) {
    // A mind map built around Veleto's ritual: capture, connect, choose.
    const c0 = P(14, 18);
    ellipse(c0[0], c0[1], GRID * 3.6, GRID * 2.1);
    write('one idea', c0[0] - GRID * 2.5, c0[1] + 13, { size: 38, serif: true });
    const nodes = [[P(6, 8), 'capture'], [P(22.5, 9.5), 'connect'], [P(21, 30), 'choose'], [P(7, 28.5), 'begin again']];
    nodes.forEach(([p, t]) => {
      ellipse(p[0], p[1], GRID * 3.1, GRID * 1.4, { w: 2.4 });
      write(t, p[0] - t.length * 8.6, p[1] + 12, { size: 30, serif: true });
      const ang = Math.atan2(p[1] - c0[1], p[0] - c0[0]);
      arrow([c0[0] + Math.cos(ang) * GRID * 3.6, c0[1] + Math.sin(ang) * GRID * 2.3], [p[0] - Math.cos(ang) * GRID * 3.2, p[1] - Math.sin(ang) * GRID * 1.6], { w: 2.2 });
    });
    write('less noise, more room.', ...P(5, 38), { size: 34, serif: true });
  }
  c.restore();
}

function canvasTexture(canvas, { srgb = true, repeat = null } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

// Paper body: fibers, a darker gutter, rounded fore-edge corners.
function paperTexture(left) {
  const w = 512, h = Math.round(512 * PH / PW), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d'), rand = rng(left ? 7 : 11);
  const img = c.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const v = 232 + rand() * 18; img.data.set([v, v, v, 255], i * 4); }
  c.putImageData(img, 0, 0);
  c.globalAlpha = .07; c.strokeStyle = '#000';
  for (let i = 0; i < 260; i++) { const x = rand() * w, y = rand() * h, a = rand() * Math.PI; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); c.stroke(); }
  c.globalAlpha = 1;
  const gx = left ? w : 0, g = c.createLinearGradient(gx, 0, left ? w - w * .16 : w * .16, 0);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(.35, 'rgba(0,0,0,.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'destination-in';
  roundedRect(c, 0, 0, w, h, left ? CORNER / PW * w : 0, left ? 0 : CORNER / PW * w); c.fillStyle = '#fff'; c.fill();
  return canvasTexture(cv);
}

// Stacked sheets seen from the fore edge, head, and tail.
function edgeTexture() {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 512;
  const c = cv.getContext('2d'), rand = rng(5);
  for (let y = 0; y < 512; y++) { const v = 205 + rand() * 40 - (y % 4 === 0 ? 26 : 0); c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(0, y, 64, 1); }
  for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(0,0,0,${.05 + rand() * .08})`; c.fillRect(rand() * 64, 0, 1 + rand() * 3, 512); }
  return canvasTexture(cv, { repeat: [3, 1 / PB] });
}

// Soft-touch cover grain, used as a bump map.
function grainTexture() {
  const small = document.createElement('canvas'); small.width = small.height = 192;
  const s = small.getContext('2d'), rand = rng(3), img = s.createImageData(192, 192);
  for (let i = 0; i < 192 * 192; i++) { const v = 118 + rand() * 30; img.data.set([v, v, v, 255], i * 4); }
  s.putImageData(img, 0, 0);
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const c = cv.getContext('2d'); c.imageSmoothingEnabled = true; c.drawImage(small, 0, 0, 512, 512);
  c.globalAlpha = .35; c.drawImage(small, 0, 0, 192, 192, 0, 0, 1024, 1024);
  return canvasTexture(cv, { srgb: false, repeat: [1.6, 1.6] });
}

function contactShadowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const c = cv.getContext('2d'); c.filter = 'blur(14px)'; c.fillStyle = '#000';
  roundedRect(c, 34, 34, 188, 188, 14, 14); c.fill();
  return canvasTexture(cv);
}

// A board with square spine corners and rounded fore-edge corners, softly bevelled.
function boardGeometry() {
  const b = .012, w = BW - b * 2, h = BH - b * 2, r = CORNER - b, s = .015;
  const shape = new THREE.Shape();
  shape.moveTo(b + s, -h / 2); shape.lineTo(b + w - r, -h / 2); shape.quadraticCurveTo(b + w, -h / 2, b + w, -h / 2 + r);
  shape.lineTo(b + w, h / 2 - r); shape.quadraticCurveTo(b + w, h / 2, b + w - r, h / 2);
  shape.lineTo(b + s, h / 2); shape.quadraticCurveTo(b, h / 2, b, h / 2 - s); shape.lineTo(b, -h / 2 + s); shape.quadraticCurveTo(b, -h / 2, b + s, -h / 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth: T - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 10 });
  g.rotateX(-Math.PI / 2); g.translate(0, -(T - b * 2) / 2, 0);
  return g;
}

// The page block, with a morph target that lifts its top into the open-page curve.
function blockGeometry() {
  const shape = new THREE.Shape(), x0 = GUTTER, x1 = GUTTER + PW, h = PH / 2, r = CORNER, n = 40;
  shape.moveTo(x0, -h);
  for (let i = 1; i <= n; i++) shape.lineTo(x0 + (x1 - r - x0) * i / n, -h);
  shape.quadraticCurveTo(x1, -h, x1, -h + r); shape.lineTo(x1, h - r); shape.quadraticCurveTo(x1, h, x1 - r, h);
  for (let i = n - 1; i >= 0; i--) shape.lineTo(x0 + (x1 - r - x0) * i / n, h);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: PB, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); g.translate(0, T, 0);
  const pos = g.attributes.position, morph = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), f = (y - T) / PB;
    morph.set([x, y + curve(clamp((x - x0) / PW, 0, 1)) * f, z], i * 3);
  }
  g.morphAttributes.position = [new THREE.BufferAttribute(morph, 3)];
  return g;
}

function leafGeometry(left = false, segments = 56) {
  const g = new THREE.PlaneGeometry(PW, PH, segments, 2);
  g.rotateX(-Math.PI / 2); g.translate((left ? -1 : 1) * (GUTTER + PW / 2), 0, 0);
  const pos = g.attributes.position, morph = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); morph.set([x, curve(clamp((Math.abs(x) - GUTTER) / PW, 0, 1)), pos.getZ(i)], i * 3); }
  g.morphAttributes.position = [new THREE.BufferAttribute(morph, 3)];
  return g;
}

// The ribbon leaves the block at the tail and lies across the table, ending in a swallowtail.
function ribbonGeometry() {
  const w = .1, rows = [];
  const path = new THREE.CurvePath();
  const start = new THREE.Vector3(0, T + PB * .55, PH / 2 - .12);
  const exit = new THREE.Vector3(0, T + PB * .5, PH / 2 + .01);
  const land = new THREE.Vector3(0, .003, PH / 2 + .26);
  path.add(new THREE.LineCurve3(start, exit));
  path.add(new THREE.CubicBezierCurve3(exit, new THREE.Vector3(0, T + PB * .35, PH / 2 + .1), new THREE.Vector3(0, .003, PH / 2 + .12), land));
  path.add(new THREE.LineCurve3(land, new THREE.Vector3(0, .003, PH / 2 + .78)));
  const pts = path.getSpacedPoints(48);
  const pos = [], idx = [];
  pts.forEach(p => { pos.push(-w / 2, p.y, p.z, w / 2, p.y, p.z); rows.push(p); });
  const last = pts.length - 1, notch = pts[last].clone(); notch.z -= .075;
  pos.push(0, notch.y, notch.z);
  for (let i = 0; i < last - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const L = (last - 1) * 2, C = pts.length * 2;
  idx.push(L, L + 2, C, L, C, L + 1, C, L + 3, L + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function rounded(w, h, d, r = .055) { return new RoundedBoxGeometry(w, h, d, 3, r); }

export function createAtelier(mount, { onFailure = () => {}, onInteract = () => {}, reduced = false, capture = false } = {}) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: capture, powerPreference: 'low-power' });
  if (!context) throw new Error('Graphics unavailable');
  const constrained = !capture && (innerWidth < 700 || (navigator.deviceMemory && navigator.deviceMemory <= 4));
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true, preserveDrawingBuffer: capture, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, constrained ? 1.5 : 2)); renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const FOV = 22;
  const camera = new THREE.PerspectiveCamera(FOV, 1, .1, 90);
  const pmrem = new THREE.PMREMGenerator(renderer); const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, .04); scene.environment = env.texture; scene.environmentIntensity = .5; room.dispose(); pmrem.dispose();

  // Soft north-window light from the upper left, a gentle fill, and a rim to find the bevels.
  scene.add(new THREE.HemisphereLight(0xfbf8f3, 0x2a2a2a, .55));
  const key = new THREE.DirectionalLight(0xfff3e4, 2.5); key.position.set(-4, 9, 3.5); key.castShadow = true;
  const sm = capture ? 2048 : constrained ? 512 : 1024;
  key.shadow.mapSize.set(sm, sm); Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 25 });
  key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 4;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xe8eeff, .45); fill.position.set(6, 3, 2); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, .7); rim.position.set(2, 4, -7); scene.add(rim);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ color: 0x0c0a09, opacity: .3, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  const stage = new THREE.Group(); scene.add(stage);
  const book = new THREE.Group(); stage.add(book);

  const grain = grainTexture(), edgeTex = edgeTexture(), paperR = paperTexture(false), paperL = paperTexture(true), shadowTex = contactShadowTexture();
  const coverMat = new THREE.MeshPhysicalMaterial({ color: palette.maroon.cover, roughness: .74, metalness: 0, sheen: .22, sheenRoughness: .55, sheenColor: new THREE.Color('#5c5a57'), bumpMap: grain, bumpScale: 1.4 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: palette.maroon.edge, roughness: .95, map: edgeTex });
  const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
  const paperMatR = new THREE.MeshStandardMaterial({ color: palette.maroon.paper, roughness: .92, map: paperR, alphaTest: .5 });
  const paperMatL = paperMatR.clone(); paperMatL.map = paperL;
  const ribbonMat = new THREE.MeshPhysicalMaterial({ color: palette.maroon.ribbon, roughness: .5, sheen: 1, sheenRoughness: .35, sheenColor: new THREE.Color('#ffffff'), side: THREE.DoubleSide });
  const mesh = (geometry, material, parent, pos) => { const m = new THREE.Mesh(geometry, material); if (pos) m.position.set(...pos); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x000000, map: shadowTex, transparent: true, opacity: .55, depthWrite: false }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = .002; book.add(contact);

  const boardGeom = boardGeometry();
  mesh(boardGeom, coverMat, book, [0, T / 2, 0]);
  const frontPivot = new THREE.Group(); frontPivot.position.set(0, T + PB / 2, 0); book.add(frontPivot);
  mesh(boardGeom, coverMat, frontPivot, [0, PB / 2 + T / 2, 0]);
  const spine = mesh(rounded(.1, 2 * T + PB, BH, .045), coverMat, book, [-.005, (2 * T + PB) / 2, 0]);
  const blockGeom = blockGeometry();
  const rightBlock = mesh(blockGeom, [hiddenMat, edgeMat], book);
  const leftBlock = mesh(blockGeom, [hiddenMat, edgeMat], book);

  const ribbon = mesh(ribbonGeometry(), ribbonMat, book); ribbon.castShadow = true;

  // Ink artwork: one canvas per page, redrawn once the brand fonts are ready.
  const scale = constrained ? .75 : 1;
  const pages = Array.from({ length: 4 }, (_, s) => [0, 1].map(side => {
    const cv = document.createElement('canvas'); cv.width = Math.round(PAGE_W * scale); cv.height = Math.round(PAGE_H * scale);
    const draw = () => { const c = cv.getContext('2d'); c.setTransform(scale, 0, 0, scale, 0, 0); drawPage(c, s, side); };
    draw(); const texture = canvasTexture(cv); return { draw, texture };
  }));
  const textures = pages.map(p => p.map(x => x.texture));
  const fontsReady = (document.fonts ? Promise.all([
    document.fonts.load(`italic 400 40px ${SERIF}`), document.fonts.load(`500 20px ${SANS}`),
  ]).catch(() => {}) : Promise.resolve()).then(() => { if (disposed) return; pages.flat().forEach(p => { p.draw(); p.texture.needsUpdate = true; }); invalidate(); });

  const leafR = leafGeometry(false), leafL = leafGeometry(true);
  const rightPage = mesh(leafR, paperMatR, book, [0, TOP + .0015, 0]);
  const leftPage = mesh(leafL, paperMatL, book, [0, TOP + .0015, 0]);
  const inkMat = map => new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: .55, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const leftInk = mesh(leafL, inkMat(textures[0][0]), book, [0, TOP + .0035, 0]);
  const rightInk = mesh(leafR, inkMat(textures[0][1]), book, [0, TOP + .0035, 0]);
  leftInk.castShadow = rightInk.castShadow = false;

  // A segmented leaf, deformed around the gutter on every animation frame.
  const turnGeom = leafGeometry(false); turnGeom.morphAttributes = {};
  const curved = leafGeometry(false).morphAttributes.position[0].array;
  const base = Float32Array.from(curved);
  const turnPaperMat = paperMatR.clone(); turnPaperMat.side = THREE.DoubleSide;
  const turnPaper = mesh(turnGeom, turnPaperMat, book, [0, TOP + .006, 0]);
  const turnInk = mesh(turnGeom.clone(), new THREE.MeshStandardMaterial({ map: textures[0][1], roughness: .55, transparent: true, side: THREE.FrontSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), book, [0, TOP + .008, 0]); turnInk.castShadow = false;
  const turnBackInk = mesh(turnGeom.clone(), new THREE.MeshStandardMaterial({ map: textures[1][0], roughness: .55, transparent: true, side: THREE.BackSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), book, [0, TOP + .008, 0]); turnBackInk.castShadow = false;
  const backUV = turnBackInk.geometry.attributes.uv; for (let i = 0; i < backUV.count; i++) backUV.setX(i, 1 - backUV.getX(i));

  // The companion pen: a lathed body so the profile reads as one turned object.
  const pen = new THREE.Group(); stage.add(pen); pen.scale.setScalar(.74);
  const white = new THREE.MeshPhysicalMaterial({ color: '#f1eee7', roughness: .38, clearcoat: .55, clearcoatRoughness: .3 });
  const metal = new THREE.MeshStandardMaterial({ color: '#cfd1d0', roughness: .22, metalness: .92 });
  const profile = [[0, 1.63], [.045, 1.625], [.066, 1.6], [.071, 1.55], [.073, 1.4], [.073, -.68], [.071, -.72], [.0725, -.76], [.073, -1.45], [.069, -1.46]].map(([r, y]) => new THREE.Vector2(r, y));
  mesh(new THREE.LatheGeometry(profile, 40), white, pen);
  mesh(new THREE.LatheGeometry([[.069, -1.46], [.066, -1.55], [.042, -1.7], [.022, -1.78], [.016, -1.8], [.008, -1.83], [0, -1.835]].map(([r, y]) => new THREE.Vector2(r, y)), 40), metal, pen);
  mesh(rounded(.034, .78, .032, .012), metal, pen, [.09, 1.12, 0]);
  mesh(rounded(.11, .045, .036, .012), metal, pen, [.04, 1.48, 0]);

  let state = { color: 'maroon', open: false, spread: 0, view: 'cover', zoom: 1 };
  let open = 0, spread = 0, pendingSpread = 0, turning = null, viewBlend = 0, zoom = 1;
  let rotY = reduced ? -.25 : -.44, targetY = -.25, rotX = 0, targetX = 0;
  let raf = 0, last = 0, active = true, disposed = false, settled = 0;
  const targetColor = new THREE.Color(), target = new THREE.Vector3(0, .1, 0), dir = new THREE.Vector3();
  const resize = () => { const { width, height } = mount.getBoundingClientRect(); renderer.setSize(width, height, false); frameCamera(width, height); invalidate(); };
  function frameCamera(w = mount.clientWidth, h = mount.clientHeight) {
    const aspect = w / Math.max(h, 1), e = smooth(open);
    const viewH = lerp(4.9, 6.0, e) * lerp(1, .64, viewBlend);
    const fit = Math.max(aspect < 1.08 ? 1.12 : 1, lerp(5.2, 6.3, e) / (viewH * aspect));
    const dist = viewH * fit / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    dir.set(lerp(lerp(3.2, .9, e), 2, viewBlend), lerp(10.5, 12.5, e), lerp(6.2, 5.4, e)).normalize();
    camera.aspect = aspect; camera.zoom = zoom;
    camera.position.copy(target).addScaledVector(dir, dist); camera.lookAt(target); camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize); observer.observe(mount);
  const visibleObserver = new IntersectionObserver(([entry]) => { active = entry.isIntersecting; if (active) invalidate(); }, { rootMargin: '120px' }); visibleObserver.observe(mount);
  const visibility = () => { if (!document.hidden) invalidate(); }; document.addEventListener('visibilitychange', visibility);
  function setState(next, immediate = false) { state = { ...state, ...next }; pendingSpread = state.spread; if (!state.open) { turning = null; spread = pendingSpread; } if (immediate) { open = state.open ? 1 : 0; spread = pendingSpread; turning = null; viewBlend = state.view === 'pen' ? 1 : 0; zoom = state.zoom; rotY = targetY; rotX = targetX; } settled = 0; invalidate(); }
  function invalidate() { if (!raf && !disposed && active && !document.hidden) raf = requestAnimationFrame(tick); }
  function tick(time) {
    raf = 0; if (disposed || !active || document.hidden) return; const dt = Math.min((time - last) / 1000 || .016, .05); last = time;
    const rate = reduced || capture ? 1 : 1 - Math.exp(-dt * 7);
    open = lerp(open, state.open ? 1 : 0, rate * .8); if (Math.abs(open - (state.open ? 1 : 0)) < .0004) open = state.open ? 1 : 0;
    viewBlend = lerp(viewBlend, state.view === 'pen' ? 1 : 0, rate); zoom = lerp(zoom, state.zoom, rate); rotY = lerp(rotY, targetY, rate); rotX = lerp(rotX, targetX, rate);
    if (state.open && open > .95 && !turning && spread !== pendingSpread) turning = { from: spread, to: spread + Math.sign(pendingSpread - spread), t: 0 };
    if (turning) { turning.t += reduced || capture ? 1 : dt * 1.4; if (turning.t >= 1) { spread = turning.to; turning = null; } }
    const e = smooth(open);
    frontPivot.rotation.z = e * Math.PI;
    // Pages relax into their open curve only once the cover is nearly flat.
    const lift = smooth(clamp((open - .55) / .45, 0, 1));
    [rightBlock, leftBlock, rightPage, leftPage, rightInk, leftInk].forEach(m => { m.morphTargetInfluences[0] = lift; });
    const reveal = clamp((open - .82) / .18, 0, 1);
    leftBlock.visible = leftPage.visible = leftInk.visible = open > .82;
    leftBlock.scale.x = -reveal; leftPage.scale.x = leftInk.scale.x = reveal;
    rightPage.visible = rightInk.visible = open > .3;
    // When open, the spine flattens beneath the gutter instead of rising between the pages.
    spine.scale.y = lerp(1, T / (2 * T + PB), e); spine.position.y = lerp((2 * T + PB) / 2, T / 2, e);
    ribbon.position.x = lerp(.42, 0, e);
    contact.scale.set(lerp(BW, BW * 2, e) + .55, BH + .6, 1); contact.position.x = lerp(BW / 2, 0, e);
    book.position.set(-BW / 2 * (1 - e) - viewBlend * 8, 0, 0);
    stage.rotation.set(rotX, rotY, 0);
    book.visible = viewBlend < .999;
    const cv = palette[state.color];
    [[coverMat, cv.cover], [edgeMat, cv.edge], [ribbonMat, cv.ribbon], [paperMatR, cv.paper], [paperMatL, cv.paper], [turnPaperMat, cv.paper]].forEach(([m, col]) => { targetColor.set(col); m.color.lerp(targetColor, capture ? 1 : rate); });
    leftInk.material.map = textures[spread][0]; rightInk.material.map = textures[turning ? turning.to : spread][1];
    if (turning) {
      const forward = turning.to > turning.from, t = turning.t, angle = (forward ? t : 1 - t) * Math.PI;
      const pos = turnPaper.geometry.attributes.position, ipos = turnInk.geometry.attributes.position, bpos = turnBackInk.geometry.attributes.position;
      turnInk.material.map = textures[forward ? turning.from : turning.to][1];
      turnBackInk.material.map = textures[forward ? turning.to : turning.from][0];
      leftInk.material.map = textures[forward ? turning.from : turning.to][0];
      const ca = Math.cos(angle), sa = Math.sin(angle);
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3], by = base[i * 3 + 1] * ca, bz = base[i * 3 + 2], u = (bx - GUTTER) / PW;
        const bend = Math.sin(Math.PI * t) * Math.sin(u * Math.PI) * .38 + by;
        const x = bx * ca - bend * sa, y = bx * sa + bend * ca;
        pos.setXYZ(i, x, y, bz); ipos.setXYZ(i, x, y + .002, bz); bpos.setXYZ(i, x, y + .002, bz);
      }
      pos.needsUpdate = ipos.needsUpdate = bpos.needsUpdate = true;
      turnPaper.geometry.computeVertexNormals(); turnInk.geometry.computeVertexNormals(); turnBackInk.geometry.computeVertexNormals();
    }
    turnPaper.visible = turnInk.visible = turnBackInk.visible = !!turning && open > .95;
    pen.position.set(lerp(1.9 + e * 1, 0, viewBlend), .073 * .74, lerp(-.35, .1, Math.max(e, viewBlend)));
    pen.rotation.set(Math.PI / 2, 0, lerp(-.25, -.95, viewBlend));
    frameCamera();
    renderer.render(scene, camera);
    const busy = Math.abs(open - (state.open ? 1 : 0)) > .001 || Math.abs(viewBlend - (state.view === 'pen' ? 1 : 0)) > .001 || Math.abs(zoom - state.zoom) > .001 || Math.abs(rotY - targetY) > .001 || Math.abs(rotX - targetX) > .001 || turning || spread !== pendingSpread || settled < 70;
    settled++; if (busy) invalidate();
  }
  let pointer = null;
  const down = e => { if (e.button !== 0) return; pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, dragged: false, type: e.pointerType }; if (e.pointerType !== 'touch') renderer.domElement.setPointerCapture(e.pointerId); onInteract(); };
  const move = e => { if (!pointer || pointer.id !== e.pointerId) return; const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y; if (pointer.type === 'touch' && !pointer.dragged) { if (Math.abs(e.clientY - pointer.startY) > Math.abs(e.clientX - pointer.startX) + 5) { pointer = null; return; } if (Math.abs(e.clientX - pointer.startX) < 8) return; pointer.dragged = true; renderer.domElement.setPointerCapture(e.pointerId); } targetY += dx * .007; targetX = clamp(targetX + dy * .003, -.15, .28); pointer.x = e.clientX; pointer.y = e.clientY; settled = 0; invalidate(); };
  const up = e => { if (renderer.domElement.hasPointerCapture(e.pointerId)) renderer.domElement.releasePointerCapture(e.pointerId); pointer = null; };
  renderer.domElement.addEventListener('pointerdown', down); renderer.domElement.addEventListener('pointermove', move); renderer.domElement.addEventListener('pointerup', up); renderer.domElement.addEventListener('pointercancel', up);
  const contextLost = e => { e.preventDefault(); onFailure('The interactive view is unavailable. Static viewing is ready.'); }; renderer.domElement.addEventListener('webglcontextlost', contextLost);
  resize();
  return {
    setState, reset() { targetY = -.25; targetX = 0; state.zoom = 1; settled = 0; invalidate(); }, rotate(d) { targetY += d * .18; settled = 0; invalidate(); },
    async snapshot(next) { await fontsReady; setState(next, true); for (let i = 0; i < 5; i++) { await new Promise(requestAnimationFrame); tick(performance.now()); } return renderer.domElement.toDataURL('image/png'); },
    dispose() { disposed = true; cancelAnimationFrame(raf); observer.disconnect(); visibleObserver.disconnect(); document.removeEventListener('visibilitychange', visibility); renderer.domElement.removeEventListener('webglcontextlost', contextLost); scene.traverse(o => { o.geometry?.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); }); textures.flat().forEach(t => t.dispose()); [grain, edgeTex, paperR, paperL, shadowTex].forEach(t => t.dispose()); env.dispose(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
