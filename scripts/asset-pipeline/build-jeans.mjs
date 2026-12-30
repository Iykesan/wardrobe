/**
 * Builds a detailed pair of straight-leg jeans for
 * wardrope-fashion-mannequin-v1. Original project geometry.
 *
 *   npx tsx scripts/asset-pipeline/build-jeans.mjs
 *
 * The denim is one surface per leg with folds and seams in its shape. Pockets,
 * waistband, belt loops, stitches and metal are separate pieces laid on that
 * surface. Fades are vertex greys, so the garment can still take any color.
 */
import { mkdir, writeFile } from "node:fs/promises";
import * as THREE from "three";
import { createMannequin } from "../../src/features/preview/mannequin.ts";
import { optimizeGlb, writeGlb } from "./glb.mjs";
import { TAU, V, addDisc, addGrid, addStitches, bump, clamp, finish, lerp, mirrored, smoothstep, weave } from "./parts.mjs";

const OUTPUT = new URL("../../public/models/", import.meta.url);

// ---------------------------------------------------------------- surface

const HEM = 0.3;
const WAIST = 4.13;
const BAND = 0.17;
const CROTCH = 3.02;
// [height, centre x, half width, half depth, forward offset] of one leg.
const LEG = [
  [0.3, 0.37, 0.25, 0.275, 0.02], [0.7, 0.37, 0.25, 0.27, -0.02], [1.2, 0.37, 0.262, 0.285, -0.055],
  [1.7, 0.37, 0.28, 0.295, -0.035], [2.2, 0.37, 0.295, 0.31, 0.0], [2.7, 0.372, 0.34, 0.37, -0.01],
  [3.05, 0.375, 0.385, 0.42, -0.035], [3.4, 0.36, 0.4, 0.44, -0.035], [3.7, 0.31, 0.435, 0.445, -0.035],
  [3.95, 0.25, 0.47, 0.435, -0.03], [4.13, 0.21, 0.49, 0.43, -0.025],
];
const curves = [1, 2, 3, 4].map((column) => {
  // Monotone cubic interpolation keeps the outline free of ripples.
  const ys = LEG.map((ring) => ring[0]);
  const vs = LEG.map((ring) => ring[column]);
  const slopes = ys.slice(1).map((y, i) => (vs[i + 1] - vs[i]) / (y - ys[i]));
  const tangents = ys.map((_, i) => (i === 0 ? slopes[0] : i === ys.length - 1 ? slopes.at(-1) : slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2));
  return (y) => {
    const at = clamp(y, ys[0], ys.at(-1));
    const i = Math.min(ys.findLastIndex((value) => value <= at), ys.length - 2);
    const h = ys[i + 1] - ys[i];
    const t = (at - ys[i]) / h;
    return (2 * t ** 3 - 3 * t ** 2 + 1) * vs[i] + (t ** 3 - 2 * t ** 2 + t) * h * tangents[i]
      + (-2 * t ** 3 + 3 * t ** 2) * vs[i + 1] + (t ** 3 - t ** 2) * h * tangents[i + 1];
  };
});

/**
 * Outline of one leg. `angle` is 0 at the outer side, a quarter turn at the
 * front, half a turn at the inner side. Above the crotch each leg is a D shape
 * whose flat side is the middle of the body, so the pair closes into one hip.
 */
function outline(angle, y) {
  const [centre, width, depth, forward] = curves.map((curve) => curve(y));
  const x = centre + Math.cos(angle) * width;
  const legZ = Math.sin(angle) * depth;
  const hip = smoothstep(y, CROTCH - 0.12, CROTCH + 0.16);
  if (hip === 0) return V(Math.max(0.004, x), y, legZ + forward);
  const across = Math.max(0, x);
  const total = centre + width;
  const hipZ = depth * (1 - Math.min(1, across / total) ** 2.4) ** (1 / 2.4);
  // Where the outline runs along the middle, slide between front and back.
  const wall = Math.acos(clamp(-centre / width, -1, 1));
  const turned = Math.abs(angle > Math.PI ? angle - TAU : angle);
  const facing = turned <= wall ? Math.sign(Math.sin(angle)) : Math.sign(Math.sin(angle)) * (Math.PI - turned) / Math.max(1e-6, Math.PI - wall);
  return V(lerp(Math.max(0.004, x), across, hip), y, lerp(legZ, hipZ * facing, hip) + forward);
}

const noise = (a, b, seed) => Math.sin(a * 2.1 + seed) * Math.sin(b * 1.7 + seed * 2.3) + 0.5 * Math.sin(a * 4.3 - b * 2.9 + seed * 1.1);
const turn = (angle, target) => Math.atan2(Math.sin(angle - target), Math.cos(angle - target));

/** Folds as [depth, greyness], both signed; positive stands out and fades. */
function folds(angle, y, side) {
  const front = turn(angle, Math.PI / 2);
  const back = turn(angle, -Math.PI / 2);
  let height = 0;
  let fade = 0;
  // Whiskers fan out from the crotch across the front of the thigh.
  for (let i = 0; i < 4; i++) {
    const line = 3.42 - i * 0.12 - (0.1 + i * 0.05) * (front + 0.3) + 0.015 * Math.sin(front * 5 + i + side);
    const reach = smoothstep(front, -1.35, -0.7) * (1 - smoothstep(front, 0.3, 1.1));
    height += 0.011 * bump(y - line, 0.035) * reach;
    fade += 0.17 * bump(y - line, 0.03) * reach;
  }
  // Creases gather behind the knee.
  for (let i = 0; i < 5; i++) {
    const line = 2.2 - i * 0.12 + 0.1 * back * (i % 2 ? 1 : -1) + 0.02 * Math.sin(back * 4 + i * 2 + side);
    const reach = bump(back, 0.95);
    height += 0.016 * bump(y - line, 0.04) * reach;
    fade += 0.12 * bump(y - line, 0.03) * reach;
  }
  // The cloth stacks where it meets the shoe.
  for (let i = 0; i < 4; i++) {
    const line = 0.52 + i * 0.15 + 0.045 * Math.sin(angle * 2 + i * 1.9 + side) + 0.02 * Math.sin(angle * 3 - i);
    const reach = (0.6 + 0.4 * Math.sin(angle + i * 2.2 + side)) * (1 - i * 0.18);
    height += 0.022 * bump(y - line, 0.05) * reach;
    fade += 0.08 * bump(y - line, 0.035) * reach;
  }
  // Long, soft drape down the leg.
  height += 0.007 * noise(angle * 1.5, y * 1.6, side * 2 + 1) * smoothstep(3.6 - y, 0, 0.8);
  // Wear on the thigh, the knee and the seat.
  fade += 0.3 * bump(front, 0.62) * bump(y - 2.75, 0.62) + 0.2 * bump(front, 0.5) * bump(y - 1.72, 0.3);
  fade += 0.2 * bump(back, 0.6) * bump(y - 3.25, 0.32);
  fade += 0.03 * noise(angle * 3, y * 5, side + 4);
  return [height, fade];
}

const frontPocket = (x) => 3.62 + 0.36 * (1 - clamp((x - 0.36) / 0.36, 0, 1) ** 2.2) ** (1 / 1.5);
const yoke = (x) => 3.66 + 0.16 * clamp(x / 0.7, 0, 1);

/** Seam ridges and recesses, as [depth, greyness]. */
function seams(angle, y, point) {
  let height = 0;
  let fade = 0;
  const outer = Math.abs(turn(angle, 0)) * 0.28;
  const inner = Math.abs(turn(angle, Math.PI)) * 0.28;
  // One edge of the outseam and inseam lies over the other.
  for (const [distance, active] of [[outer, 1], [inner, y < CROTCH ? 1 : 0]]) {
    height += active * (0.008 * bump(distance, 0.022) - 0.006 * bump(distance - 0.035, 0.012));
    fade += active * (0.1 * bump(distance, 0.012) - 0.3 * bump(distance - 0.032, 0.014));
  }
  if (y > CROTCH) {
    const middle = Math.abs(point.x);
    height -= 0.014 * bump(middle, 0.02);
    fade -= 0.35 * bump(middle, 0.014);
  }
  if (Math.sin(angle) > 0.02 && point.x > 0.36) {
    const opening = y - frontPocket(point.x);
    // Inside the pocket opening the cloth sits lower.
    height -= 0.02 * smoothstep(opening, -0.012, 0.02);
    fade -= 0.4 * bump(opening - 0.012, 0.022);
  }
  if (Math.sin(angle) < -0.02) {
    const edge = y - yoke(point.x);
    height += 0.009 * smoothstep(edge, -0.02, 0.005);
    fade += 0.08 * bump(edge - 0.02, 0.02) - 0.3 * bump(edge + 0.015, 0.016);
  }
  // Turned-up hem.
  height += 0.012 * (1 - smoothstep(y, HEM + 0.085, HEM + 0.105));
  fade += 0.18 * bump(y - HEM, 0.022) - 0.25 * bump(y - HEM - 0.112, 0.014);
  // Under the waistband.
  fade -= 0.3 * bump(y - (WAIST - BAND - 0.012), 0.02);
  return [height, fade];
}

function rawNormal(angle, y) {
  const e = 0.01;
  const around = outline(angle + e, y).sub(outline(angle - e, y));
  const up = outline(angle, Math.min(WAIST, y + e)).sub(outline(angle, Math.max(HEM, y - e)));
  const normal = around.cross(up).negate();
  return normal.lengthSq() < 1e-14 ? V(Math.cos(angle), 0, Math.sin(angle)) : normal.normalize();
}

function surface(angle, y, side, lift = 0) {
  const base = outline(angle, y);
  const normal = rawNormal(angle, y);
  if (normal.x * Math.cos(angle) + normal.z * Math.sin(angle) < 0) normal.negate();
  // Close to the middle of the body the cloth faces straight ahead, so that the
  // two halves meet on the centre line whatever is added on top.
  if (y > CROTCH) {
    normal.x *= smoothstep(base.x, 0, 0.05);
    normal.normalize();
  }
  const [foldHeight, foldFade] = folds(angle, y, side);
  const [seamHeight, seamFade] = seams(angle, y, base);
  const quiet = 1 - smoothstep(y, 3.5, 3.9);
  const point = base.addScaledVector(normal, foldHeight * quiet + seamHeight + lift);
  if (y > CROTCH) point.x = Math.max(0, point.x);
  return { point, normal, fade: 0.62 + foldFade + seamFade };
}

/** The angle at which the front or back of a leg passes a given x. */
function angleAt(x, y, back = false) {
  let low = 0;
  let high = Math.PI * 0.98;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (outline(middle, y).x > x) low = middle; else high = middle;
  }
  return back ? TAU - (low + high) / 2 : (low + high) / 2;
}

// ---------------------------------------------------------------- meshes

const pieces = { denim: [], thread: [], metal: [], leather: [] };

const UV_SCALE = 1 / 0.42; // one weave tile every 0.42 units
const COLUMNS = 128;
const heights = [];
for (let y = HEM; y < WAIST - BAND + 0.03;) {
  heights.push(y);
  // Rows are closer together where there is more detail.
  y += y < HEM + 0.14 || (y > 3.5) ? 0.014 : y < 1.15 || (y > 1.6 && y < 2.35) || y > 2.95 ? 0.022 : 0.032;
}
for (const side of [-1, 1]) {
  const rows = heights.map((y) => Array.from({ length: COLUMNS + 1 }, (_, column) => {
    const angle = Math.PI + column / COLUMNS * TAU; // the texture seam is the inseam
    const result = surface(angle, y, side);
    return { ...result, uv: [angle * 0.3 * UV_SCALE, y * UV_SCALE] };
  }));
  // The hem folds inwards, so the leg opening has thickness.
  const inside = [0.03, 0.12].map((rise) => rows[0].map((entry, column) => {
    const angle = Math.PI + column / COLUMNS * TAU;
    return { ...surface(angle, HEM + rise, side, -0.03), fade: 0.3, uv: entry.uv };
  }));
  addGrid(pieces.denim, [inside[1], inside[0], ...rows], {
    side,
    // Drop the hidden wall between the legs above the crotch.
    skip: (row, column) => row > 2 && heights[row - 2] > CROTCH + 0.32
      && [column, column + 1].every((c) => outline(Math.PI + c / COLUMNS * TAU, heights[row - 2]).x <= 0),
  });
}

/** A flat piece laid on the surface. `shape(u, v)` returns [x, y]. */
function addPatch(list, shape, { side, back = false, lift = 0.016, columns = 28, rows = 28, fade = () => 0 }) {
  const at = (u, v, height) => {
    const [x, y] = shape(u, v);
    const result = surface(angleAt(Math.max(0.002, x), y, back), y, side, height);
    return { ...result, fade: result.fade + fade(u, v), uv: [x * UV_SCALE, y * UV_SCALE] };
  };
  const grid = [];
  for (let row = -1; row <= rows + 1; row++) {
    const v = clamp(row / rows, 0, 1);
    const line = [];
    for (let column = -1; column <= columns + 1; column++) {
      const u = clamp(column / columns, 0, 1);
      const border = row < 0 || column < 0 || row > rows || column > columns;
      line.push(at(u, v, border ? -0.004 : lift));
    }
    grid.push(line);
  }
  // Angles run from the outside in at the front and the other way at the back.
  addGrid(list, grid, { side: back ? side : -side });
  list.at(-1).points.forEach((point) => { point.x = Math.abs(point.x) * side; });
}

const pathOn = (steps, locate, side, { back = false, lift = 0 } = {}) => Array.from({ length: steps + 1 }, (_, i) => {
  const [x, y] = locate(i / steps);
  return surface(angleAt(Math.max(0.002, x), y, back), y, side, lift);
});

// Back pocket: straight sides and a pointed lower edge.
const POCKET = { x: 0.37, half: 0.185, top: 3.6, bottom: 3.2, point: 0.07 };
const pocketShape = (inset) => (u, v) => {
  const across = lerp(-1, 1, u) * (POCKET.half - inset) * lerp(0.86, 1, v);
  const low = POCKET.bottom + inset - POCKET.point * (1 - Math.abs(lerp(-1, 1, u))) + inset * 0.3;
  return [POCKET.x + across, lerp(low, POCKET.top - inset, v)];
};

for (const side of [-1, 1]) {
  const edgeFade = (u, v) => 0.12 * Math.max(bump(u, 0.05), bump(1 - u, 0.05), bump(v, 0.05), bump(1 - v, 0.05));
  addPatch(pieces.denim, pocketShape(0), { side, back: true, lift: 0.02, fade: edgeFade });
  for (const inset of [0.014, 0.038]) {
    const shape = pocketShape(inset);
    addStitches(pieces.thread, pathOn(90, (t) => (t < 1 / 3 ? shape(0, 1 - t * 3) : t < 2 / 3 ? shape(t * 3 - 1, 0) : shape(1, t * 3 - 2)), side, { back: true, lift: 0.021 }), side);
  }
  addStitches(pieces.thread, pathOn(30, (t) => shapeTop(t, 0.045), side, { back: true, lift: 0.021 }), side);
  // A shallow double curve across the pocket.
  for (const drop of [0, 0.028]) {
    addStitches(pieces.thread, pathOn(50, (t) => [POCKET.x + lerp(-0.165, 0.165, t), 3.44 - drop - 0.045 * Math.abs(Math.sin(t * TAU))], side, { back: true, lift: 0.021 }), side);
  }

  // Yoke, centre back, outseam, pocket openings and hem.
  for (const offset of [0.016, 0.042]) {
    addStitches(pieces.thread, pathOn(60, (t) => { const x = lerp(0.03, 0.685, t); return [x, yoke(x) + offset]; }, side, { back: true }), side);
    addStitches(pieces.thread, pathOn(60, (t) => {
      const x = lerp(0.37, 0.705, t);
      return [x - offset * 0.55, frontPocket(x) - offset * 0.85];
    }, side), side);
  }
  addStitches(pieces.thread, Array.from({ length: 200 }, (_, i) => surface(TAU - 0.17, lerp(HEM + 0.12, WAIST - BAND, i / 199), side)), side);
  for (const x of side > 0 ? [0.02, 0.046] : []) {
    addStitches(pieces.thread, pathOn(60, (t) => [x, lerp(CROTCH + 0.32, WAIST - BAND, t)], side, { back: true }), side);
  }
  addStitches(pieces.thread, Array.from({ length: 121 }, (_, i) => surface(i / 120 * TAU, HEM + 0.08, side)), side);
}
function shapeTop(t, down) {
  const [x] = pocketShape(0.014)(t, 1);
  return [x, POCKET.top - down];
}

// Coin pocket, tucked into the right-hand pocket opening.
addPatch(pieces.denim, (u, v) => {
  const x = lerp(0.47, 0.6, u);
  return [x, lerp(frontPocket(x) + 0.004, 3.9, v)];
}, { side: -1, lift: 0.012, columns: 12, rows: 12, fade: () => 0.05 });
addStitches(pieces.thread, pathOn(20, (t) => [lerp(0.475, 0.595, t), 3.88], -1, { lift: 0.013 }), -1);

// Fly: a flap over the centre line, closed with a J of stitches.
addPatch(pieces.denim, (u, v) => {
  const y = lerp(3.36, WAIST - BAND + 0.01, v);
  return [lerp(0.0, 0.125 * Math.sqrt(clamp((y - 3.35) / 0.12, 0, 1)), u), y];
}, { side: 1, lift: 0.011, columns: 10, rows: 40 });
for (const inset of [0.012, 0.036]) {
  addStitches(pieces.thread, pathOn(70, (t) => {
    const y = lerp(WAIST - BAND, 3.36 + inset, t);
    return [Math.max(0.004, 0.125 * Math.sqrt(clamp((y - 3.35 - inset * 0.8) / 0.12, 0, 1)) - inset), y];
  }, 1, { lift: 0.012 }), 1);
}

// Waistband: one closed band around both sides, thicker than the denim below.
const BAND_COLUMNS = 160;
/** Goes once around the waist; 0 is the centre front, a half is the back. */
function waist(t, y, lift) {
  const half = t < 0.5 ? 1 : -1;
  const s = t < 0.5 ? t * 2 : 2 - t * 2;
  const wall = Math.acos(clamp(-curves[0](y) / curves[1](y), -1, 1));
  const angle = lerp(wall, -wall, s);
  const base = outline((angle + TAU) % TAU, y);
  if (s < 1e-6 || s > 1 - 1e-6) base.x = 0;
  const e = 1e-3;
  const before = outline((lerp(wall, -wall, clamp(s - e, 0, 1)) + TAU) % TAU, y);
  const after = outline((lerp(wall, -wall, clamp(s + e, 0, 1)) + TAU) % TAU, y);
  const along = after.sub(before);
  const normal = V(-along.z, 0, along.x).normalize();
  if (normal.x * base.x + normal.z * (base.z + 0.03) < 0) normal.negate();
  if (base.x < 0.012) normal.set(0, 0, Math.sign(base.z));
  base.addScaledVector(normal, lift);
  return { point: V(base.x * half, base.y, base.z), normal: V(normal.x * half, 0, normal.z) };
}
const LOW = WAIST - BAND;
const bandProfile = [[LOW + 0.01, -0.012], [LOW, 0.012], [LOW + 0.008, 0.024], [LOW + 0.05, 0.027], [LOW + 0.085, 0.028], [LOW + 0.12, 0.027], [WAIST - 0.008, 0.023], [WAIST, 0.01], [WAIST - 0.006, -0.012], [LOW + 0.02, -0.014]];
addGrid(pieces.denim, bandProfile.map(([y, lift], row) => Array.from({ length: BAND_COLUMNS + 1 }, (_, i) => ({
  ...waist(i / BAND_COLUMNS, y, lift),
  uv: [y * UV_SCALE, i / BAND_COLUMNS * 3.6 * UV_SCALE],
  fade: row > 7 ? 0.3 : 0.62 + 0.18 * bump(y - WAIST, 0.02) + 0.12 * bump(y - LOW, 0.015) + 0.03 * noise(i * 0.3, y * 20, 2),
}))), { side: -1 });
pieces.denim.at(-1).points.forEach((point) => { point.x *= -1; });
for (const y of [LOW + 0.022, WAIST - 0.022]) {
  addStitches(pieces.thread, Array.from({ length: 240 }, (_, i) => waist(i / 239, y, 0.026)), 1);
}

/** A strip standing on the waistband, such as a belt loop or the brand patch. */
function addStrip(list, t, width, profile, { fade, uvScale = UV_SCALE } = {}) {
  const span = width / 3.6;
  addGrid(list, profile.map(([y, lift]) => [-1, -1, -0.8, 0, 0.8, 1, 1].map((u, i) => ({
    ...waist((t + u * span / 2 + 1) % 1, clamp(y, LOW, WAIST), lift - (i === 0 || i === 6 ? 0.014 : 0)),
    uv: [u * width * uvScale / 2, y * uvScale],
    ...(fade && { fade: fade(u, y) }),
  })).map((entry) => { entry.point.y = y; return entry; })), { side: 1 });
}
for (const t of [0.105, 0.27, 0.5, 0.73, 0.895]) {
  addStrip(pieces.denim, t, 0.062, [[LOW - 0.045, 0.006], [LOW - 0.04, 0.022], [LOW - 0.01, 0.03], [LOW + 0.03, 0.046], [LOW + 0.085, 0.05], [WAIST - 0.03, 0.046], [WAIST - 0.002, 0.034], [WAIST + 0.006, 0.02], [WAIST + 0.004, 0.0]], { fade: (u) => 0.66 + 0.14 * Math.abs(u) });
  for (const u of [-0.019, 0.019]) {
    addStitches(pieces.thread, Array.from({ length: 12 }, (_, i) => {
      const y = lerp(LOW - 0.03, WAIST - 0.012, i / 11);
      const entry = waist((t + u / 3.6 + 1) % 1, clamp(y, LOW, WAIST), lerp(0.024, 0.05, Math.sin(Math.PI * clamp(i / 11, 0, 1)) ** 0.6));
      entry.point.y = y;
      return entry;
    }), 1, { radius: 0.0045 });
  }
}
addStrip(pieces.leather, 0.4, 0.27, [[LOW + 0.012, 0.022], [LOW + 0.016, 0.037], [LOW + 0.085, 0.039], [WAIST - 0.016, 0.037], [WAIST - 0.012, 0.022]]);

const button = waist(0.004, LOW + BAND / 2, 0.028);
addDisc(pieces.metal, button.point, V(0, 0, 1), 0.05, 0.024);
for (const side of [-1, 1]) {
  for (const [x, dy] of [[0.385, -0.035], [0.685, -0.03]]) {
    const y = Math.min(frontPocket(x) + dy, LOW - 0.03);
    const at = surface(angleAt(x, y), y, side, 0.002);
    addDisc(pieces.metal, mirrored(at.point, side), mirrored(at.normal, side), 0.017, 0.011);
  }
}

// ---------------------------------------------------------------- finish

const fixed = { extras: { fixedColor: true }, doubleSided: true };
const meshes = [
  finish("jeans.denim", pieces.denim, 0, { uvs: true, colors: true }),
  finish("jeans.thread", pieces.thread, 1),
  finish("jeans.metal", pieces.metal, 2),
  finish("jeans.leather", pieces.leather, 3),
];

// Refuse to write jeans that the body would show through.
const body = createMannequin();
body.updateMatrixWorld(true);
const cloth = new THREE.BufferGeometry().setFromPoints(meshes[0].points).setIndex(meshes[0].triangles.flat());
const clothMesh = new THREE.Mesh(cloth, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
let exposed = 0;
for (const name of ["left.thigh", "right.thigh", "left.lowerLeg", "right.lowerLeg"]) {
  const part = body.getObjectByName(name);
  const position = part.geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 3) {
    const local = V().fromBufferAttribute(position, i);
    if (local.y < 0.5 || local.y > 3.85 || Math.hypot(local.x, local.z) < 0.01) continue;
    const ray = new THREE.Raycaster(part.localToWorld(local.clone()), V(local.x, 0, local.z).normalize());
    if (ray.intersectObject(clothMesh).length === 0) exposed++;
  }
}
if (meshes.some((mesh) => mesh.points.some((point) => !Number.isFinite(point.lengthSq())))) throw new Error("A piece has invalid points.");
if (exposed > 0) throw new Error(`${exposed} points on the legs are not covered.`);

const glb = await optimizeGlb(writeGlb({
  generator: "wardrobe build-jeans",
  meshes,
  materials: [
    { name: "denim", doubleSided: true, normalTexture: { index: 1, scale: 0.7 }, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.92 } },
    { name: "thread", ...fixed, pbrMetallicRoughness: { baseColorFactor: [0.6, 0.27, 0.07, 1], metallicFactor: 0, roughnessFactor: 0.7 } },
    { name: "metal", ...fixed, pbrMetallicRoughness: { baseColorFactor: [0.6, 0.38, 0.22, 1], metallicFactor: 0.9, roughnessFactor: 0.38 } },
    { name: "leather", ...fixed, pbrMetallicRoughness: { baseColorFactor: [0.27, 0.13, 0.06, 1], metallicFactor: 0, roughnessFactor: 0.75 } },
  ],
  images: await weave(),
  textures: [{ source: 0, sampler: 0 }, { source: 1, sampler: 0 }],
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
}));
await mkdir(OUTPUT, { recursive: true });
await writeFile(new URL("jeans.glb", OUTPUT), glb);
console.log(`jeans.glb: ${(glb.length / 1024).toFixed(0)} KiB`, meshes.map((mesh) => `${mesh.name} ${mesh.triangles.length}`).join(", "));
