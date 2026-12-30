/** A small glTF binary writer for the asset scripts. */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, textureCompress } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const FLOAT = 5126;
const UINT8 = 5121;
const UINT16 = 5123;
const UINT32 = 5125;

/**
 * @param meshes [{ name, points, normals, uvs?, colors?, triangles, material }]
 *   where points and normals are THREE.Vector3 lists, colors are 0..1 greys and
 *   material is an index into `materials`.
 * @param nodes optional glTF nodes; by default each mesh appears once.
 * @param images JPEG or PNG buffers, embedded in the file, or addresses.
 */
export function writeGlb({ meshes, nodes = meshes.map(({ name }, i) => ({ name, mesh: i })), materials, images = [], textures = [], samplers = [], extensionsUsed, extras, generator }) {
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  let byteLength = 0;
  const addView = (data, target) => {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length, ...(target && { target }) });
    chunks.push(padded);
    byteLength += padded.length;
    return bufferViews.length - 1;
  };
  const addAccessor = (data, target, componentType, count, type, more) =>
    accessors.push({ bufferView: addView(data, target), componentType, count, type, ...more }) - 1;
  const flat = (list) => Float32Array.from(list.flatMap((vector) => vector.toArray()));

  const gltfMeshes = meshes.map(({ name, points, normals, uvs, colors, triangles, material }) => {
    const count = points.length;
    const position = flat(points);
    const bound = (pick) => [0, 1, 2].map((axis) => points.reduce((best, point) => pick(best, Math.fround(point.getComponent(axis))), pick === Math.min ? Infinity : -Infinity));
    const attributes = {
      POSITION: addAccessor(position, 34962, FLOAT, count, "VEC3", { min: bound(Math.min), max: bound(Math.max) }),
      NORMAL: addAccessor(flat(normals), 34962, FLOAT, count, "VEC3"),
    };
    if (uvs) attributes.TEXCOORD_0 = addAccessor(Float32Array.from(uvs.flat()), 34962, FLOAT, count, "VEC2");
    if (colors) {
      const bytes = Uint8Array.from(colors.flatMap((grey) => {
        const value = Math.round(Math.min(1, Math.max(0, grey)) * 255);
        return [value, value, value, 255];
      }));
      attributes.COLOR_0 = addAccessor(bytes, 34962, UINT8, count, "VEC4", { normalized: true });
    }
    const indices = triangles.flat();
    const wide = count > 65535;
    return {
      name,
      primitives: [{
        attributes,
        indices: addAccessor(wide ? Uint32Array.from(indices) : Uint16Array.from(indices), 34963, wide ? UINT32 : UINT16, indices.length, "SCALAR"),
        material,
      }],
    };
  });

  const document = {
    asset: { version: "2.0", generator, ...(extras && { extras }) },
    ...(extensionsUsed && { extensionsUsed }),
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: gltfMeshes,
    materials,
    ...(textures.length > 0 && { textures, samplers }),
    ...(images.length > 0 && { images: images.map((image) => typeof image === "string" ? { uri: image } : ({ bufferView: addView(image), mimeType: image[0] === 0xff ? "image/jpeg" : "image/png" })) }),
    accessors,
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

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** Reads a finished model back, including compressed ones. */
export const readGlb = (path) => io.read(path);

/** Compresses the meshes and pictures of a finished model for the web. */
export async function optimizeGlb(glb, { quality = 82 } = {}) {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const document = await io.readBinary(glb);
  await document.transform(
    textureCompress({ encoder: sharp, targetFormat: "webp", quality }),
    meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 14, quantizeNormal: 10 }),
  );
  return Buffer.from(await io.writeBinary(document));
}
