/**
 * What sets the detailed T-shirt apart from the plainer tops: a closer neckline
 * with a ribbed collar, folds in the cloth, stitched hems and a jersey knit.
 */
import sharp from "sharp";
import * as THREE from "three";
import { optimizeGlb, writeGlb } from "./glb.mjs";
import { TAU, V, addGrid, addStitches, bump, clamp, finish, lerp, smoothstep } from "./parts.mjs";

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Smooths values measured around a loop, given as [angle, value] pairs. */
function loop(samples, harmonics = 4) {
  const bins = 48;
  const values = Array.from({ length: bins }, (_, bin) => {
    const centre = bin / bins * TAU;
    let [sum, weight] = [0, 0];
    for (const [angle, value] of samples) {
      const w = bump(wrap(angle - centre), 0.12);
      sum += w * value;
      weight += w;
    }
    return sum / weight;
  });
  const terms = Array.from({ length: harmonics + 1 }, (_, k) => ["cos", "sin"].map((wave) =>
    values.reduce((sum, value, bin) => sum + value * Math[wave](k * bin / bins * TAU), 0) * (k === 0 ? 1 : 2) / bins));
  return (angle) => terms.reduce((sum, [a, b], k) => sum + a * Math.cos(k * angle) + b * Math.sin(k * angle), 0);
}
/** The outermost value in each direction. */
function extremes(samples, better, bins = 64) {
  const best = new Map();
  for (const [angle, value] of samples) {
    const bin = Math.round((wrap(angle) / TAU + 1) * bins) % bins;
    if (!best.has(bin) || better(value, best.get(bin)[1])) best.set(bin, [angle, value]);
  }
  return [...best.values()];
}

// Creases as [start, end, width, height]. Torso creases run through [angle
// from the front, height]; mirrored to the other side with small changes.
const TORSO_CREASES = [
  [[1.12, 5.12], [0.62, 4.45], 0.045, 0.02], [[1.2, 5.0], [0.86, 4.1], 0.05, 0.022], [[1.0, 5.3], [0.35, 4.95], 0.04, 0.013],
  [[1.32, 4.8], [1.12, 3.75], 0.05, 0.022], [[0.5, 4.5], [0.42, 3.65], 0.06, 0.017], [[0.12, 4.35], [0.2, 3.65], 0.06, 0.012],
  [[1.6, 4.45], [0.95, 4.02], 0.04, 0.016], [[1.5, 4.22], [0.8, 3.88], 0.035, 0.012],
  [[2.05, 5.1], [2.45, 4.35], 0.05, 0.022], [[1.95, 4.9], [2.2, 3.85], 0.055, 0.022], [[2.2, 5.3], [2.75, 4.9], 0.045, 0.014],
  [[2.7, 4.7], [2.62, 3.65], 0.06, 0.018], [[3.05, 4.5], [3.0, 3.65], 0.06, 0.013], [[1.65, 4.3], [2.3, 4.0], 0.04, 0.014],
];
// Sleeve creases run through [angle around the arm, distance from the shoulder];
// the angle is 0 on the outside, positive towards the front.
const SLEEVE_CREASES = [
  [[2.3, 0.42], [0.7, 0.72], 0.035, 0.013], [[2.4, 0.62], [0.5, 0.98], 0.035, 0.012], [[1.6, 0.35], [0.2, 0.5], 0.04, 0.01],
  [[-2.3, 0.45], [-0.8, 0.78], 0.035, 0.013], [[-2.4, 0.7], [-0.6, 1.0], 0.035, 0.011], [[-1.5, 0.35], [-0.3, 0.55], 0.04, 0.009],
];

/** Height and shade of a set of creases at a place on the cloth. */
function creases(list, angle, along, radius, seed) {
  let height = 0;
  let fade = 0;
  list.forEach(([from, to, width, depth], i) => {
    const wobble = (k) => 1 + 0.25 * Math.sin(seed * 3.1 + i * 2.7 + k);
    const direction = [(to[0] - from[0]) * radius, to[1] - from[1]];
    const offset = [wrap(angle - from[0]) * radius, along - from[1]];
    const length = Math.hypot(...direction);
    const t = (offset[0] * direction[0] + offset[1] * direction[1]) / length ** 2;
    if (t < -0.2 || t > 1.2) return;
    // Slightly bent, strongest near the start, gone at both ends.
    const bend = 0.03 * Math.sin(t * 4 + i + seed);
    const aside = (offset[0] * direction[1] - offset[1] * direction[0]) / length - bend;
    const strength = smoothstep(t, -0.12, 0.2) * (1 - smoothstep(t, 0.45, 1.1)) * wobble(0);
    const w = width * (0.8 + 0.7 * clamp(t, 0, 1)) * wobble(1);
    height += depth * strength * (bump(aside, w) - 0.35 * bump(aside - w * 2, w));
    fade += depth * strength * (2.5 * bump(aside, w * 0.8) - 9 * bump(aside - w * 1.7, w * 0.9) - 4 * bump(aside + w * 1.8, w));
  });
  return [height, fade];
}

export function addTShirtDetails(mesh, keys, { armAxis, shoulder, armCoordinates, smoothNormals }) {
  const { points, triangles } = mesh;
  const isSleeve = (point) => smoothstep(Math.abs(point.x), 0.74, 0.98) * smoothstep(point.y, 4.45, 4.6);

  // ------------------------------------------------------------ neckline
  const angleOf = (point) => Math.atan2(point.x, point.z);
  const spread = (point) => Math.hypot(point.x, point.z);
  const neck = points.filter((point) => point.y > 5.4 && spread(point) < 0.6);
  const edge = extremes(neck.map((point) => [angleOf(point), point]), (a, b) => a.y - 0.5 * spread(a) > b.y - 0.5 * spread(b), 40);
  const oldRadius = loop(edge.map(([angle, point]) => [angle, spread(point)]), 8);
  const oldHeight = loop(edge.map(([angle, point]) => [angle, point.y]), 8);
  /** The new edge: a crew neck lying close to the base of the neck. */
  const rim = (angle) => {
    const back = (1 - Math.cos(angle)) / 2;
    return V(Math.sin(angle) * 0.335, 6.04 + 0.255 * (1 - (1 - back) ** 2.6), Math.cos(angle) * lerp(0.315, 0.27, back));
  };
  for (const point of points) {
    if (point.y < 5.2 || spread(point) > 0.9) continue;
    const angle = angleOf(point);
    const old = V(Math.sin(angle) * oldRadius(angle), oldHeight(angle), Math.cos(angle) * oldRadius(angle));
    const pull = 1 - smoothstep(point.distanceTo(old), 0.05, 0.42);
    if (pull > 0) point.addScaledVector(rim(angle).sub(old), pull);
  }

  // --------------------------------------------------------------- folds
  mesh.colors = points.map((point) => {
    const side = Math.sign(point.x) || 1;
    const sleeve = isSleeve(point);
    const angle = Math.abs(angleOf(point));
    const quiet = 1 - smoothstep(point.y, 5.35, 5.6);
    // The halves differ a little, so they are blended across the middle.
    const half = smoothstep(point.x, -0.08, 0.08);
    const [left, right] = [-1, 1].map((seed) => creases(TORSO_CREASES, angle, point.y, 0.62, seed));
    const [height, fade] = left.map((value, i) => lerp(value, right[i], half) * quiet * (1 - sleeve));
    // A slow wave makes the lower edge swing a little.
    const swing = 0.014 * Math.sin(angleOf(point) * 5 + 1) * (1 - smoothstep(point.y, 3.6, 4.6)) * (1 - sleeve);
    const { along, angle: turned } = armCoordinates(point, side);
    const [armHeight, armFade] = creases(SLEEVE_CREASES, turned, along, 0.3, side + 2).map((value) => value * sleeve);
    const outwards = V(point.x, 0, point.z).normalize();
    const fromArm = point.clone().sub(shoulder(side).addScaledVector(armAxis(side), along)).normalize();
    point.addScaledVector(outwards, 1.3 * height + swing).addScaledVector(fromArm, 1.3 * armHeight);
    return clamp(0.86 + 1.3 * fade + armFade, 0.5, 1);
  });
  mesh.normals = smoothNormals(points, triangles, keys);

  // ------------------------------------------------------------ stitches
  const surface = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(points).setIndex(triangles.flat()), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const thread = [];
  const stitch = { length: 0.026, gap: 0.012, radius: 0.0032 };
  const hit = (origin, direction, choose) => {
    const found = choose(new THREE.Raycaster(origin, direction).intersectObject(surface));
    if (!found) return null;
    const normal = found.face.normal.clone();
    return { point: found.point, normal: normal.dot(direction) > 0 ? normal.negate() : normal };
  };
  const first = (hits) => hits[0];
  const around = (count, locate) => Array.from({ length: count + 1 }, (_, i) => locate(i / count * TAU)).filter(Boolean);

  const body = points.filter((point) => point.y < 4.3 && isSleeve(point) < 0.5);
  const hem = loop(extremes(body.map((point) => [angleOf(point), point.y]), (a, b) => a < b), 6);
  for (const up of [0.075, 0.1]) {
    addStitches(thread, around(500, (angle) => {
      const inwards = V(-Math.sin(angle), 0, -Math.cos(angle));
      return hit(V(0, hem(angle) + up, 0).addScaledVector(inwards, -2), inwards, first);
    }), 1, stitch);
  }
  for (const side of [-1, 1]) {
    const cuffPoints = points.filter((point) => point.x * side > 0.8 && point.y < 5.4 && isSleeve(point) > 0.9).map((point) => armCoordinates(point, side));
    const cuff = loop(extremes(cuffPoints.map(({ angle, along }) => [angle, along]), (a, b) => a > b, 32), 3);
    const axis = armAxis(side);
    const across = V(side * Math.cos(Math.PI / 12), Math.sin(Math.PI / 12), 0);
    for (const up of [0.07, 0.095]) {
      addStitches(thread, around(260, (angle) => {
        const outwards = across.clone().multiplyScalar(Math.cos(angle)).add(V(0, 0, Math.sin(angle)));
        const origin = shoulder(side).addScaledVector(axis, cuff(angle) - up);
        const found = hit(origin, outwards, (hits) => hits.filter(({ distance }) => distance < hits[0].distance + 0.07).at(-1));
        found?.normal.negate();
        return found;
      }), 1, stitch);
    }
  }

  // -------------------------------------------------------------- collar
  // The slope of the cloth next to the neckline, away from the neck.
  const nearby = points.map((point) => [angleOf(point), point]).filter(([angle, point]) => {
    const distance = point.y > 5.4 ? point.distanceTo(rim(angle)) : 1;
    return distance > 0.09 && distance < 0.17 && spread(point) > spread(rim(angle)) - 0.02;
  });
  const slopes = [0, 1].map((axis) => loop(nearby.map(([angle, point]) => {
    const start = rim(angle);
    return [angle, axis === 0 ? spread(point) - spread(start) : point.y - start.y];
  }), 5));
  const frame = (angle) => {
    const down = V(Math.sin(angle) * slopes[0](angle), slopes[1](angle), Math.cos(angle) * slopes[0](angle)).normalize();
    const tangent = rim(angle + 1e-3).sub(rim(angle - 1e-3)).normalize();
    const normal = tangent.cross(down).normalize();
    if (normal.y < 0) normal.negate();
    return { down, normal };
  };
  const BAND = 0.095;
  const RIBS = 150;
  // [distance down from the edge, height above the cloth, shade]
  const profile = [
    [0.05, -0.034, 0.5], [0.012, -0.026, 0.6], [-0.006, -0.008, 0.82], [-0.006, 0.008, 0.95], [0.008, 0.019, 0.95], [0.03, 0.023, 0.92],
    [0.055, 0.023, 0.92], [0.08, 0.021, 0.92], [BAND, 0.016, 0.9], [BAND + 0.005, 0.004, 0.62], [BAND + 0.004, -0.02, 0.5],
  ];
  const columns = RIBS * 4;
  const collar = [];
  addGrid(collar, profile.map(([distance, lift, shade], row) => Array.from({ length: columns }, (_, column) => {
    const angle = column / columns * TAU;
    const { down, normal } = frame(angle);
    const rib = row > 1 && row < 9 ? Math.cos(column / 4 * TAU) : 0;
    return { point: rim(angle).addScaledVector(down, distance).addScaledVector(normal, lift + rib * 0.003), fade: shade + rib * 0.07 };
  })), { closed: true });
  addStitches(thread, around(420, (angle) => {
    const { down, normal } = frame(angle);
    return hit(rim(angle).addScaledVector(down, BAND + 0.024).addScaledVector(normal, 0.12), normal.clone().negate(), first);
  }), 1, stitch);

  mesh.collar = finish("tshirt.collar", collar, 1, { colors: true });
  mesh.thread = finish("tshirt.thread", thread, 2);
}

/** A tile of jersey: columns of small interlocking V shapes. */
async function knit() {
  const size = 512;
  const wales = 16;
  const color = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size * wales % 1;
      const leg = Math.abs(u - 0.5) * 2;
      const course = (y / size * wales * 1.0 + leg * 0.55) % 1;
      const yarn = Math.sin(course * Math.PI) ** 0.7 * (0.35 + 0.65 * Math.sin(Math.min(1, leg * 0.92 + 0.08) * Math.PI) ** 0.6);
      color.fill(255 * (0.88 + 0.12 * yarn), (y * size + x) * 3, (y * size + x) * 3 + 3);
    }
  }
  return sharp(color, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
}

export async function detailedGlb(name, mesh, normalImage, extras) {
  const { collar, thread, ...cloth } = mesh;
  const cotton = { metallicFactor: 0, roughnessFactor: 0.92 };
  return optimizeGlb(writeGlb({
    generator: "wardrobe build-tops",
    extras,
    extensionsUsed: ["KHR_texture_transform"],
    meshes: [{ name, ...cloth, material: 0 }, collar, thread],
    materials: [
      { name: "jersey", doubleSided: true, normalTexture: { index: 0, scale: 1.25 }, pbrMetallicRoughness: { ...cotton, baseColorTexture: { index: 1, extensions: { KHR_texture_transform: { scale: [24, 24] } } } } },
      { name: "rib", doubleSided: true, pbrMetallicRoughness: cotton },
      { name: "thread", doubleSided: true, pbrMetallicRoughness: { ...cotton, roughnessFactor: 0.6 } },
    ],
    images: [await sharp(normalImage).resize(2048, 2048).png().toBuffer(), await knit()],
    textures: [{ source: 0, sampler: 0 }, { source: 1, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
  }), { quality: 80 });
}
