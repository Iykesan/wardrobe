import type { GarmentTemplateId } from "@/shared/types/wardrobe";

export type GarmentSlot = "head" | "top" | "bottom" | "shoes" | "outerwear";

export type GarmentManifest = {
  id: GarmentTemplateId;
  slot: GarmentSlot;
  label: string;
  /** Used when neither the item nor its name gives a color. */
  defaultColor: string;
  /** Fitted model under /models, or null when the shape is built in code. */
  model: string | null;
  source: string;
  license: string;
  /** Mannequin parts this garment replaces, because they would show through it. */
  hides?: readonly string[];
};

const LICENSED = {
  source: "https://sketchfab.com/3d-models/basic-t-shirt-71bdf5940b5d41b8b46628a615e9b0ed",
  license: "CC BY 4.0, MadeByYeshe",
};
const ORIGINAL = { model: null, license: "Original project geometry" };
const BOTTOM = { ...ORIGINAL, slot: "bottom", source: "src/features/preview/garments/trousers.ts" } as const;
const SHOES = { ...ORIGINAL, slot: "shoes", source: "src/features/preview/garments/shoes.ts" } as const;

export const GARMENT_MANIFESTS: Readonly<Record<GarmentTemplateId, GarmentManifest>> = {
  "wardrope.cap": { id: "wardrope.cap", slot: "head", label: "Cap", defaultColor: "#26324d", model: "/models/cap.glb", source: "scripts/asset-pipeline/build-cap.mjs", license: ORIGINAL.license },
  "wardrope.tshirt": { id: "wardrope.tshirt", slot: "top", label: "T-shirt", defaultColor: "#ffffff", model: "/models/tshirt.glb", ...LICENSED },
  "wardrope.oversized-tshirt": { id: "wardrope.oversized-tshirt", slot: "top", label: "Oversized T-shirt", defaultColor: "#d6cfc1", model: "/models/oversized-tshirt.glb", ...LICENSED },
  "wardrope.long-sleeve": { id: "wardrope.long-sleeve", slot: "top", label: "Long-sleeve top", defaultColor: "#8fb3d9", model: "/models/long-sleeve.glb", ...LICENSED },
  "wardrope.hoodie": { id: "wardrope.hoodie", slot: "top", label: "Hoodie", defaultColor: "#6b7280", model: "/models/hoodie.glb", ...LICENSED },
  "wardrope.jeans": { id: "wardrope.jeans", label: "Jeans", defaultColor: "#5f83b8", ...BOTTOM, model: "/models/jeans.glb", source: "scripts/asset-pipeline/build-jeans.mjs" },
  "wardrope.trousers": { id: "wardrope.trousers", label: "Trousers", defaultColor: "#334155", ...BOTTOM },
  "wardrope.wide-leg-pants": { id: "wardrope.wide-leg-pants", label: "Wide-leg pants", defaultColor: "#a8906f", ...BOTTOM },
  "wardrope.shorts": { id: "wardrope.shorts", label: "Shorts", defaultColor: "#b5a27f", ...BOTTOM },
  "wardrope.skirt": { id: "wardrope.skirt", label: "Skirt", defaultColor: "#7c3f58", ...BOTTOM },
  "wardrope.sneakers": { id: "wardrope.sneakers", label: "Sneakers", defaultColor: "#f1f1ee", slot: "shoes", model: "/models/sneakers.glb", source: "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/MaterialsVariantsShoe", license: "CC BY 4.0, Shopify", hides: ["left.foot", "right.foot"] },
  "wardrope.boots": { id: "wardrope.boots", label: "Boots", defaultColor: "#5b3a24", ...SHOES },
  "wardrope.flats": { id: "wardrope.flats", label: "Flats", defaultColor: "#1f1f1f", ...SHOES },
  "wardrope.sandals": { id: "wardrope.sandals", label: "Sandals", defaultColor: "#8a5a33", ...SHOES },
  "wardrope.jacket": { id: "wardrope.jacket", slot: "outerwear", label: "Jacket", defaultColor: "#3f4a3c", model: "/models/jacket.glb", ...LICENSED },
  "wardrope.coat": { id: "wardrope.coat", slot: "outerwear", label: "Coat", defaultColor: "#b08d5b", model: "/models/coat.glb", ...LICENSED },
};

export const GARMENT_CATALOG: readonly GarmentManifest[] = Object.values(GARMENT_MANIFESTS);

export function getGarmentManifest(id: string): GarmentManifest | undefined {
  return Object.hasOwn(GARMENT_MANIFESTS, id) ? GARMENT_MANIFESTS[id as GarmentTemplateId] : undefined;
}
