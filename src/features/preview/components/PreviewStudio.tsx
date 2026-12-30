"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import * as THREE from "three";
import { createStudioLight } from "../studio-light";
import ClosetPicker, { type ClosetChoice, type ClosetSection } from "./ClosetPicker";
import { createMannequin, disposeMannequin } from "../mannequin";
import { disposeGarment, loadGarment, tintGarment, type LoadedGarment } from "../garments/library";
import { GARMENT_CATALOG, getGarmentManifest, type GarmentSlot } from "../garments/manifest";
import { garmentColor } from "../garments/colors";
import { matchGarment } from "../garments/match";
import { GARMENT_SLOT_ORDER, resolveOutfitPreview, type OutfitPreviewIssue } from "../outfit-preview";
import { useWardrobe } from "@/features/wardrobe/hooks/useWardrobe";
import type { GarmentTemplateId } from "@/shared/types/wardrobe";

type View = "front" | "side" | "back";
const angles = { front: 0, side: Math.PI / 2, back: Math.PI };

type Choice = ClosetChoice & { templateId: GarmentTemplateId };
type Wearing = { slot: GarmentSlot; templateId: GarmentTemplateId; color: string; name: string }[];
type SceneState = {
  figure: THREE.Group;
  regions: Record<string, THREE.Object3D>;
  slots: Record<GarmentSlot, THREE.Group>;
  load: (templateId: GarmentTemplateId) => Promise<LoadedGarment>;
  camera: THREE.OrthographicCamera;
  /** Draws on the next frame; pass true when something other than the camera moved. */
  render: (shadows?: boolean) => void;
};
const SLOT_LABELS: Record<GarmentSlot, string> = { head: "Headwear", top: "Tops", bottom: "Bottoms", shoes: "Shoes", outerwear: "Outerwear" };
const EXAMPLES: Choice[] = GARMENT_CATALOG.map(({ id, label, defaultColor }) => ({ id: `example:${id}`, name: label, shape: label, color: defaultColor, templateId: id }));
const CAMERA_DEFAULT = { azimuth: 0, elevation: 0.04, zoom: 1, height: 3.75 };
type Focus = "outfit" | "head" | "top" | "bottom" | "shoes";
const FOCUS: Record<Focus, { label: string; zoom: number; height: number }> = {
  outfit: { label: "Whole outfit", zoom: CAMERA_DEFAULT.zoom, height: CAMERA_DEFAULT.height },
  head: { label: "Head", zoom: 4, height: 6.9 },
  top: { label: "Top", zoom: 2.4, height: 4.85 },
  bottom: { label: "Bottom", zoom: 2.1, height: 2.6 },
  shoes: { label: "Shoes", zoom: 4.5, height: 0.45 },
};
const ELEVATION_LIMIT = 0.65;
const ZOOM_MIN = 0.75;
const ZOOM_MAX = 6;

export default function PreviewStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SceneState | null>(null);
  const [view, setView] = useState<View>("front");
  const [failed, setFailed] = useState(false);
  const [loadNotes, setLoadNotes] = useState<string[]>([]);
  const [shownKey, setShownKey] = useState("[]");
  const { items, outfits, categories, subcategories, isHydrated, initialize } = useWardrobe();
  // A slot missing here has not been touched, so it shows its first choice.
  const [selection, setSelection] = useState<Partial<Record<GarmentSlot, string | null>>>({});
  const [selectedOutfitId, setSelectedOutfitId] = useState("");
  const [outfitIssues, setOutfitIssues] = useState<OutfitPreviewIssue[]>([]);
  const cameraState = useRef({ ...CAMERA_DEFAULT });
  const dragState = useRef<{ x: number; y: number } | null>(null);

  const closet = useMemo(() => {
    const owned = new Map<string, Choice>();
    const unsupported: string[] = [];
    for (const item of items) {
      const manifest = matchGarment(item, categories, subcategories);
      if (manifest) owned.set(item.id, { id: item.id, name: item.name, shape: manifest.label, color: garmentColor(item, manifest), templateId: manifest.id });
      else unsupported.push(item.name);
    }
    return { owned, unsupported };
  }, [items, categories, subcategories]);

  const sections: (Omit<ClosetSection, "choices"> & { choices: Choice[] })[] = GARMENT_SLOT_ORDER.map((slot) => {
    const fits = (choice: Choice) => getGarmentManifest(choice.templateId)?.slot === slot;
    const mine = [...closet.owned.values()].filter(fits);
    const choices = mine.length > 0 ? mine : EXAMPLES.filter(fits);
    const selected = selection[slot];
    // A coat or cap is optional, so neither is added to someone's own clothes.
    const optional = slot === "outerwear" || (slot === "head" && closet.owned.size > 0);
    const first = optional ? null : choices[0].id;
    const selectedId = selected === null || choices.some(({ id }) => id === selected) ? selected! : first;
    return { slot, label: SLOT_LABELS[slot], choices, examples: mine.length === 0, selectedId };
  });
  const wearing: Wearing = isHydrated
    ? sections.flatMap(({ slot, choices, selectedId }) => {
        const choice = choices.find(({ id }) => id === selectedId);
        return choice ? [{ slot, templateId: choice.templateId, color: choice.color, name: choice.name }] : [];
      })
    : [];
  // A stable key, so the scene only changes when the clothes do.
  const wearingKey = JSON.stringify(wearing);

  const selectChoice = (slot: GarmentSlot, choiceId: string | null) => {
    setSelection((current) => ({ ...current, [slot]: choiceId }));
    setSelectedOutfitId("");
    setOutfitIssues([]);
  };
  const undress = () => {
    setSelection({ head: null, top: null, bottom: null, shoes: null, outerwear: null });
    setSelectedOutfitId("");
    setOutfitIssues([]);
  };
  const selectOutfit = (outfitId: string) => {
    setSelectedOutfitId(outfitId);
    setOutfitIssues([]);
    if (!outfitId) return;
    const result = resolveOutfitPreview({
      outfitId,
      outfits,
      items: items.map((item) => {
        const templateId = closet.owned.get(item.id)?.templateId;
        return { id: item.id, name: item.name, representation: templateId && { templateId } };
      }),
    });
    setSelection(Object.fromEntries(GARMENT_SLOT_ORDER.map((slot) => [slot, result.bySlot[slot]?.itemId ?? null])));
    setOutfitIssues(result.issues);
  };
  const itemName = (id: string) => items.find((item) => item.id === id)?.name ?? "An item";
  const describeIssue = (issue: OutfitPreviewIssue) => {
    switch (issue.code) {
      case "outfit-not-found": return "This outfit no longer exists.";
      case "item-not-found": return "An item in this outfit was deleted.";
      case "slot-conflict": return `Only ${itemName(issue.chosenItemId)} is shown. The mannequin can wear one of these at a time: ${issue.itemIds.map(itemName).join(", ")}.`;
      default: return `${itemName(issue.itemId)} can't be shown on the mannequin yet.`;
    }
  };

  useEffect(() => {
    if (!isHydrated) void initialize();
  }, [initialize, isHydrated]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    } catch {
      const timer = window.setTimeout(() => setFailed(true), 0);
      return () => window.clearTimeout(timer);
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadows change with the clothes and the pose, not with the camera.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#cbd2d5");
    const camera = new THREE.OrthographicCamera(-3, 3, 4.4, -4.4, 0.1, 50);
    camera.position.set(0, 4.25, 16);
    camera.lookAt(0, 3.75, 0);
    // A soft studio around the figure gives fabric, metal and rubber something
    // to reflect; the key light then only has to shape the folds.
    const environment = createStudioLight(renderer);
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.55;
    const key = new THREE.DirectionalLight("#fff7ed", 2.6);
    key.position.set(4, 10, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 5, bottom: -6, far: 30 });
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 4;
    scene.add(key);
    const fill = new THREE.DirectionalLight("#c9dcff", 0.8);
    fill.position.set(-5, 5, -3);
    scene.add(fill);
    const rim = new THREE.DirectionalLight("#ffffff", 1.3);
    rim.position.set(-3, 7, -8);
    scene.add(rim);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const model = createMannequin();
    const slots = { head: new THREE.Group(), top: new THREE.Group(), bottom: new THREE.Group(), shoes: new THREE.Group(), outerwear: new THREE.Group() };
    // Each garment is loaded once and reused when it is put on again.
    const garments = new Map<GarmentTemplateId, Promise<LoadedGarment>>();
    const load = (templateId: GarmentTemplateId) => {
      const existing = garments.get(templateId);
      if (existing) return existing;
      const garment = loadGarment(templateId);
      garments.set(templateId, garment);
      // Forget failures, so choosing the garment again retries the download.
      garment.catch(() => garments.delete(templateId));
      return garment;
    };
    // Everything worn turns with the mannequin, so presets rotate one group.
    const figure = new THREE.Group();
    figure.add(model, ...Object.values(slots));
    scene.add(figure);
    let frame = 0;
    const draw = () => {
      frame = 0;
      renderer.render(scene, camera);
      canvas.dataset.rendered = "true";
    };
    // Several changes in one frame, such as a fast drag, are drawn once.
    const render = (shadows = false) => {
      if (shadows) renderer.shadowMap.needsUpdate = true;
      if (!frame) frame = requestAnimationFrame(draw);
      // Expose the real camera state so tests can assert actual orientation/zoom.
      canvas.dataset.cameraAzimuth = Math.atan2(camera.position.x, camera.position.z).toFixed(3);
      canvas.dataset.cameraElevation = camera.position.y.toFixed(3);
      canvas.dataset.cameraZoom = camera.zoom.toFixed(3);
    };
    sceneRef.current = { figure, regions: model.userData.regions, slots, load, camera, render };
    const resize = () => {
      const aspect = canvas.clientWidth / canvas.clientHeight;
      const halfHeight = Math.max(3.95, 1.98 / aspect);
      camera.left = -halfHeight * aspect;
      camera.right = halfHeight * aspect;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      sceneRef.current = null;
      disposeMannequin(model);
      garments.forEach((garment) => garment.then(({ object }) => disposeGarment(object), () => {}));
      floor.geometry.dispose();
      floor.material.dispose();
      key.shadow.map?.dispose();
      environment.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const current = sceneRef.current;
    const canvas = canvasRef.current;
    if (!current || !canvas) return;
    let cancelled = false;
    const clothes = JSON.parse(wearingKey) as Wearing;
    void Promise.all(clothes.map(async (entry) => ({
      ...entry,
      garment: await current.load(entry.templateId).catch(() => null),
    }))).then((loaded) => {
      // A newer choice, or leaving the page, makes this one out of date.
      if (cancelled) return;
      Object.values(current.slots).forEach((slot) => slot.clear());
      const notes: string[] = [];
      const hidden = new Set<string>();
      for (const { slot, templateId, color, name, garment } of loaded) {
        if (!garment) {
          notes.push(`${name} could not be loaded. Choose it again to retry.`);
          continue;
        }
        tintGarment(garment.object, color);
        current.slots[slot].add(garment.object);
        if (garment.simplified) notes.push(`The ${getGarmentManifest(templateId)!.label} model could not be loaded, so a simpler shape is shown.`);
        else getGarmentManifest(templateId)?.hides?.forEach((part) => hidden.add(part));
      }
      Object.entries(current.regions).forEach(([part, region]) => { region.visible = !hidden.has(part); });
      current.render(true);
      setLoadNotes(notes);
      setShownKey(wearingKey);
      // Describes what is really in the scene, so tests can check it.
      canvas.dataset.wearing = loaded.filter(({ garment }) => garment)
        .map(({ slot, templateId, color, garment }) => `${slot}=${templateId}:${color}${garment!.simplified ? ":simplified" : ""}`).join(" ");
    });
    return () => { cancelled = true; };
  }, [wearingKey]);

  useEffect(() => {
    const current = sceneRef.current;
    if (!current) return;
    current.figure.rotation.y = angles[view];
    current.render(true);
    if (canvasRef.current) canvasRef.current.dataset.view = view;
  }, [view]);

  // Apply the orbit state to the real camera. The model keeps its preset
  // rotation; only the camera orbits, so drag and presets never fight.
  const applyCamera = useCallback(() => {
    const current = sceneRef.current;
    if (!current) return;
    const { azimuth, elevation, zoom, height } = cameraState.current;
    current.camera.position.set(Math.sin(azimuth) * 16, height + 0.5 + elevation * 5, Math.cos(azimuth) * 16);
    current.camera.lookAt(0, height, 0);
    current.camera.zoom = zoom;
    current.camera.updateProjectionMatrix();
    current.render();
  }, []);

  // A native, non-passive wheel listener is required: React's onWheel is
  // passive, so it cannot preventDefault and the page scrolls while zooming.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      cameraState.current.zoom = THREE.MathUtils.clamp(cameraState.current.zoom * Math.exp(-event.deltaY * 0.001), ZOOM_MIN, ZOOM_MAX);
      applyCamera();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [applyCamera]);

  const resetCamera = () => {
    cameraState.current = { ...CAMERA_DEFAULT };
    setView("front");
    const current = sceneRef.current;
    if (current) {
      // Restore the preset orientation directly so reset also works when
      // "front" is already the selected view and the effect will not re-run.
      current.figure.rotation.y = angles.front;
      current.render(true);
    }
    applyCamera();
  };

  const lookAt = (option: Focus) => {
    cameraState.current.zoom = FOCUS[option].zoom;
    cameraState.current.height = FOCUS[option].height;
    applyCamera();
  };

  const selectView = (option: View) => {
    // A preset is a canonical orientation: reset the orbit offset so it stays
    // correct after a drag, even when the same view is clicked again.
    cameraState.current.azimuth = CAMERA_DEFAULT.azimuth;
    cameraState.current.elevation = CAMERA_DEFAULT.elevation;
    setView(option);
    applyCamera();
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    dragState.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const previous = dragState.current;
    if (!previous) return;
    cameraState.current.azimuth += (event.clientX - previous.x) * 0.012;
    cameraState.current.elevation = THREE.MathUtils.clamp(cameraState.current.elevation + (event.clientY - previous.y) * 0.008, -ELEVATION_LIMIT, ELEVATION_LIMIT);
    previous.x = event.clientX;
    previous.y = event.clientY;
    applyCamera();
  };
  const handlePointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    dragState.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    const step = Math.PI / 12;
    switch (event.key) {
      case "ArrowLeft":
        cameraState.current.azimuth -= step;
        break;
      case "ArrowRight":
        cameraState.current.azimuth += step;
        break;
      case "ArrowUp":
        cameraState.current.elevation = THREE.MathUtils.clamp(cameraState.current.elevation + 0.1, -ELEVATION_LIMIT, ELEVATION_LIMIT);
        break;
      case "ArrowDown":
        cameraState.current.elevation = THREE.MathUtils.clamp(cameraState.current.elevation - 0.1, -ELEVATION_LIMIT, ELEVATION_LIMIT);
        break;
      case "+":
      case "=":
        cameraState.current.zoom = THREE.MathUtils.clamp(cameraState.current.zoom * 1.15, ZOOM_MIN, ZOOM_MAX);
        break;
      case "-":
      case "_":
        cameraState.current.zoom = THREE.MathUtils.clamp(cameraState.current.zoom / 1.15, ZOOM_MIN, ZOOM_MAX);
        break;
      case "Home":
      case "0":
        resetCamera();
        return;
      default:
        return;
    }
    event.preventDefault();
    applyCamera();
  };

  const notes = [...outfitIssues.map(describeIssue), ...loadNotes];
  const description = wearing.length > 0 ? `Mannequin wearing ${wearing.map(({ name }) => name).join(", ")}` : "Mannequin without clothes";

  return (
    <section aria-label="Dressing room" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* Stays in view, so each choice can be seen while scrolling the list. */}
      <div className="sticky top-0 z-10 flex flex-col gap-3 self-start bg-canvas pb-2 lg:top-4">
        <div className="flex items-center justify-between gap-2">
          <div role="group" aria-label="Preview angle" className="flex gap-2">
            {(["front", "side", "back"] as View[]).map((option) => (
              <button type="button" key={option} aria-pressed={view === option} onClick={() => selectView(option)} className={`rounded-lg px-3 py-2 text-sm capitalize sm:px-4 ${view === option ? "bg-accent text-white" : "bg-white text-ink"}`}>{option}</button>
            ))}
          </div>
          <button type="button" onClick={resetCamera} className="rounded-lg bg-white px-3 py-2 text-sm text-ink sm:px-4">Reset camera</button>
        </div>
        <div role="group" aria-label="Look closer" className="flex flex-wrap gap-1">
          {(Object.keys(FOCUS) as Focus[]).map((option) => (
            <button type="button" key={option} onClick={() => lookAt(option)} className="rounded-lg px-2 py-1 text-xs font-medium text-muted hover:bg-white hover:text-ink">{FOCUS[option].label}</button>
          ))}
        </div>
        <div className="relative">
          <canvas ref={canvasRef} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} onKeyDown={handleKeyDown} tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - Home" aria-describedby="studio-camera-help" role="img" aria-label={description} className="h-[45vh] min-h-[300px] w-full touch-pan-y rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:h-[620px] lg:max-h-[calc(100vh-8rem)]" />
          {!failed && shownKey !== wearingKey && <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-sm text-ink/70">Getting the clothes ready…</p>}
        </div>
        {failed && <p role="alert">3D graphics are unavailable. Your wardrobe and planner remain usable.</p>}
        {notes.length > 0 && (
          <ul role="status" className="space-y-1 text-sm text-ink">
            {notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        )}
        <p id="studio-camera-help" className="hidden text-xs text-muted sm:block">Drag to turn, scroll to zoom. With the mannequin focused, arrow keys turn it, + and - zoom, and Home resets the camera.</p>
      </div>
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-ink">Choose clothes</h2>
          <button type="button" onClick={undress} className="text-sm font-medium text-accent">Take everything off</button>
        </div>
        {isHydrated && outfits.length > 0 && (
          <label className="flex flex-col gap-1 text-sm text-muted">
            <span className="font-medium text-ink">Put on a saved outfit</span>
            <select value={selectedOutfitId} onChange={(event) => selectOutfit(event.target.value)} className="rounded-lg border border-border bg-white px-3 py-2 text-ink">
              <option value="">Choose an outfit</option>
              {outfits.map((outfit) => <option key={outfit.id} value={outfit.id}>{outfit.name || "Untitled outfit"}</option>)}
            </select>
          </label>
        )}
        {isHydrated && <ClosetPicker sections={sections} onSelect={selectChoice} />}
        {closet.unsupported.length > 0 && <p className="text-xs text-muted">Not available on the mannequin yet: {closet.unsupported.join(", ")}.</p>}
      </div>
      <div className="space-y-1 text-xs text-muted lg:col-span-2">
        <p>Clothes are general shapes in your item&apos;s color. They don&apos;t show the exact garment or predict how it fits.</p>
        <p>
          Tops and outerwear based on <a className="underline" href={getGarmentManifest("wardrope.tshirt")!.source}>&ldquo;Basic T-Shirt&rdquo;</a> by <a className="underline" href="https://sketchfab.com/MadeByYeshe">MadeByYeshe</a> and sneakers based on <a className="underline" href={getGarmentManifest("wardrope.sneakers")!.source}>&ldquo;Materials Variants Shoe&rdquo;</a> by Shopify, both licensed under <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Reshaped to fit the mannequin.
        </p>
      </div>
    </section>
  );
}
