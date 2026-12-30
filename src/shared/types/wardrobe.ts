export type Category = {
  id: string;
  name: string;
  order: number;
};

export type Subcategory = {
  id: string;
  categoryId: string;
  name: string;
  order: number;
};

export const GARMENT_TEMPLATE_IDS = [
  "wardrope.tshirt", "wardrope.oversized-tshirt", "wardrope.long-sleeve", "wardrope.hoodie",
  "wardrope.trousers", "wardrope.jeans", "wardrope.wide-leg-pants", "wardrope.shorts", "wardrope.skirt",
  "wardrope.sneakers", "wardrope.boots", "wardrope.flats", "wardrope.sandals",
  "wardrope.jacket", "wardrope.coat",
  "wardrope.cap",
] as const;
export type GarmentTemplateId = (typeof GARMENT_TEMPLATE_IDS)[number];
export type WardrobeRepresentation = {
  templateId: GarmentTemplateId;
  fidelity: "generic-template" | "customized-template" | "item-specific";
  color?: string;
  assetId?: string;
  assetVersion?: string;
  fitVariation?: string;
  materialPreset?: string;
};

export type WardrobeItem = {
  id: string;
  name: string;
  categoryId: string;
  subcategoryId: string;
  visualKey?: string;
  color?: string;
  fit?: string;
  season?: string;
  notes?: string;
  isFavorite: boolean;
  representation?: WardrobeRepresentation;
  createdAt: string;
};
