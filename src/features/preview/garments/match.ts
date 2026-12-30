import { getGarmentManifest, type GarmentManifest } from "./manifest";
import type { Category, Subcategory, WardrobeItem } from "@/shared/types";
import type { GarmentTemplateId } from "@/shared/types/wardrobe";

// Checked in order, so "jean jacket" is a jacket and "sweatpants" are trousers.
const KEYWORDS: [RegExp, GarmentTemplateId | null][] = [
  [/\b(baseball caps?|snapbacks?|caps?(?![- ](?:sleeve|toe))|hats?)\b/, "wardrope.cap"],
  [/\b(beanies?|bags?|backpacks?|totes?|belts?|jewel\w*|necklaces?|earrings?|scar(f|ves)|gloves?|socks?|neckties?|accessor\w*)\b/, null],
  [/\b(dress(es)?|jumpsuits?|overalls)\b/, null],
  [/\b(coats?|overcoats?|raincoats?|trench\w*|parkas?)\b/, "wardrope.coat"],
  [/\b(jackets?|blazers?|bombers?|windbreakers?|cardigans?|outerwear)\b/, "wardrope.jacket"],
  [/\b(wide[- ]leg\w*|palazzo|culottes?|flares?)\b/, "wardrope.wide-leg-pants"],
  [/\b(jeans?|denims?)\b/, "wardrope.jeans"],
  [/\b(shorts)\b/, "wardrope.shorts"],
  [/\b(skirts?)\b/, "wardrope.skirt"],
  [/\b(trousers?|(sweat|track)?pants|chinos?|slacks|joggers?|leggings|bottoms?)\b/, "wardrope.trousers"],
  [/\b(boots?|booties)\b/, "wardrope.boots"],
  [/\b(sandals?|flip[- ]?flops?|slides)\b/, "wardrope.sandals"],
  [/\b(flats|loafers?|oxfords|oxford shoes|ballerinas?|heels|pumps)\b/, "wardrope.flats"],
  [/\b(sneakers?|trainers|runners|shoes?|footwear)\b/, "wardrope.sneakers"],
  [/\b(hoodies?|hooded)\b/, "wardrope.hoodie"],
  [/\b(oversized)\b/, "wardrope.oversized-tshirt"],
  [/\b(t[- ]?shirts?|tees?|polos?|short[- ]sleeve\w*|tanks?)\b/, "wardrope.tshirt"],
  [/\b(shirts?|sweaters?|sweatshirts?|jumpers?|pullovers?|blouses?|knit\w*|long[- ]sleeve\w*|turtlenecks?)\b/, "wardrope.long-sleeve"],
  [/\b(tops?)\b/, "wardrope.tshirt"],
];

// Words that name a kind of clothing without saying which one, so a "Blue
// shirt" filed under T-Shirts is a T-shirt.
const GENERIC = /^(shirts?|tops?|bottoms?|pants|shoes?|footwear|outerwear)$/;

/** The garment a phrase describes, null for something the mannequin cannot wear, or undefined for no idea. */
function matchText(text: string | undefined) {
  const normalized = text?.toLowerCase() ?? "";
  for (const [pattern, templateId] of KEYWORDS) {
    const word = pattern.exec(normalized)?.[0];
    if (word) return { manifest: templateId && getGarmentManifest(templateId), generic: GENERIC.test(word) };
  }
  return undefined;
}

/**
 * Which 3D shape an item gets. A shape chosen on the item wins. Otherwise the
 * item's name decides, because new items start in the first category, and then
 * its subcategory and category.
 */
export function matchGarment(
  item: Pick<WardrobeItem, "name" | "categoryId" | "subcategoryId" | "representation">,
  categories: readonly Category[],
  subcategories: readonly Subcategory[],
): GarmentManifest | null {
  const chosen = item.representation && getGarmentManifest(item.representation.templateId);
  if (chosen) return chosen;
  const name = matchText(item.name);
  const subcategory = matchText(subcategories.find(({ id }) => id === item.subcategoryId)?.name);
  const category = matchText(categories.find(({ id }) => id === item.categoryId)?.name);
  const match = name?.generic && subcategory?.manifest?.slot === name.manifest?.slot ? subcategory : name ?? subcategory ?? category;
  return match?.manifest || null;
}
