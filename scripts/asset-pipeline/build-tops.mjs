/**
 * Builds every top and outer layer in the preview from one licensed mesh, the
 * "Basic T-Shirt" in assets/basic_t-shirt, fitted to
 * wardrope-fashion-mannequin-v1.
 *
 *   npx tsx scripts/asset-pipeline/build-tops.mjs [variant ...]
 *
 * Only the geometry and normal map are kept. The source diffuse and
 * specular-glossiness textures are flat single values, and dropping them lets
 * the viewer tint a garment with the wardrobe item's color. `sharp` is
 * installed with Next.js.
 */
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import sharp from "sharp";
import * as THREE from "three";
import { createMannequin } from "../../src/features/preview/mannequin.ts";
import { createBottom } from "../../src/features/preview/garments/trousers.ts";

const SOURCE = new URL("../../assets/basic_t-shirt/", import.meta.url);
const OUTPUT = new URL("../../public/models/", import.meta.url);

/**
 * offset:    extra distance from the T-shirt surface. Every variant starts from
 *            that surface, so a larger offset always sits outside a smaller one.
 * sleeveEnd: distance from the shoulder to the cuff, along the arm.
 * hem:       height of the lower edge.
 * opening:   half width of an open front at the hem and at the neck.
 */
const VARIANTS = {
  "tshirt": { offset: 0 },
  "oversized-tshirt": { offset: 0.05, sleeveEnd: 1.4, hem: 3.15 },
  "long-sleeve": { offset: 0.01, sleeveEnd: 2.32 },
  "hoodie": { offset: 0.045, sleeveEnd: 2.36, hem: 3.3 },
  "jacket": { offset: 0.1, sleeveEnd: 2.38, hem: 3.2, opening: [0.1, 0.2] },
  "coat": { offset: 0.115, sleeveEnd: 2.4, hem: 2.12, opening: [0.1, 0.2] },
};

// Source metres to mannequin head units, chosen to clear the torso.
const FIT = { x: 4.4, y: 3.7, z: 3.75, offsetY: 0.3, offsetZ: 0.05 };
// The source sleeves point outwards; the mannequin's arms hang down. Vertices
// past the shoulder rotate around it, blended so the armhole stays smooth.
const SLEEVE = { pivotX: 0.78, pivotY: 5.72, blendStart: 0.62, blendEnd: 1.12, angle: 0.42, forward: 0.12 };
const ARM = { x: 0.79, y: 5.78, tilt: Math.PI / 12 };
const CLEARANCE = 0.07;
const MAX_EDGE = 0.13;
const WAIST = 4.2;

// Everything a top must stay outside of. Arms are handled separately because
// sleeves wrap around them rather than around the torso.
const mannequin = createMannequin();
mannequin.updateMatrixWorld(true);
const core = [
  ...["torso", "left.thigh", "right.thigh"].map((name) => mannequin.getObjectByName(name)),
  ...["wardrope.trousers", "wardrope.wide-leg-pants", "wardrope.skirt"].flatMap((id) => createBottom(id).children),
];
const arms = Object.fromEntries([[-1, "left"], [1, "right"]].map(([side, label]) =>
  [side, ["upperArm", "forearm"].map((part) => mannequin.getObjectByName(`${label}.${part}`))]));
for (const mesh of [...core, ...Object.values(arms).flat()]) mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

/** Distance from `origin` to the outermost surface along `direction`. */
function surfaceRadius(meshes, origin, direction) {
  const ray = new THREE.Raycaster(origin.clone().addScaledVector(direction, 5), direction.clone().negate(), 0, 5);
  const [hit] = ray.intersectObjects(meshes, false);
  return hit ? 5 - hit.distance : 0;
}

// Untouched where the shirt is loose, eased outwards where it would otherwise
// cut through the body. A little of the original depth is kept so the folded
// inner layers of the hems stay behind the outer ones.
const LAYER_DEPTH = 0.2;
function clear(radius, target, k = 0.07) {
  const over = radius - target;
  return target + LAYER_DEPTH * over + (1 - LAYER_DEPTH) * (over + Math.sqrt(over ** 2 + k * k)) / 2;
}

function pushOutside(point, meshes, axisPoint, axis) {
  const origin = axisPoint.clone().addScaledVector(axis, point.clone().sub(axisPoint).dot(axis));
  const direction = point.clone().sub(origin);
  const radius = direction.length();
  if (radius < 1e-4) return point.clone();
  direction.divideScalar(radius);
  const body = surfaceRadius(meshes, origin, direction);
  return body ? origin.addScaledVector(direction, clear(radius, body + CLEARANCE)) : point.clone();
}

const smoothstep = (min, max, value) => {
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
};

const gltf = JSON.parse(await readFile(new URL("scene.gltf", SOURCE), "utf8"));
const source = await readFile(new URL(gltf.buffers[0].uri, SOURCE));
const primitive = gltf.meshes[0].primitives[0];

function readFloats(index, size) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const stride = view.byteStride ?? size * 4;
  return Array.from({ length: accessor.count }, (_, i) =>
    Array.from({ length: size }, (_, j) => source.readFloatLE(start + i * stride + j * 4)));
}

const sourceVertices = readFloats(primitive.attributes.POSITION, 3);
const sourceUvs = readFloats(primitive.attributes.TEXCOORD_0, 2);
const indexAccessor = gltf.accessors[primitive.indices];
const indexStart = (gltf.bufferViews[indexAccessor.bufferView].byteOffset ?? 0) + (indexAccessor.byteOffset ?? 0);
const sourceTriangles = Array.from({ length: indexAccessor.count / 3 }, (_, i) =>
  [0, 1, 2].map((corner) => source.readUInt32LE(indexStart + (i * 3 + corner) * 4)));

const armAxis = (side) => new THREE.Vector3(side * Math.sin(ARM.tilt), -Math.cos(ARM.tilt), 0);
const shoulder = (side) => new THREE.Vector3(side * ARM.x, ARM.y, 0);

/** Scales one source vertex and lowers the sleeves. */
function pose([sx, sy, sz]) {
  // The source root node converts Z-up to Y-up: (x, y, z) -> (x, z, -y).
  const x = sx * FIT.x;
  const y = sz * FIT.y + FIT.offsetY;
  const z = -sy * FIT.z + FIT.offsetZ;
  const side = Math.sign(x) || 1;
  // Only what is both outward and above the armpit belongs to a sleeve.
  const sleeve = smoothstep(SLEEVE.blendStart, SLEEVE.blendEnd, Math.abs(x)) * smoothstep(4.8, 5.2, y);
  const angle = -side * SLEEVE.angle * sleeve;
  const dx = x - side * SLEEVE.pivotX;
  const dy = y - SLEEVE.pivotY;
  const point = new THREE.Vector3(
    side * SLEEVE.pivotX + dx * Math.cos(angle) - dy * Math.sin(angle),
    SLEEVE.pivotY + dx * Math.sin(angle) + dy * Math.cos(angle),
    z + SLEEVE.forward * sleeve,
  );
  return { point, side, sleeve };
}

const posed = sourceVertices.map(pose);
const naturalHem = Math.min(...posed.map(({ point }) => point.y));

/** Position around and along the arm: `angle` is mirrored so both arms agree. */
function armCoordinates(point, side) {
  const local = point.clone().sub(shoulder(side));
  const along = local.dot(armAxis(side));
  const across = side * local.x * Math.cos(ARM.tilt) + local.y * Math.sin(ARM.tilt);
  return { along, angle: Math.atan2(local.z, across) };
}

// The source cuffs are cut at a slant to the arm, so where a sleeve ends is
// measured separately in each direction around it.
const CUFF_BINS = 16;
const cuffs = Array.from({ length: CUFF_BINS }, () => 0);
for (const { point, side, sleeve } of posed) {
  if (sleeve < 0.99) continue;
  const { along, angle } = armCoordinates(point, side);
  const bin = Math.round((angle / (2 * Math.PI) + 1) * CUFF_BINS) % CUFF_BINS;
  cuffs[bin] = Math.max(cuffs[bin], along);
}
// A direction with no source vertices takes the average of its neighbours.
cuffs.forEach((cuff, bin) => {
  if (cuff === 0) cuffs[bin] = (cuffs.at(bin - 1) + cuffs[(bin + 1) % CUFF_BINS]) / 2;
});
function cuffAt(angle) {
  const position = (angle / (2 * Math.PI) + 1) * CUFF_BINS;
  const low = Math.floor(position);
  return THREE.MathUtils.lerp(cuffs[low % CUFF_BINS], cuffs[(low + 1) % CUFF_BINS], position - low);
}

/** Moves `value` so that `end` lands on `target`; the last `band` keeps its width. */
function stretch(value, start, end, target, band) {
  if (value <= start) return value;
  if (value >= end - band) return value + target - end;
  return start + (value - start) * (target - band - start) / (end - band - start);
}

/** Lengthens the sleeves and body for a variant, before it is fitted. */
function shape(vertex, variant) {
  const { point, side, sleeve } = pose(vertex);
  // Done first: only the T-shirt's own hem is below the waist at this point.
  if (variant.hem !== undefined) point.y = -stretch(-point.y, -WAIST, -naturalHem, -variant.hem, 0.12);
  if (variant.sleeveEnd && sleeve > 0) {
    const axis = armAxis(side);
    const { along, angle } = armCoordinates(point, side);
    const next = Math.min(variant.sleeveEnd, stretch(along, 0.45, cuffAt(angle), variant.sleeveEnd, 0.13));
    const amount = smoothstep(0.5, 1, sleeve);
    const centre = shoulder(side).addScaledVector(axis, along);
    // Sleeves narrow towards the wrist; fitting keeps them outside the arm.
    const taper = 1 - 0.5 * smoothstep(0.9, 2.3, next);
    const target = shoulder(side).addScaledVector(axis, next).addScaledVector(point.clone().sub(centre), taper);
    point.lerp(target, amount);
  }
  return { point, side, sleeve };
}

function fit({ point: start, side, sleeve }) {
  const fitted = pushOutside(start, core, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  if (sleeve > 0) fitted.lerp(pushOutside(start, arms[side], shoulder(side), armAxis(side)), sleeve);

  // The arm is deeper than the torso at the armhole, so the chest and back
  // panels are eased forwards and backwards over it there.
  const armhole = smoothstep(4.7, 5.1, start.y) * smoothstep(0.02, 0.1, Math.abs(start.z));
  if (armhole > 0) {
    const facing = new THREE.Vector3(0, 0, Math.sign(start.z));
    const cover = surfaceRadius(arms[side], new THREE.Vector3(fitted.x, fitted.y, 0), facing);
    if (cover) fitted.z += facing.z * armhole * (clear(Math.abs(fitted.z), cover + CLEARANCE) - Math.abs(fitted.z));
  }
  return fitted;
}

/**
 * Splits long triangles, which would cut straight through the body however
 * well their corners are placed. Splitting depends only on edge length, so
 * neighbouring triangles always agree and no cracks open.
 */
function subdivide(vertices, uvs, triangles, variant) {
  const shaped = vertices.map((vertex) => shape(vertex, variant).point);
  for (let pass = 0; pass < 8; pass++) {
    const midpoints = new Map();
    const split = (a, b) => {
      if (shaped[a].distanceTo(shaped[b]) <= MAX_EDGE) return null;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!midpoints.has(key)) {
        const middle = (list) => list[a].map((value, axis) => (value + list[b][axis]) / 2);
        midpoints.set(key, vertices.push(middle(vertices)) - 1);
        uvs.push(middle(uvs));
        shaped.push(shape(vertices.at(-1), variant).point);
      }
      return midpoints.get(key);
    };
    triangles = triangles.flatMap(([a, b, c]) => {
      const outline = [a, split(a, b), b, split(b, c), c, split(c, a)];
      const [ab, bc, ca] = [outline[1], outline[3], outline[5]];
      if (ab !== null && bc !== null && ca !== null) return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
      // Fan from a new midpoint so that no slice is degenerate.
      const first = outline.findIndex((vertex, i) => i % 2 === 1 && vertex !== null);
      const fan = first < 0 ? [a, b, c] : [...outline.slice(first), ...outline.slice(0, first)].filter((vertex) => vertex !== null);
      return fan.slice(2).map((vertex, i) => [fan[0], fan[i + 1], vertex]);
    });
    if (midpoints.size === 0) break;
  }
  return triangles;
}

/** Smooth normals, shared by vertices that only differ in texture position. */
function smoothNormals(points, triangles, keys) {
  const sums = new Map();
  for (const [a, b, c] of triangles) {
    const face = points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a]));
    for (const vertex of [a, b, c]) {
      if (!sums.has(keys[vertex])) sums.set(keys[vertex], new THREE.Vector3());
      sums.get(keys[vertex]).add(face);
    }
  }
  const normals = new Map([...sums].map(([key, sum]) => [key, sum.normalize()]));
  return points.map((_, i) => (normals.get(keys[i]) ?? new THREE.Vector3(0, 1, 0)).clone());
}

/** Cuts the front open along two straight edges. */
function openFront(mesh, [atHem, atNeck], hem) {
  const { points, normals, uvs } = mesh;
  const edge = (y) => atHem + (atNeck - atHem) * (y - hem) / (6.2 - hem);
  mesh.triangles = mesh.triangles.flatMap((triangle) => {
    if (triangle.reduce((sum, i) => sum + points[i].z, 0) / 3 < 0.05) return [triangle];
    return [-1, 1].flatMap((side) => {
      const inside = (i) => side * points[i].x - edge(points[i].y);
      const kept = [];
      triangle.forEach((from, corner) => {
        const to = triangle[(corner + 1) % 3];
        const [d0, d1] = [inside(from), inside(to)];
        if (d0 >= 0) kept.push(from);
        if (d0 >= 0 !== d1 >= 0) {
          const t = d0 / (d0 - d1);
          points.push(points[from].clone().lerp(points[to], t));
          normals.push(normals[from].clone().lerp(normals[to], t).normalize());
          uvs.push(uvs[from].map((value, axis) => value + (uvs[to][axis] - value) * t));
          kept.push(points.length - 1);
        }
      });
      return kept.slice(2).map((vertex, i) => [kept[0], kept[i + 1], vertex]);
    });
  });
}

function build(variant) {
  const vertices = [...sourceVertices];
  const uvs = [...sourceUvs];
  const triangles = subdivide(vertices, uvs, sourceTriangles, variant);
  const keys = vertices.map((vertex) => vertex.map((value) => value.toFixed(5)).join());
  const points = vertices.map((vertex) => fit(shape(vertex, variant)));
  const normals = smoothNormals(points, triangles, keys);
  points.forEach((point, i) => point.addScaledVector(normals[i], variant.offset));
  const mesh = { points, normals, uvs, triangles };
  if (variant.opening) openFront(mesh, variant.opening, variant.hem);
  return mesh;
}

function toGlb(name, { points, normals, uvs, triangles }) {
  if (points.length > 65535) throw new Error(`${name} has too many vertices for 16-bit indices.`);
  const chunks = [];
  const bufferViews = [];
  let byteLength = 0;
  const addView = (data, target) => {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length, target });
    chunks.push(padded);
    byteLength += padded.length;
    return bufferViews.length - 1;
  };
  const flat = (list) => new Float32Array(list.flatMap((vector) => vector.toArray()));
  const count = points.length;
  const box = new THREE.Box3().setFromPoints(points);
  const bound = (vector) => vector.toArray().map(Math.fround);
  const document = {
    asset: { version: "2.0", generator: "wardrobe build-tops", extras: gltf.asset.extras },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: "fabric", doubleSided: true, normalTexture: { index: 0 }, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.88 } }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987 }],
    accessors: [
      { bufferView: addView(flat(points), 34962), componentType: 5126, count, type: "VEC3", min: bound(box.min), max: bound(box.max) },
      { bufferView: addView(flat(normals), 34962), componentType: 5126, count, type: "VEC3" },
      { bufferView: addView(new Float32Array(uvs.flat()), 34962), componentType: 5126, count, type: "VEC2" },
      { bufferView: addView(Uint16Array.from(triangles.flat()), 34963), componentType: 5123, count: triangles.length * 3, type: "SCALAR" },
    ],
    // Shared by every variant, so the browser downloads it once.
    images: [{ uri: "basic-tshirt-normal.jpg" }],
    bufferViews,
    buffers: [{ byteLength }],
  };
  const json = Buffer.from(JSON.stringify(document));
  const jsonChunk = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")]);
  const header = (...values) => Buffer.from(Uint32Array.from(values).buffer);
  return Buffer.concat([
    header(0x46546c67, 2, 12 + 8 + jsonChunk.length + 8 + byteLength),
    header(jsonChunk.length, 0x4e4f534a), jsonChunk,
    header(byteLength, 0x004e4942), ...chunks,
  ]);
}

await mkdir(OUTPUT, { recursive: true });
const requested = process.argv.slice(2);
for (const [name, variant] of Object.entries(VARIANTS)) {
  if (requested.length > 0 && !requested.includes(name)) continue;
  const mesh = build(variant);
  const glb = toGlb(name, mesh);
  await writeFile(new URL(`${name}.glb`, OUTPUT), glb);
  console.log(`${name}.glb: ${(glb.length / 1024).toFixed(0)} KiB, ${mesh.points.length} vertices, ${mesh.triangles.length} triangles`);
}
const normalImage = gltf.images[gltf.textures[gltf.materials[primitive.material].normalTexture.index].source].uri;
await sharp(await readFile(new URL(normalImage, SOURCE))).resize(1024, 1024).jpeg({ quality: 85 }).toFile(new URL("basic-tshirt-normal.jpg", OUTPUT).pathname);
await copyFile(new URL("license.txt", SOURCE), new URL("basic-tshirt.license.txt", OUTPUT));
