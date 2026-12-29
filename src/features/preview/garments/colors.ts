import * as THREE from "three";
import type { GarmentManifest } from "./manifest";
import type { WardrobeItem } from "@/shared/types";

const EXTRA_COLORS: Record<string, string> = {
  burgundy: "#6d1a36", charcoal: "#36393f", cream: "#f5efdc", mustard: "#d1a12a", camel: "#c19a6b", denim: "#3b5b8c",
  rust: "#a8482a", sage: "#9caf88", mint: "#a8dcc2", wine: "#5e1f2f", offwhite: "#f4f1e8", taupe: "#8b7d6f", grey: "#808080", rose: "#d98a94",
  nude: "#d9b99b", sand: "#d6c3a0", emerald: "#1f7a55", cobalt: "#1f4fb0", peach: "#f6c1a0", lilac: "#c3a8dc", stone: "#bdb5a6",
};

function namedColor(word: string) {
  if (Object.hasOwn(EXTRA_COLORS, word)) return EXTRA_COLORS[word];
  return Object.hasOwn(THREE.Color.NAMES, word) ? word : null;
}

/** Reads a color out of free text such as "#d94848", "Dark green" or "Cloud white". */
export function parseColor(text: string | undefined): string | null {
  const value = text?.trim().toLowerCase() ?? "";
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(value)) return value;
  const words = value.split(/[^a-z]+/).filter(Boolean);
  for (let i = 0; i < words.length - 1; i++) {
    const pair = namedColor(words[i] + words[i + 1]);
    if (pair) return pair;
  }
  for (const word of words) {
    const color = namedColor(word);
    if (color) return color;
  }
  return null;
}

export function garmentColor(item: Pick<WardrobeItem, "name" | "color" | "representation">, manifest: GarmentManifest) {
  return parseColor(item.representation?.color) ?? parseColor(item.color) ?? parseColor(item.name) ?? manifest.defaultColor;
}
