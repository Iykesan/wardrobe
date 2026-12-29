# Clothing asset audit — 2026-03-10

## Approved runtime assets

| Template | Asset | License/source | Status |
|---|---|---|---|
| T-shirt, oversized T-shirt, long-sleeve top, hoodie, jacket, coat | `public/models/*.glb`, plus the shared `basic-tshirt-normal.jpg` | All reshaped from ["Basic T-Shirt"](https://sketchfab.com/3d-models/basic-t-shirt-71bdf5940b5d41b8b46628a615e9b0ed) by MadeByYeshe, CC BY 4.0: commercial use and changes allowed, credit required (shown on the Preview page and in `public/models/basic-tshirt.license.txt`) | Runtime-ready, 175 to 465 KiB each, downloaded when first worn. Source in `assets/basic_t-shirt/` |
| Trousers, jeans, wide-leg pants, shorts, skirt | `trousers.ts` | Original project geometry | Runtime-ready |
| Sneakers, boots, flats, sandals | `shoes.ts` | Original project geometry | Runtime-ready |
| T-shirt fallback | `tshirt.ts` | Original project geometry | Shown only if the T-shirt model fails to load |

The list of shapes is `src/features/preview/garments/manifest.ts`. `match.ts` picks one for each wardrobe item.

These are reusable templates, not exact reconstructions of owned garments.

## Earlier search for external models

Jeans and sneakers were later made in code, so these are no longer needed.

The first reusable library milestone also calls for straight-leg jeans and low-top sneakers. No suitable redistributable candidates were approved during the audit:

- [Poly Haven apparel category](https://polyhaven.com/models/apparel-personal-items) and [license](https://polyhaven.com/license): the license is CC0 and permits commercial use and redistribution without required attribution, but the inspected category did not provide a regular T-shirt, jeans, or low-top sneakers suitable for this mannequin. It contains accessories, boots, hats, and workwear instead.
- [Sketchfab downloadable T-shirt search](https://sketchfab.com/search?type=models&q=t-shirt&features=downloadable): individual author/license/redistribution terms could not be verified from the extracted search result, so no asset was downloaded.
- [CGTrader terms](https://www.cgtrader.com/pages/terms-and-conditions): marketplace licenses are seller/asset-specific. A generic marketplace listing is not evidence that redistribution inside this application is permitted.
- [BlenderKit licenses](https://www.blenderkit.com/docs/licenses/): commercial use is available, but the royalty-free license prohibits reselling the model in the same form; each candidate requires individual review. No candidate was approved.

No gated download was bypassed, and no binary was added without source/license and topology evidence. Blender and glTF conversion tools are not installed locally.

## Required approval record before adding a binary

For each future GLB, record the author, exact source URL, license text/link, commercial-use and redistribution permission, attribution requirement, source format, modified/exported version, vertex/texture budget, mannequin compatibility review, and front/side/back screenshots. Keep binaries in the public asset directory, never in wardrobe localStorage.
