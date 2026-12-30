import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { getGarmentManifest } from "./manifest";
import { createShoes, type ShoeTemplateId } from "./shoes";
import { createTShirt } from "./tshirt";
import { createBottom, type BottomTemplateId } from "./trousers";
import type { GarmentTemplateId } from "@/shared/types/wardrobe";

export type LoadedGarment = { object: THREE.Object3D; simplified: boolean };

/** A lowered hood: a soft roll that thickens towards the back of the neck. */
function createHood(material: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3([
    [-0.16, 5.86, 0.47], [-0.38, 6.05, 0.3], [-0.48, 6.22, -0.02], [-0.32, 6.22, -0.38], [0, 6.18, -0.52],
    [0.32, 6.22, -0.38], [0.48, 6.22, -0.02], [0.38, 6.05, 0.3], [0.16, 5.86, 0.47],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const segments = 64;
  const sides = 16;
  const geometry = new THREE.TubeGeometry(curve, segments, 1, sides);
  const position = geometry.getAttribute("position");
  for (let i = 0; i <= segments; i++) {
    const centre = curve.getPointAt(i / segments);
    const back = Math.sin(Math.PI * i / segments);
    const radius = 0.05 + 0.11 * back;
    for (let j = 0; j <= sides; j++) {
      const index = i * (sides + 1) + j;
      const point = new THREE.Vector3().fromBufferAttribute(position, index).sub(centre).multiplyScalar(radius);
      // The back of the hood hangs down between the shoulders.
      if (point.y < 0) point.y *= 1 + 1.8 * back ** 4;
      point.add(centre);
      position.setXYZ(index, point.x, point.y, point.z);
    }
  }
  geometry.computeVertexNormals();
  const hood = new THREE.Mesh(geometry, material);
  hood.name = "hood";
  return hood;
}

async function loadModel(url: string) {
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  return scene;
}

/** Builds or downloads one garment, already fitted to the mannequin. */
export async function loadGarment(templateId: GarmentTemplateId): Promise<LoadedGarment> {
  const manifest = getGarmentManifest(templateId);
  if (!manifest) throw new Error(`Unknown garment ${templateId}`);
  let object: THREE.Object3D;
  let simplified = false;
  if (manifest.model) {
    try {
      object = await loadModel(manifest.model);
    } catch (error) {
      // These have a plainer stand-in that resembles the real thing.
      if (templateId === "wardrope.tshirt") object = createTShirt();
      else if (templateId === "wardrope.jeans") object = createBottom(templateId);
      else if (templateId === "wardrope.sneakers") object = createShoes(templateId);
      else throw error;
      simplified = true;
    }
  } else if (manifest.slot === "shoes") {
    object = createShoes(templateId as ShoeTemplateId);
  } else {
    object = createBottom(templateId as BottomTemplateId);
  }
  if (templateId === "wardrope.hoodie") {
    let material: THREE.Material | undefined;
    object.traverse((child) => { if (child instanceof THREE.Mesh) material ??= child.material as THREE.Material; });
    if (material) {
      const hoodMaterial = (material as THREE.MeshStandardMaterial).clone();
      // The hood has its own surface, so the shirt's normal map does not apply.
      hoodMaterial.normalMap = null;
      object.add(createHood(hoodMaterial));
    }
  }
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      // Stitches are too small for a shadow of their own.
      child.castShadow = !child.name.endsWith("thread");
      child.receiveShadow = true;
    }
  });
  return { object, simplified };
}

function materialsOf(object: THREE.Object3D) {
  const materials = new Set<THREE.MeshStandardMaterial>();
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) (Array.isArray(child.material) ? child.material : [child.material]).forEach((material) => materials.add(material));
  });
  return materials;
}

export function tintGarment(object: THREE.Object3D, color: string) {
  materialsOf(object).forEach((material) => { if (!material.userData.fixedColor) material.color.set(color); });
}

export function disposeGarment(object: THREE.Object3D) {
  object.traverse((child) => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
  materialsOf(object).forEach((material) => {
    Object.values(material).forEach((value) => { if (value instanceof THREE.Texture) value.dispose(); });
    material.dispose();
  });
}
