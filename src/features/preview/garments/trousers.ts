import * as THREE from "three";

function trouserMaterial(color: string) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
}

// [height, centre x, half width, half depth, forward offset] for one leg. Each
// ring clears the matching mannequin ring in `mannequin.ts`. Above the crotch
// the two legs overlap, so together they close around the hips and the line
// where they meet reads as the centre seam.
const LEG_RINGS: [number, number, number, number, number][] = [
  [0.42, 0.37, 0.25, 0.27, 0], [0.7, 0.37, 0.25, 0.28, -0.02], [1.2, 0.37, 0.27, 0.31, -0.05],
  [1.7, 0.37, 0.29, 0.31, -0.03], [2.2, 0.37, 0.305, 0.32, 0], [2.7, 0.375, 0.345, 0.37, -0.01],
  [3.1, 0.38, 0.38, 0.43, -0.035], [3.4, 0.36, 0.43, 0.455, -0.035], [3.7, 0.31, 0.47, 0.47, -0.035],
  [3.95, 0.25, 0.48, 0.46, -0.03], [4.12, 0.21, 0.49, 0.45, -0.025],
];

function createLeg(side: number, material: THREE.Material) {
  const sides = 40;
  const steps = 60;
  const curve = (index: number) => new THREE.CatmullRomCurve3(LEG_RINGS.map((ring) => new THREE.Vector3(ring[index], ring[index + 1] ?? 0, 0)));
  const [heightAndCentre, widthAndDepth, offset] = [curve(0), curve(2), curve(4)];
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const { x: height, y: centre } = heightAndCentre.getPoint(i / steps);
    const { x: width, y: depth } = widthAndDepth.getPoint(i / steps);
    const forward = offset.getPoint(i / steps).x;
    for (let j = 0; j < sides; j++) {
      const angle = j / sides * Math.PI * 2;
      positions.push(side * centre + Math.cos(angle) * width, height, Math.sin(angle) * depth + forward);
      if (i < steps) {
        const a = i * sides + j;
        const b = i * sides + (j + 1) % sides;
        indices.push(a, a + sides, b, b, a + sides, b + sides);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const leg = new THREE.Mesh(geometry, material);
  leg.name = side < 0 ? "trousers.leftLeg" : "trousers.rightLeg";
  leg.castShadow = true;
  leg.receiveShadow = true;
  return leg;
}

export function createTrousers(color = "#334155") {
  const garment = new THREE.Group();
  garment.name = "trousers";
  const material = trouserMaterial(color);
  garment.add(createLeg(-1, material), createLeg(1, material));

  garment.userData.garmentType = "trousers";
  garment.userData.material = "denim-template";
  garment.userData.source = "Original project geometry";
  return garment;
}

export function disposeTrousers(garment: THREE.Object3D) {
  const materials = new Set<THREE.Material>();
  garment.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => materials.add(material));
    }
  });
  materials.forEach((material) => material.dispose());
}
