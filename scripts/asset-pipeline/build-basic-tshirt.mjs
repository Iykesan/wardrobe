/**
 * Fits the licensed "Basic T-Shirt" source mesh to wardrope-fashion-mannequin-v1
 * and writes a small runtime GLB.
 *
 *   npx tsx scripts/asset-pipeline/build-basic-tshirt.mjs
 *
 * Only the geometry and normal map are kept. The source diffuse and
 * specular-glossiness textures are flat single values, and dropping them lets
 * the viewer tint the garment with the wardrobe item's color. `sharp` is
 * installed with Next.js.
 */
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import sharp from "sharp";
import * as THREE from "three";
import { createMannequin } from "../../src/features/preview/mannequin.ts";
import { createTrousers } from "../../src/features/preview/garments/trousers.ts";

const SOURCE = new URL("../../assets/basic_t-shirt/", import.meta.url);
const OUTPUT = new URL("../../public/models/", import.meta.url);

// Source metres to mannequin head units, chosen to clear the torso.
const FIT = { x: 4.4, y: 3.7, z: 3.75, offsetY: 0.3, offsetZ: 0.05 };
// The source sleeves point outwards; the mannequin's arms hang down. Vertices
// past the shoulder rotate around it, blended so the armhole stays smooth.
const SLEEVE = { pivotX: 0.78, pivotY: 5.72, blendStart: 0.62, blendEnd: 1.12, angle: 0.42, forward: 0.12 };

const CLEARANCE = 0.07;

// Everything the shirt must stay outside of. Arms are handled separately
// because the sleeves wrap around them rather than around the torso.
const mannequin = createMannequin();
const trousers = createTrousers();
mannequin.updateMatrixWorld(true);
const core = [
  ...["torso", "left.thigh", "right.thigh"].map((name) => mannequin.getObjectByName(name)),
  ...trousers.children,
];
const arms = { [-1]: mannequin.getObjectByName("left.upperArm"), 1: mannequin.getObjectByName("right.upperArm") };
for (const mesh of [...core, ...Object.values(arms)]) mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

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

function rotate(x, y, angle) {
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
}

const vertices = readFloats(primitive.attributes.POSITION, 3);
const sourceNormals = readFloats(primitive.attributes.NORMAL, 3);
const uvs = readFloats(primitive.attributes.TEXCOORD_0, 2);
const indexAccessor = gltf.accessors[primitive.indices];
const indexStart = (gltf.bufferViews[indexAccessor.bufferView].byteOffset ?? 0) + (indexAccessor.byteOffset ?? 0);
let triangles = Array.from({ length: indexAccessor.count / 3 }, (_, i) =>
  [0, 1, 2].map((corner) => source.readUInt32LE(indexStart + (i * 3 + corner) * 4)));

// The flat side panels use long triangles that would cut straight through the
// hips and arms however well their corners are placed. Splitting depends only
// on edge length, so neighbouring triangles always agree and no cracks open.
const MAX_EDGE = 0.03;
for (let pass = 0; pass < 6; pass++) {
  const midpoints = new Map();
  const split = (a, b) => {
    if (Math.hypot(...vertices[a].map((value, axis) => value - vertices[b][axis])) <= MAX_EDGE) return null;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!midpoints.has(key)) {
      const middle = (list) => list[a].map((value, axis) => (value + list[b][axis]) / 2);
      midpoints.set(key, vertices.push(middle(vertices)) - 1);
      sourceNormals.push(middle(sourceNormals));
      uvs.push(middle(uvs));
    }
    return midpoints.get(key);
  };
  triangles = triangles.flatMap(([a, b, c]) => {
    const outline = [a, split(a, b), b, split(b, c), c, split(c, a)];
    const middles = [outline[1], outline[3], outline[5]];
    if (middles.every((middle) => middle !== null)) {
      const [ab, bc, ca] = middles;
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    }
    // Fan from a new midpoint so that no slice is degenerate.
    const first = outline.findIndex((vertex, i) => i % 2 === 1 && vertex !== null);
    const fan = first < 0 ? [a, b, c] : [...outline.slice(first), ...outline.slice(0, first)].filter((vertex) => vertex !== null);
    return fan.slice(2).map((vertex, i) => [fan[0], fan[i + 1], vertex]);
  });
  if (midpoints.size === 0) break;
}

const positions = [];
const normals = [];
vertices.forEach(([sx, sy, sz], i) => {
  // The source root node converts Z-up to Y-up: (x, y, z) -> (x, z, -y).
  let x = sx * FIT.x;
  let y = sz * FIT.y + FIT.offsetY;
  const z = -sy * FIT.z + FIT.offsetZ;
  const [nx, ny, nz] = sourceNormals[i];
  let normal = [nx / FIT.x, nz / FIT.y, -ny / FIT.z];

  const side = Math.sign(x);
  // Only what is both outward and above the armpit belongs to a sleeve.
  const sleeve = smoothstep(SLEEVE.blendStart, SLEEVE.blendEnd, Math.abs(x)) * smoothstep(4.8, 5.2, y);
  const angle = -side * SLEEVE.angle * sleeve;
  const [dx, dy] = rotate(x - side * SLEEVE.pivotX, y - SLEEVE.pivotY, angle);
  x = side * SLEEVE.pivotX + dx;
  y = SLEEVE.pivotY + dy;
  normal = [...rotate(normal[0], normal[1], angle), normal[2]];

  const start = new THREE.Vector3(x, y, z + SLEEVE.forward * sleeve);
  const torsoFit = pushOutside(start, core, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
  const armAxis = new THREE.Vector3(side * Math.sin(Math.PI / 12), -Math.cos(Math.PI / 12), 0);
  const fitted = side && sleeve > 0
    ? torsoFit.lerp(pushOutside(start, [arms[side]], new THREE.Vector3(side * 0.79, 5.78, 0), armAxis), sleeve)
    : torsoFit;

  // The arm is deeper than the torso at the armhole, so the chest and back
  // panels are eased forwards and backwards over it there.
  const armhole = smoothstep(4.7, 5.1, y) * smoothstep(0.02, 0.1, Math.abs(z));
  if (side && armhole > 0) {
    const facing = new THREE.Vector3(0, 0, Math.sign(z));
    const cover = surfaceRadius([arms[side]], new THREE.Vector3(fitted.x, fitted.y, 0), facing);
    if (cover) fitted.z += facing.z * armhole * (clear(Math.abs(fitted.z), cover + CLEARANCE) - Math.abs(fitted.z));
  }

  const length = Math.hypot(...normal) || 1;
  positions.push(...fitted.toArray());
  normals.push(...normal.map((value) => value / length));
});

if (vertices.length > 65535) throw new Error("Too many vertices for 16-bit indices.");
const indices = Uint16Array.from(triangles.flat());

const normalTexture = gltf.materials[primitive.material].normalTexture.index;
const normalImage = gltf.images[gltf.textures[normalTexture].source].uri;
const normalMap = await sharp(await readFile(new URL(normalImage, SOURCE))).resize(1024, 1024).jpeg({ quality: 85 }).toBuffer();

const chunks = [];
const bufferViews = [];
let byteLength = 0;
function addView(data, target) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
  bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length, ...(target && { target }) });
  chunks.push(padded);
  byteLength += padded.length;
  return bufferViews.length - 1;
}

const position = new Float32Array(positions);
const bounds = (pick) => [0, 1, 2].map((axis) => position.filter((_, i) => i % 3 === axis).reduce((a, b) => pick(a, b)));
const count = position.length / 3;
const output = {
  asset: { version: "2.0", generator: "wardrobe build-basic-tshirt", extras: gltf.asset.extras },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: "tshirt.basicModel", mesh: 0 }],
  meshes: [{ name: "tshirt.basicModel", primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
  materials: [{ name: "cotton", doubleSided: true, normalTexture: { index: 0 }, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.88 } }],
  textures: [{ source: 0, sampler: 0 }],
  samplers: [{ magFilter: 9729, minFilter: 9987 }],
  accessors: [
    { bufferView: addView(position, 34962), componentType: 5126, count, type: "VEC3", min: bounds(Math.min), max: bounds(Math.max) },
    { bufferView: addView(new Float32Array(normals), 34962), componentType: 5126, count, type: "VEC3" },
    { bufferView: addView(new Float32Array(uvs.flat()), 34962), componentType: 5126, count, type: "VEC2" },
    { bufferView: addView(indices, 34963), componentType: 5123, count: indices.length, type: "SCALAR" },
  ],
  images: [{ bufferView: addView(normalMap), mimeType: "image/jpeg" }],
  bufferViews,
  buffers: [{ byteLength }],
};

const json = Buffer.from(JSON.stringify(output));
const jsonChunk = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")]);
const header = (...values) => Buffer.from(Uint32Array.from(values).buffer);
const glb = Buffer.concat([
  header(0x46546c67, 2, 12 + 8 + jsonChunk.length + 8 + byteLength),
  header(jsonChunk.length, 0x4e4f534a), jsonChunk,
  header(byteLength, 0x004e4942), ...chunks,
]);

await mkdir(OUTPUT, { recursive: true });
await writeFile(new URL("basic-tshirt.glb", OUTPUT), glb);
await copyFile(new URL("license.txt", SOURCE), new URL("basic-tshirt.license.txt", OUTPUT));
console.log(`basic-tshirt.glb: ${(glb.length / 1024).toFixed(0)} KiB, ${count} vertices, ${indices.length / 3} triangles`);
console.log("bounds", output.accessors[0].min, output.accessors[0].max);
