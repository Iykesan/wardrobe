import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import * as THREE from "three";
import { createMannequin } from "../src/features/preview/mannequin";
import { createBottom } from "../src/features/preview/garments/trousers";
import { garmentColor, parseColor } from "../src/features/preview/garments/colors";
import { GARMENT_CATALOG, getGarmentManifest } from "../src/features/preview/garments/manifest";
import { matchGarment } from "../src/features/preview/garments/match";
import { GARMENT_TEMPLATE_IDS } from "../src/shared/types/wardrobe";

test("every shape can be shown, and licensed models exist and credit their author", () => {
  assert.deepEqual(GARMENT_CATALOG.map(({ id }) => id).sort(), [...GARMENT_TEMPLATE_IDS].sort());
  for (const { id, model, license, source } of GARMENT_CATALOG) {
    if (!model) continue;
    assert.ok(existsSync(`public${model}`), `${id} is missing public${model}`);
    // Models download on phones, so none may grow past this.
    assert.ok(statSync(`public${model}`).size < 1.6 * 1024 * 1024, `${id} is too large`);
    if (source.startsWith("https://")) assert.match(license, /CC BY 4\.0, (MadeByYeshe|Shopify)/);
    else {
      assert.equal(license, "Original project geometry");
      assert.ok(existsSync(source), `${id} names a missing script`);
    }
  }
  assert.equal(getGarmentManifest("toString"), undefined);
});

test("garments only hide mannequin parts that exist", () => {
  const { regions } = createMannequin().userData;
  for (const { hides = [] } of GARMENT_CATALOG) for (const part of hides) assert.ok(regions[part], part);
});

const categories = ["Tops", "Bottoms", "Shoes", "Outerwear", "Accessories"].map((name, order) => ({ id: name, name, order }));
const subcategories = [["Tops", "T-Shirts"], ["Tops", "Hoodies"], ["Tops", "Shirts"], ["Bottoms", "Jeans"], ["Shoes", "Boots"], ["Outerwear", "Coats"], ["Accessories", "Hats"], ["Bottoms", "Favorites"]]
  .map(([categoryId, name], order) => ({ id: name, categoryId, name, order }));
const match = (name: string, categoryId = "Tops", subcategoryId = "T-Shirts", templateId?: "wardrope.skirt") =>
  matchGarment({ name, categoryId, subcategoryId, representation: templateId && { templateId, fidelity: "customized-template" } }, categories, subcategories)?.id ?? null;

test("items get a shape from their name, then subcategory, then category", () => {
  // New items start as Tops / T-Shirts, so a telling name has to win.
  assert.equal(match("Blue jeans"), "wardrope.jeans");
  assert.equal(match("Jean jacket"), "wardrope.jacket");
  assert.equal(match("Grey sweatpants"), "wardrope.trousers");
  assert.equal(match("Short-sleeve shirt"), "wardrope.tshirt");
  assert.equal(match("Oxford shirt", "Tops", "Shirts"), "wardrope.long-sleeve");
  assert.equal(match("Blue shirt"), "wardrope.tshirt");
  assert.equal(match("Blue shirt", "Bottoms", "Jeans"), "wardrope.long-sleeve");
  assert.equal(match("Tie-dye tee"), "wardrope.tshirt");
  assert.equal(match("Old faithful", "Shoes", "Boots"), "wardrope.boots");
  assert.equal(match("Old faithful", "Outerwear", "Coats"), "wardrope.coat");
  assert.equal(match("Old faithful", "Bottoms", "Favorites"), "wardrope.trousers");
});

test("a chosen shape wins, and items the mannequin cannot wear have none", () => {
  assert.equal(match("Blue jeans", "Tops", "T-Shirts", "wardrope.skirt"), "wardrope.skirt");
  assert.equal(match("Old faithful", "Accessories", "Hats"), "wardrope.cap");
  assert.equal(match("Navy baseball cap"), "wardrope.cap");
  assert.equal(match("Cap-sleeve top"), "wardrope.tshirt");
  assert.equal(match("Wool beanie"), null);
  assert.equal(match("Summer dress"), null);
});

test("colors are read from hex values and plain descriptions", () => {
  assert.equal(parseColor(" #D94848 "), "#d94848");
  assert.equal(parseColor("Dark green"), "darkgreen");
  assert.equal(parseColor("Cloud white"), "white");
  assert.equal(parseColor("Navy blue"), "navy");
  assert.equal(parseColor("Charcoal"), "#36393f");
  assert.equal(parseColor("url(x)"), null);
  assert.equal(parseColor(undefined), null);
});

test("a chosen color wins over the item's color, its name and the default", () => {
  const jeans = getGarmentManifest("wardrope.jeans")!;
  const representation = { templateId: jeans.id, fidelity: "customized-template" as const };
  assert.equal(garmentColor({ name: "Red jeans", color: "Black", representation: { ...representation, color: "Pink" } }, jeans), "pink");
  assert.equal(garmentColor({ name: "Red jeans", color: "Black", representation }, jeans), "black");
  assert.equal(garmentColor({ name: "Red jeans" }, jeans), "red");
  assert.equal(garmentColor({ name: "Weekend jeans" }, jeans), jeans.defaultColor);
});

for (const templateId of ["wardrope.trousers", "wardrope.jeans", "wardrope.wide-leg-pants"] as const) test(`${templateId} covers the mannequin's legs and hips from every side`, () => {
  const mannequin = createMannequin();
  const trousers = createBottom(templateId);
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
