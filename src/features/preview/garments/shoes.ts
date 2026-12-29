import * as THREE from "three";
import { sectionGeometry } from "../mannequin";

export type ShoeTemplateId = "wardrope.sneakers" | "wardrope.boots" | "wardrope.flats" | "wardrope.sandals";

// [height, half width, half depth, forward offset], following the mannequin's
// foot and lower leg with a little room around them.
type Ring = [number, number, number, number];
const FOOT_X = 0.37;
const SOLE: Ring[] = [[0, 0.2, 0.47, 0.2], [0.075, 0.215, 0.49, 0.2]];
const UPPERS: Record<Exclude<ShoeTemplateId, "wardrope.sandals">, Ring[]> = {
  "wardrope.sneakers": [[0.05, 0.205, 0.48, 0.2], [0.14, 0.21, 0.48, 0.2], [0.25, 0.195, 0.41, 0.165], [0.36, 0.165, 0.265, 0.06], [0.46, 0.155, 0.195, 0.01]],
  "wardrope.boots": [[0.05, 0.205, 0.48, 0.2], [0.14, 0.21, 0.48, 0.2], [0.25, 0.195, 0.41, 0.165], [0.36, 0.165, 0.265, 0.06], [0.5, 0.155, 0.19, 0], [0.75, 0.175, 0.2, -0.025], [1.05, 0.2, 0.23, -0.055]],
  "wardrope.flats": [[0.04, 0.2, 0.475, 0.2], [0.13, 0.205, 0.475, 0.2], [0.2, 0.198, 0.43, 0.18]],
};

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material) {
  const object = new THREE.Mesh(geometry, material);
  object.castShadow = true;
  object.receiveShadow = true;
  return object;
}

/** A closed slab, because the bottom of a sole can be seen when orbiting low. */
function sole(material: THREE.Material) {
  const [bottom, top] = SOLE;
  return mesh(sectionGeometry([[bottom[0], 0, 0, bottom[3]], bottom, top, [top[0] + 0.001, 0, 0, top[3]]], 60), material);
}

export function createShoes(templateId: ShoeTemplateId) {
  const pair = new THREE.Group();
  pair.name = templateId;
  const upper = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7, side: THREE.DoubleSide });
  const soleMaterial = new THREE.MeshStandardMaterial({ color: templateId === "wardrope.sneakers" ? "#fafafa" : "#2b2622", roughness: 0.8, side: THREE.DoubleSide });
  soleMaterial.userData.fixedColor = true;
  for (const side of [-1, 1]) {
    const shoe = new THREE.Group();
    shoe.position.x = side * FOOT_X;
    shoe.add(sole(soleMaterial));
    if (templateId === "wardrope.sandals") {
      // Straps cross the foot from one edge of the sole to the other.
      for (const [z, height, width] of [[0.42, 0.24, 0.2], [0.2, 0.3, 0.2]]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-width, 0.05, z), new THREE.Vector3(-width * 0.92, height * 0.65, z), new THREE.Vector3(0, height, z),
          new THREE.Vector3(width * 0.92, height * 0.65, z), new THREE.Vector3(width, 0.05, z),
        ]);
        shoe.add(mesh(new THREE.TubeGeometry(curve, 32, 0.035, 10), upper));
      }
    } else {
      shoe.add(mesh(sectionGeometry(UPPERS[templateId]), upper));
    }
    pair.add(shoe);
  }
  return pair;
}
