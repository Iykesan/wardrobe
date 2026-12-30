/**
 * Prepares the detailed sneakers from Shopify's "Materials Variants Shoe"
 * (CC BY 4.0) for wardrope-fashion-mannequin-v1.
 *
 *   npx tsx scripts/asset-pipeline/build-sneakers.mjs <MaterialsVariantsShoe.glb>
 *
 * The source has three colorways. The parts that change color between them
 * become a neutral, tintable material; the sole, lining and leather keep the
 * colors of the source. The second shoe is a mirror image of the first.
 */
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import * as THREE from "three";
import { optimizeGlb, readGlb, writeGlb } from "./glb.mjs";
import { V } from "./parts.mjs";

const input = process.argv[2];
if (!input) throw new Error("Give the path of the source model.");
const OUTPUT = new URL("../../public/models/", import.meta.url);
const TEXTURE = 1024;

const document = await readGlb(input);
const primitive = document.getRoot().listMeshes()[0].listPrimitives()[0];
const read = (name) => {
  const accessor = primitive.getAttribute(name);
  return Array.from({ length: accessor.getCount() }, (_, i) => accessor.getElement(i, []));
};
const [positions, normals, uvs] = ["POSITION", "NORMAL", "TEXCOORD_0"].map(read);
const index = primitive.getIndices().getArray();
const triangles = Array.from({ length: index.length / 3 }, (_, i) => [index[i * 3], index[i * 3 + 1], index[i * 3 + 2]]);

const materials = Object.fromEntries(document.getRoot().listExtensionsUsed().find(({ extensionName }) => extensionName === "KHR_materials_variants")
  .listProperties().filter((property) => property.propertyType === "Mapping")
  .map((mapping) => [mapping.listVariants()[0].getName(), mapping.getMaterial()]));
const pixels = async (texture) => sharp(Buffer.from(texture.getImage())).resize(TEXTURE, TEXTURE).removeAlpha().raw().toBuffer();
const [beach, midnight] = await Promise.all(["beach", "midnight"].map((name) => pixels(materials[name].getBaseColorTexture())));

// Blue in "midnight" marks what a colorway changes.
const changes = (i) => midnight[i + 2] - midnight[i] > 24;
const luminance = (i) => 0.3 * beach[i] + 0.59 * beach[i + 1] + 0.11 * beach[i + 2];
const accent = Buffer.alloc(beach.length);
const levels = [];
for (let i = 0; i < beach.length; i += 3) if (changes(i)) levels.push(luminance(i));
const reference = levels.sort((a, b) => a - b)[Math.floor(levels.length * 0.7)];
for (let i = 0; i < beach.length; i += 3) accent.fill(Math.min(255, luminance(i) / reference * 232), i, i + 3);

const sample = ([u, v]) => {
  const at = (value) => Math.min(TEXTURE - 1, Math.floor((value - Math.floor(value)) * TEXTURE));
  return (at(v) * TEXTURE + at(u)) * 3;
};
const isAccent = (triangle) => {
  const centre = [0, 1].map((axis) => triangle.reduce((sum, corner) => sum + uvs[corner][axis], 0) / 3);
  const near = triangle.map((corner) => [0, 1].map((axis) => uvs[corner][axis] * 0.6 + centre[axis] * 0.4));
  return [centre, ...near].filter((uv) => changes(sample(uv))).length >= 2;
};

// The toe points along +x in the source. Scale to the mannequin's foot.
const SCALE = { length: 0.505, height: 0.5, width: 0.53 };
const FORWARD = 0.2;
const low = Math.min(...positions.map((point) => point[1]));
const place = ([x, y, z]) => V(-z * SCALE.width, (y - low) * SCALE.height + 0.002, x * SCALE.length + FORWARD);
const turn = ([x, y, z]) => V(-z / SCALE.width, y / SCALE.height, x / SCALE.length).normalize();

function part(name, list, material) {
  const used = new Map();
  const mesh = { name, material, points: [], normals: [], uvs: [], triangles: [] };
  for (const triangle of list) {
    mesh.triangles.push(triangle.map((corner) => {
      if (!used.has(corner)) {
        used.set(corner, mesh.points.length);
        mesh.points.push(place(positions[corner]));
        mesh.normals.push(turn(normals[corner]));
        mesh.uvs.push(uvs[corner]);
      }
      return used.get(corner);
    }));
  }
  return mesh;
}
const meshes = [
  part("sneakers.accent", triangles.filter(isAccent), 0),
  part("sneakers.base", triangles.filter((triangle) => !isAccent(triangle)), 1),
];
const nodes = [1, -1].flatMap((side) => meshes.map(({ name }, mesh) => ({
  name: `${side > 0 ? "right" : "left"}.${name}`, mesh, translation: [side * 0.37, 0, 0], scale: [side, 1, 1],
})));

const raw = { raw: { width: TEXTURE, height: TEXTURE, channels: 3 } };
const source = materials.beach;
const shrink = (texture) => sharp(Buffer.from(texture.getImage())).resize(TEXTURE, TEXTURE).png().toBuffer();
const surface = { normalTexture: { index: 2 }, occlusionTexture: { index: 3 } };
const pbr = (baseColor) => ({ baseColorTexture: { index: baseColor }, metallicRoughnessTexture: { index: 3 }, metallicFactor: 1, roughnessFactor: 1 });
const glb = await optimizeGlb(writeGlb({
  generator: "wardrobe build-sneakers",
  extras: { title: "Materials Variants Shoe", author: "Shopify", license: "CC BY 4.0", source: "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/MaterialsVariantsShoe" },
  meshes, nodes,
  materials: [
    { name: "accent", ...surface, pbrMetallicRoughness: pbr(0) },
    { name: "base", ...surface, extras: { fixedColor: true }, pbrMetallicRoughness: pbr(1) },
  ],
  images: await Promise.all([sharp(accent, raw).png().toBuffer(), sharp(beach, raw).png().toBuffer(), shrink(source.getNormalTexture()), shrink(source.getMetallicRoughnessTexture())]),
  textures: [0, 1, 2, 3].map((image) => ({ source: image, sampler: 0 })),
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
}));
await writeFile(new URL("sneakers.glb", OUTPUT), glb);
const box = new THREE.Box3().setFromPoints(meshes.flatMap(({ points }) => points));
console.log(`sneakers.glb: ${(glb.length / 1024).toFixed(0)} KiB`, meshes.map((mesh) => `${mesh.name} ${mesh.triangles.length}`).join(", "), box.min.toArray(), box.max.toArray());
