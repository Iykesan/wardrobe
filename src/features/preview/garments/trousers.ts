import * as THREE from "three";

// [height, centre x, half width, half depth, forward offset] for one leg. Each
// ring clears the matching mannequin ring in `mannequin.ts`. Above the crotch
// the two legs overlap, so together they close around the hips and the line
// where they meet reads as the centre seam.
type LegRing = [number, number, number, number, number];
const HIPS: LegRing[] = [
  [3.1, 0.38, 0.38, 0.43, -0.035], [3.4, 0.36, 0.43, 0.455, -0.035], [3.7, 0.31, 0.47, 0.47, -0.035],
  [3.95, 0.25, 0.48, 0.46, -0.03], [4.12, 0.21, 0.49, 0.45, -0.025],
];
const LEGS: Record<string, LegRing[]> = {
  "wardrope.trousers": [
    [0.42, 0.37, 0.25, 0.27, 0], [0.7, 0.37, 0.25, 0.28, -0.02], [1.2, 0.37, 0.27, 0.31, -0.05],
    [1.7, 0.37, 0.29, 0.31, -0.03], [2.2, 0.37, 0.305, 0.32, 0], [2.7, 0.375, 0.345, 0.37, -0.01], ...HIPS,
  ],
  "wardrope.jeans": [
    [0.36, 0.37, 0.215, 0.25, 0.02], [0.7, 0.37, 0.215, 0.24, -0.02], [1.2, 0.37, 0.245, 0.27, -0.06],
    [1.7, 0.37, 0.265, 0.28, -0.035], [2.2, 0.37, 0.275, 0.285, 0.01], [2.7, 0.375, 0.33, 0.36, -0.01], ...HIPS,
  ],
  "wardrope.wide-leg-pants": [
    [0.2, 0.45, 0.4, 0.44, 0.03], [0.7, 0.44, 0.39, 0.43, 0], [1.2, 0.43, 0.38, 0.42, -0.02],
    [1.7, 0.42, 0.375, 0.41, -0.02], [2.2, 0.41, 0.37, 0.41, -0.02], [2.7, 0.395, 0.37, 0.42, -0.03], ...HIPS,
  ],
  "wardrope.shorts": [
    [2.1, 0.39, 0.36, 0.38, 0], [2.4, 0.385, 0.36, 0.385, -0.01], [2.75, 0.38, 0.365, 0.4, -0.02], ...HIPS,
  ],
};

// A skirt is one closed tube: [height, half width, half depth, forward offset].
const SKIRT: [number, number, number, number][] = [
  [2.05, 0.93, 0.68, -0.02], [2.5, 0.88, 0.62, -0.025], [3, 0.83, 0.56, -0.035], [3.4, 0.79, 0.52, -0.035],
  [3.7, 0.765, 0.485, -0.035], [3.95, 0.725, 0.455, -0.03], [4.12, 0.7, 0.44, -0.025],
];

export type BottomTemplateId = "wardrope.trousers" | "wardrope.jeans" | "wardrope.wide-leg-pants" | "wardrope.shorts" | "wardrope.skirt";

function createTube(rings: LegRing[], side: number, material: THREE.Material) {
  const sides = 48;
  const steps = 60;
  const curve = (index: number) => new THREE.CatmullRomCurve3(rings.map((ring) => new THREE.Vector3(ring[index], ring[index + 1] ?? 0, 0)));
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
  const tube = new THREE.Mesh(geometry, material);
  tube.castShadow = true;
  tube.receiveShadow = true;
  return tube;
}

export function createBottom(templateId: BottomTemplateId) {
  const garment = new THREE.Group();
  garment.name = templateId;
  const material = new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.88, side: THREE.DoubleSide });
  if (templateId === "wardrope.skirt") {
    garment.add(createTube(SKIRT.map(([y, width, depth, forward]) => [y, 0, width, depth, forward]), 1, material));
  } else {
    garment.add(createTube(LEGS[templateId], -1, material), createTube(LEGS[templateId], 1, material));
  }
  return garment;
}
