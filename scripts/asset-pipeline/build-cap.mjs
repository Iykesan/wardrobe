/**
 * Builds a six-panel baseball cap for wardrope-fashion-mannequin-v1. Original
 * project geometry.
 *
 *   npx tsx scripts/asset-pipeline/build-cap.mjs
 *
 * The crown is one surface with the panel seams in its shape. The peak, the
 * strap, stitches, eyelets, button and buckle are separate pieces.
 */
import { writeFile } from "node:fs/promises";
import * as THREE from "three";
import { createMannequin } from "../../src/features/preview/mannequin.ts";
import { optimizeGlb, writeGlb } from "./glb.mjs";
import { TAU, V, addDisc, addGrid, addStitches, bump, clamp, finish, lerp, smoothstep, weave } from "./parts.mjs";

const OUTPUT = new URL("../../public/models/", import.meta.url);
const pieces = { cloth: [], thread: [], metal: [] };
const UV = 1 / 0.2; // one weave tile every 0.2 units

// ----------------------------------------------------------------- crown

// The rim is an ellipse around the forehead, a little lower at the back.
const RIM = { y: 7.07, width: 0.378, depth: 0.392, z: -0.022, drop: 0.05 };
const TOP = 7.625;
const OPENING = { half: 0.36, height: 0.17 };
/** Angles run from the front (0) through the wearer's left to the back. */
const around = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const fromBack = (angle) => Math.abs(around(angle - Math.PI));
const rimHeight = (angle) => RIM.y - RIM.drop * (1 - Math.cos(angle)) / 2;
/** How far the lower edge is cut away above the strap. */
const cutaway = (angle) => {
  const across = fromBack(angle) / OPENING.half;
  return across >= 1 ? 0 : OPENING.height * (1 - across ** 2.6) ** (1 / 2.6);
};

function crownBase(angle, y) {
  const rim = rimHeight(angle);
  const t = clamp((y - rim) / (TOP - rim), 0, 1);
  // The two front panels are stiff and stand up straighter than the back.
  const front = (1 + Math.cos(angle)) / 2;
  const power = lerp(2.25, 2.65, front);
  const radius = (1 - t ** power) ** (1 / power);
  const lean = lerp(-0.012, 0.018, front) * Math.sin(Math.PI * Math.min(1, t * 1.3));
  return V(Math.sin(angle) * RIM.width * (radius + lean), y, Math.cos(angle) * RIM.depth * (radius + lean) + RIM.z);
}
/** Position by share of the way from the edge (0) to the top (1). */
function crown(angle, v, lift = 0) {
  const start = rimHeight(angle) + cutaway(angle);
  // Rows crowd towards the top, where the surface turns flat.
  const y = lerp(start, TOP, Math.sin(clamp(v, 0, 1) * Math.PI / 2));
  const e = 1e-3;
  const point = crownBase(angle, y);
  const across = crownBase(angle + e, y).sub(crownBase(angle - e, y));
  const up = crownBase(angle, Math.min(TOP - 1e-6, y + e)).sub(crownBase(angle, y - e));
  let normal = across.cross(up).normalize();
  if (!Number.isFinite(normal.x) || y > TOP - 0.004) normal = V(0, 1, 0);
  if (normal.x * point.x + normal.z * (point.z - RIM.z) + normal.y < 0) normal.negate();
  // Distance to the nearest of six seams, measured along the cloth.
  const sixth = TAU / 6;
  const spread = Math.hypot(point.x, point.z - RIM.z);
  const seam = Math.abs(around((angle % sixth + sixth) % sixth - (((angle % sixth + sixth) % sixth) > sixth / 2 ? sixth : 0))) * spread;
  const puff = 0.008 * smoothstep(seam, 0, 0.12) * smoothstep(spread, 0.02, 0.2);
  const groove = -0.007 * bump(seam, 0.007) + 0.003 * bump(seam - 0.017, 0.01);
  const edge = v < 0.12 ? 0.004 * (1 - smoothstep(v, 0.05, 0.12)) : 0;
  const slack = 0.004 * Math.sin(angle * 5 + 1) * Math.sin(v * 7) * (1 - Math.cos(angle)) / 2;
  point.addScaledVector(normal, puff + groove + edge + slack + lift);
  const fade = 0.86 - 0.42 * bump(seam, 0.007) + 0.07 * bump(seam - 0.018, 0.01) + 0.12 * bump(v, 0.03) - 0.08 * bump(v - 0.13, 0.02);
  return { point, normal, fade, y };
}

const COLUMNS = 240;
const ROWS = 56;
const angleOf = (column) => {
  // Columns gather around the opening at the back, so its curve stays smooth.
  const t = column / COLUMNS * TAU;
  return t + 0.28 * Math.sin(t);
};
const clothRow = (v, lift, shade) => Array.from({ length: COLUMNS + 1 }, (_, column) => {
  const angle = angleOf(column);
  const { point, fade, y } = crown(angle, v, lift);
  return { point, fade: shade ?? fade, uv: [angle * 0.38 * UV, y * 1.25 * UV] };
});
addGrid(pieces.cloth, [
  clothRow(0.3, -0.022, 0.3), clothRow(0.14, -0.022, 0.3), clothRow(0.02, -0.02, 0.4), clothRow(0, -0.009, 0.7),
  ...Array.from({ length: ROWS + 1 }, (_, row) => clothRow(row / ROWS, 0)),
], { side: -1 });
pieces.cloth.at(-1).points.forEach((point) => { point.x *= -1; });

const stitch = { length: 0.02, gap: 0.011, radius: 0.0023 };
const path = (steps, locate) => Array.from({ length: steps + 1 }, (_, i) => locate(i / steps));
for (let panel = 0; panel < 6; panel++) {
  const angle = panel * TAU / 6;
  for (const side of [-1, 1]) {
    addStitches(pieces.thread, path(60, (t) => {
      const v = lerp(0.1, 0.9, t);
      const { point } = crown(angle, v);
      return crown(angle + side * 0.017 / Math.max(0.06, Math.hypot(point.x, point.z - RIM.z)), v);
    }), 1, stitch);
  }
  // An embroidered eyelet high on every panel.
  const middle = crown(angle + TAU / 12, 0.55, 0.001);
  const right = V(0, 1, 0).cross(middle.normal).normalize();
  const up = middle.normal.clone().cross(right);
  const ring = (r, h) => Array.from({ length: 28 }, (_, i) => ({
    point: middle.point.clone().addScaledVector(right, Math.cos(i / 28 * TAU) * r * (1 + 0.05 * (i % 2)))
      .addScaledVector(up, Math.sin(i / 28 * TAU) * r * (1 + 0.05 * (i % 2))).addScaledVector(middle.normal, h),
  }));
  addGrid(pieces.thread, [ring(0.024, -0.004), ring(0.022, 0.004), ring(0.017, 0.006), ring(0.012, 0.004), ring(0.0105, -0.002)], { closed: true });
  addGrid(pieces.cloth, [ring(0.0112, 0.001), ring(0.0001, 0.001)].map((row) => row.map((entry) => ({ ...entry, fade: 0.1 }))), { closed: true });
}
for (const v of [0.045, 0.12]) addStitches(pieces.thread, path(400, (t) => crown(angleOf(t * COLUMNS), v)), 1, stitch);

// ------------------------------------------------------------------ peak

const PEAK = { angle: 1.17, reach: 0.4, half: 0.372, bend: 0.085, slope: 0.075, thick: 0.011 };
/** `u` runs across from -1 to 1 and `v` from the crown (0) to the edge (1). */
function peak(u, v) {
  const angle = u * PEAK.angle;
  const inner = crownBase(angle, rimHeight(angle) + 0.012);
  const outer = V(
    crownBase(PEAK.angle, RIM.y).x * Math.sin(u * Math.PI / 2),
    0,
    crownBase(PEAK.angle, RIM.y).z + (RIM.depth + RIM.z + PEAK.reach - crownBase(PEAK.angle, RIM.y).z) * Math.abs(Math.cos(u * Math.PI / 2)) ** 0.72,
  );
  const x = lerp(inner.x, outer.x, v);
  const z = lerp(inner.z, outer.z, v);
  // Curved across like a tile, and tilted down towards the front.
  // It thins out to nothing where its two ends meet the crown.
  const reach = Math.hypot(x - inner.x, z - inner.z);
  const y = inner.y - PEAK.bend * (x / PEAK.half) ** 2 * smoothstep(reach, 0, 0.16) - PEAK.slope * (reach / PEAK.reach) ** 1.3;
  return V(x, y, z);
}
function peakAt(u, v, lift) {
  const e = 2e-3;
  const [u0, u1, v0, v1] = [clamp(u - e, -1, 1), clamp(u + e, -1, 1), clamp(v - e, 0, 1), clamp(v + e, 0, 1)];
  const normal = peak(u, v1).sub(peak(u, v0)).cross(peak(u1, v).sub(peak(u0, v))).normalize();
  if (!Number.isFinite(normal.x)) normal.set(0, 1, 0);
  if (normal.y < 0) normal.negate();
  return { point: peak(u, v).addScaledVector(normal, lift), normal };
}
const LINES = [0.24, 0.38, 0.52, 0.66, 0.8, 0.93];
const PEAK_COLUMNS = 96;
const spreadU = (column) => Math.sin((column / PEAK_COLUMNS - 0.5) * Math.PI) * 0.35 + (column / PEAK_COLUMNS * 2 - 1) * 0.65;
const peakRow = (v, lift, shade) => Array.from({ length: PEAK_COLUMNS + 1 }, (_, column) => {
  const u = spreadU(column);
  const dent = LINES.reduce((sum, line) => sum + bump(v - line, 0.012), 0);
  const { point } = peakAt(u, v, lift - Math.sign(lift) * 0.0025 * dent);
  return { point, fade: shade * (1 - 0.22 * dent), uv: [point.x * UV, point.z * UV] };
});
const steps = Array.from({ length: 65 }, (_, i) => i / 64);
addGrid(pieces.cloth, [
  ...steps.map((v) => peakRow(v * 0.985, PEAK.thick, 0.86)),
  peakRow(0.996, PEAK.thick * 0.75, 0.96), peakRow(1, PEAK.thick * 0.2, 0.98), peakRow(1, -PEAK.thick * 0.3, 0.9), peakRow(0.996, -PEAK.thick * 0.8, 0.8),
  ...steps.toReversed().map((v) => peakRow(v * 0.985, -PEAK.thick, 0.72)),
], { side: 1 });
for (const v of LINES) {
  for (const lift of [PEAK.thick, -PEAK.thick]) {
    addStitches(pieces.thread, path(160, (t) => {
      const at = peakAt(lerp(-0.985, 0.985, t), v, lift);
      if (lift < 0) at.normal.negate();
      return at;
    }), 1, stitch);
  }
}

// ----------------------------------------------------------------- strap

/** The strap closes the gap at the back; `s` runs from -1 to 1 across it. */
const strapAt = (s, y, lift) => {
  const angle = Math.PI + s * (OPENING.half + 0.12);
  const base = crownBase(angle, rimHeight(angle) + y);
  const normal = V(Math.sin(angle), 0, Math.cos(angle));
  return { point: base.addScaledVector(normal, lift), normal };
};
const strip = (from, to, low, high, lift, thick) => {
  const profile = [[low, lift - thick], [low, lift], [lerp(low, high, 0.5), lift + 0.002], [high, lift], [high, lift - thick], [low, lift - thick]];
  addGrid(pieces.cloth, profile.map(([y, out]) => Array.from({ length: 41 }, (_, i) => {
    const s = lerp(from, to, i / 40);
    return { ...strapAt(s, y, out), uv: [s * 0.18 * UV, y * UV], fade: 0.86 };
  })), { side: 1 });
};
strip(-1, 1, 0.012, 0.072, 0.0, 0.01);
strip(-0.95, 0.35, 0.014, 0.07, 0.013, 0.009);
for (const y of [0.02, 0.064]) addStitches(pieces.thread, path(60, (t) => strapAt(lerp(-0.93, 0.33, t), y, 0.0145)), 1, stitch);
// Metal buckle: a rounded frame around the strap.
const frame = [];
for (let i = 0; i < 40; i++) {
  const turned = i / 40 * TAU;
  const box = (value) => Math.sign(value) * Math.abs(value) ** 0.35;
  frame.push({ s: 0.36 + 0.085 * box(Math.cos(turned)), y: 0.042 + 0.042 * box(Math.sin(turned)) });
}
addGrid(pieces.metal, Array.from({ length: 8 }, (_, j) => frame.map(({ s, y }) => {
  const turned = j / 7 * TAU;
  const out = 1 + 0.13 * Math.cos(turned);
  return strapAt(0.36 + (s - 0.36) * out, 0.042 + (y - 0.042) * out, 0.019 + 0.0055 * Math.sin(turned));
})), { closed: true });

// Covered button on top.
addDisc(pieces.cloth, V(0, TOP - 0.004, RIM.z), V(0, 1, 0.0001).normalize(), 0.034, 0.02);

// ---------------------------------------------------------------- finish

const meshes = [
  finish("cap.cloth", pieces.cloth, 0, { uvs: true, colors: true }),
  finish("cap.thread", pieces.thread, 1),
  finish("cap.metal", pieces.metal, 2),
];
if (meshes.some((mesh) => mesh.points.some((point) => !Number.isFinite(point.lengthSq())))) throw new Error("A piece has invalid points.");

// Refuse to write a cap that the head would show through.
const head = createMannequin().getObjectByName("head");
const cloth = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(meshes[0].points).setIndex(meshes[0].triangles.flat()), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const position = head.geometry.getAttribute("position");
let exposed = 0;
for (let i = 0; i < position.count; i++) {
  const point = V().fromBufferAttribute(position, i);
  const outwards = point.clone().sub(V(0, 7, RIM.z)).normalize();
  if (point.y < RIM.y + 0.02 || (fromBack(Math.atan2(point.x, point.z)) < OPENING.half + 0.1 && point.y < RIM.y + OPENING.height)) continue;
  if (new THREE.Raycaster(point, outwards).intersectObject(cloth).length === 0) exposed++;
}
if (exposed > 0) throw new Error(`${exposed} points on the head are not covered.`);

const glb = await optimizeGlb(writeGlb({
  generator: "wardrobe build-cap",
  meshes,
  materials: [
    { name: "cotton", doubleSided: true, normalTexture: { index: 1, scale: 0.5 }, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.9 } },
    { name: "thread", doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.6 } },
    { name: "metal", doubleSided: true, extras: { fixedColor: true }, pbrMetallicRoughness: { baseColorFactor: [0.55, 0.5, 0.42, 1], metallicFactor: 0.9, roughnessFactor: 0.35 } },
  ],
  images: await weave({ ribs: 30, dark: 0.2, relief: 1.2 }),
  textures: [{ source: 0, sampler: 0 }, { source: 1, sampler: 0 }],
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
}));
await writeFile(new URL("cap.glb", OUTPUT), glb);
console.log(`cap.glb: ${(glb.length / 1024).toFixed(0)} KiB`, meshes.map((mesh) => `${mesh.name} ${mesh.triangles.length}`).join(", "));
