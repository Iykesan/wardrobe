/** Shapes, stitches and cloth shared by the garment build scripts. */
import sharp from "sharp";
import * as THREE from "three";

export const { lerp, clamp, smoothstep } = THREE.MathUtils;
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
/** 1 at the centre of a bump and 0 beyond `width`. */
export const bump = (distance, width) => Math.exp(-((distance / width) ** 2));
export const mirrored = (vector, side) => V(vector.x * side, vector.y, vector.z);

/** Adds a grid of points; `closed` joins the last column to the first. */
export function addGrid(list, rows, { closed = false, side = 1, skip } = {}) {
  const columns = rows[0].length;
  const points = rows.flat().map(({ point }) => mirrored(point, side));
  const uvs = rows.flat().map(({ uv }) => uv ?? [0, 0]);
  const colors = rows.flat().map(({ fade }) => fade ?? 0.62);
  const triangles = [];
  for (let row = 0; row < rows.length - 1; row++) {
    for (let column = 0; column < columns - (closed ? 0 : 1); column++) {
      if (skip?.(row, column)) continue;
      const next = (column + 1) % columns;
      const [a, b, c, d] = [row * columns + column, row * columns + next, (row + 1) * columns + column, (row + 1) * columns + next];
      triangles.push(...(side > 0 ? [[a, c, b], [b, c, d]] : [[a, b, c], [b, d, c]]));
    }
  }
  list.push({ points, uvs, colors, triangles });
}

/** Stitches along a path of { point, normal } in one leg's coordinates. */
export function addStitches(list, path, side, { length = 0.034, gap = 0.017, radius = 0.0058 } = {}) {
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + path[i].point.distanceTo(path[i - 1].point));
  const at = (distance) => {
    const i = clamp(lengths.findIndex((value) => value >= distance), 1, path.length - 1);
    const t = (distance - lengths[i - 1]) / Math.max(1e-9, lengths[i] - lengths[i - 1]);
    return { point: path[i - 1].point.clone().lerp(path[i].point, t), normal: path[i - 1].normal.clone().lerp(path[i].normal, t).normalize() };
  };
  const total = lengths.at(-1);
  const count = Math.max(1, Math.round(total / (length + gap)));
  const step = total / count;
  for (let i = 0; i < count; i++) {
    const [a, b] = [at(i * step + gap / 2), at((i + 1) * step - gap / 2)];
    const along = b.point.clone().sub(a.point).normalize();
    const across = along.clone().cross(a.normal).normalize();
    // An arched thread: it dips into the cloth at both ends.
    const rows = [0, 0.18, 0.5, 0.82, 1].map((t, k) => {
      const centre = a.point.clone().lerp(b.point, t).addScaledVector(a.normal, [-0.35, 0.7, 1.1, 0.7, -0.35][k] * radius);
      const r = radius * [0.5, 1, 1, 1, 0.5][k];
      return [0, 1, 2, 3, 4].map((j) => {
        const turned = j / 5 * TAU;
        return { point: centre.clone().addScaledVector(across, Math.cos(turned) * r).addScaledVector(a.normal, Math.sin(turned) * r) };
      });
    });
    addGrid(list, rows, { closed: true, side });
  }
}

/** A domed disc, such as a button or rivet, facing `normal`. */
export function addDisc(list, point, normal, radius, dome) {
  const across = V(0, 1, 0).cross(normal).normalize();
  const up = normal.clone().cross(across);
  const rows = [[1, -0.3], [1, 0.35], [0.9, 0.62], [0.72, 0.6], [0.62, 0.78], [0.3, 1], [0.001, 1.04]].map(([r, h]) => Array.from({ length: 24 }, (_, i) => ({
    point: point.clone().addScaledVector(across, Math.cos(i / 24 * TAU) * r * radius).addScaledVector(up, Math.sin(i / 24 * TAU) * r * radius).addScaledVector(normal, h * dome),
  })));
  addGrid(list, rows, { closed: true, side: -1 });
  list.at(-1).points.forEach((vertex) => { vertex.x *= -1; });
}

/** Joins pieces into one mesh with smooth normals that ignore texture seams. */
export function finish(name, list, material, { uvs = false, colors = false } = {}) {
  const mesh = { name, material, points: [], normals: [], triangles: [], ...(uvs && { uvs: [] }), ...(colors && { colors: [] }) };
  for (const piece of list) {
    const start = mesh.points.length;
    const sums = new Map();
    const keys = piece.points.map((point) => point.toArray().map((value) => Math.round(value * 1e5)).join());
    for (const [a, b, c] of piece.triangles) {
      const face = piece.points[b].clone().sub(piece.points[a]).cross(piece.points[c].clone().sub(piece.points[a]));
      for (const vertex of [a, b, c]) sums.set(keys[vertex], (sums.get(keys[vertex]) ?? V(0, 0, 0)).add(face));
    }
    mesh.points.push(...piece.points);
    mesh.normals.push(...keys.map((key) => (sums.get(key)?.lengthSq() ? sums.get(key).clone().normalize() : V(0, 1, 0))));
    piece.triangles.forEach((triangle) => mesh.triangles.push(triangle.map((vertex) => vertex + start)));
    if (uvs) for (const uv of piece.uvs) mesh.uvs.push(uv);
    if (colors) for (const color of piece.colors) mesh.colors.push(color);
  }
  return mesh;
}

/** Tiling twill: diagonal ribs of dyed yarn with pale yarn between them. */
export async function weave({ size = 512, ribs = 26, dark = 0.34, relief = 1.5 } = {}) {
  const heightAt = (x, y) => {
    const [u, v] = [((x % size) + size) % size / size, ((y % size) + size) % size / size];
    const diagonal = (u * ribs + v * ribs) % 1;
    const rib = Math.sin(diagonal * Math.PI) ** 0.8;
    const yarn = 0.5 + 0.5 * Math.sin((u - v) * ribs * 2 * TAU);
    const slub = Math.sin(TAU * (u * 3 + Math.sin(TAU * v * 2) * 0.12)) * 0.5 + Math.sin(TAU * u * 11 + 1) * 0.5;
    return rib * (0.72 + 0.28 * yarn) + slub * 0.05;
  };
  const color = Buffer.alloc(size * size * 3);
  const normal = Buffer.alloc(size * size * 3);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 3;
      const h = heightAt(x, y);
      const grey = clamp(0.98 - dark * h + (random() - 0.5) * 0.12, 0, 1) * 255;
      color[i] = color[i + 1] = color[i + 2] = grey;
      const n = V((heightAt(x - 1, y) - heightAt(x + 1, y)) * relief, (heightAt(x, y + 1) - heightAt(x, y - 1)) * relief, 1).normalize();
      normal[i] = (n.x * 0.5 + 0.5) * 255;
      normal[i + 1] = (n.y * 0.5 + 0.5) * 255;
      normal[i + 2] = (n.z * 0.5 + 0.5) * 255;
    }
  }
  const raw = { raw: { width: size, height: size, channels: 3 } };
  return Promise.all([sharp(color, raw).jpeg({ quality: 80 }).toBuffer(), sharp(normal, raw).jpeg({ quality: 82 }).toBuffer()]);
}
