import * as THREE from "three";

/**
 * The surroundings that garments reflect: a pale room with soft light panels.
 *
 * Flat colors and a small size keep this quick, because it is made before the
 * first picture appears. Cloth blurs what it reflects, so more would not show.
 */
export function createStudioLight(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene();
  const box = new THREE.BoxGeometry();
  const materials: THREE.Material[] = [];
  const add = (brightness: number, size: [number, number, number], position: [number, number, number], inside = false) => {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(brightness), side: inside ? THREE.BackSide : THREE.FrontSide });
    materials.push(material);
    const mesh = new THREE.Mesh(box, material);
    mesh.scale.set(...size);
    mesh.position.set(...position);
    room.add(mesh);
  };
  add(0.55, [20, 12, 20], [0, 0, 0], true);
  add(0.3, [20, 0.1, 20], [0, -5.9, 0]);
  // Overhead, both sides, and in front behind the viewer.
  add(7, [8, 0.1, 8], [0, 5.8, 0]);
  add(5, [0.1, 6, 5], [-9.8, 1, 3]);
  add(5, [0.1, 6, 5], [9.8, 1, 3]);
  add(3, [7, 5, 0.1], [0, 1, 9.8]);
  add(3, [5, 5, 0.1], [0, 1, -9.8]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, 0, 0.1, 100, { size: 64 });
  pmrem.dispose();
  box.dispose();
  materials.forEach((material) => material.dispose());
  return environment;
}
