import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createMannequin } from "../src/features/preview/mannequin";
import { createTrousers } from "../src/features/preview/garments/trousers";
import { getGarmentManifest, isManifestCompatible, TSHIRT_MANIFEST } from "../src/features/preview/garments/manifest";

test("the T-shirt manifest credits its licensed model and is a compatible generic template", () => {
  assert.equal(getGarmentManifest("wardrope.tshirt"), TSHIRT_MANIFEST);
  assert.equal(TSHIRT_MANIFEST.assetType, "gltf");
  assert.match(TSHIRT_MANIFEST.license, /CC BY 4\.0.*MadeByYeshe/);
  assert.match(TSHIRT_MANIFEST.source, /^https:\/\/sketchfab\.com\//);
  assert.equal(TSHIRT_MANIFEST.fidelity, "generic-template");
  assert.equal(isManifestCompatible(TSHIRT_MANIFEST, "wardrope-fashion-mannequin-v1"), true);
  assert.equal(isManifestCompatible(TSHIRT_MANIFEST, "unknown-avatar"), false);
});

test("the trousers cover the mannequin's legs and hips from every side", () => {
  const mannequin = createMannequin();
  const trousers = createTrousers();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  trousers.traverse((object) => { if (object instanceof THREE.Mesh) object.material = material; });
  mannequin.updateMatrixWorld(true);

  const exposed: string[] = [];
  for (const name of ["left.thigh", "right.thigh", "left.lowerLeg", "right.lowerLeg"]) {
    const part = mannequin.getObjectByName(name) as THREE.Mesh;
    const position = part.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(position, i);
      if (point.y < 0.5 || point.y > 3.9 || Math.hypot(point.x, point.z) < 0.01) continue;
      // From a covered point, looking straight out always meets fabric.
      const outwards = new THREE.Vector3(point.x, 0, point.z).normalize();
      const ray = new THREE.Raycaster(part.localToWorld(point.clone()), outwards);
      if (ray.intersectObject(trousers, true).length === 0) exposed.push(`${name} ${point.toArray()}`);
    }
  }
  assert.deepEqual(exposed, []);
});
