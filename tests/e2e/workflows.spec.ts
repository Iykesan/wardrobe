import { expect, test, type Page } from "@playwright/test";

async function setup(page: Page) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByRole("button", { name: "Use defaults" }).click();
  await expect(page).toHaveURL(/\/wardrobe$/);
  await expect(page.getByText("No items yet", { exact: true })).toBeVisible();
}

async function addItem(page: Page, name: string) {
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(page.getByLabel("Item name")).toHaveValue("");
  await page.getByLabel("Item name").fill(name);
  await page.getByRole("button", { name: "Save item", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

const savedState = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("wardrope-store")!).state);
async function addRepresentedItem(page: Page, name: string) {
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await page.getByLabel("Item name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Save item", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}



test("manual clothing can be edited, filtered, favorited and reloaded", async ({ page }) => {
  await setup(page);
  await addItem(page, "Owned shirt");
  expect((await savedState(page)).items[0].color).toBeUndefined();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Item name").fill("Blue work shirt");
  await page.getByRole("button", { name: "Add details" }).click();
  await page.getByLabel("Color", { exact: true }).fill("Blue");
  await page.getByLabel("Notes", { exact: true }).fill("Office");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Toggle favorite" }).click();
  await expect
    .poll(async () => (await savedState(page)).items[0].isFavorite)
    .toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Blue work shirt" })).toBeVisible();
  expect((await savedState(page)).items[0].isFavorite).toBe(true);
  await page.getByRole("button", { name: "Bottoms", exact: true }).click();
  await expect(page.getByText("No matches for this filter")).toBeVisible();
  await page.getByRole("button", { name: "Tops", exact: true }).click();
  await page.getByRole("button", { name: "T-Shirts", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Blue work shirt" })).toBeVisible();
  const search = page.getByPlaceholder("Search items, colors, notes");
  for (const query of ["work", "blue", "office"]) {
    await search.fill(query);
    await expect(page.getByRole("heading", { name: "Blue work shirt" })).toBeVisible();
  }
  await search.fill("nonexistent");
  await expect(page.getByText("No matches for this filter")).toBeVisible();
});

test("wardrobe items can opt into a T-shirt representation without duplicating inventory", async ({ page }) => {
  await setup(page);
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await page.getByLabel("Item name").fill("Preview shirt");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("3D template")).toHaveValue("wardrope.tshirt");
  await page.getByLabel("Preview color").fill("Cloud white");
  await page.getByRole("button", { name: "Save item", exact: true }).click();
  await expect.poll(async () => (await savedState(page)).items.length).toBe(1);
  const state = await savedState(page);
  expect(state.items).toHaveLength(1);
  expect(state.items[0].representation).toEqual({
    templateId: "wardrope.tshirt",
    fidelity: "customized-template",
    color: "Cloud white",
  });
});

// What the renderer says is in the scene, such as "top=wardrope.tshirt:#ffffff".
const wearing = (page: Page) => expect(page.locator("canvas"));
const closet = (page: Page, slot: string) => page.getByRole("group", { name: slot, exact: true });

test("clothes from the wardrobe can be chosen, put on and taken off", async ({ page }) => {
  await setup(page);
  // Plain items: no 3D settings, and all left in the default category.
  for (const name of ["Red tee", "Grey hoodie", "Black jeans", "Beige shorts", "White sneakers", "Brown boots", "Navy jacket"]) await addItem(page, name);
  const before = await savedState(page);
  await page.getByRole("link", { name: "Preview", exact: true }).click();
  // New items are listed first, so pick explicitly rather than rely on order.
  await closet(page, "Tops").getByRole("button", { name: "Red tee" }).click();
  await closet(page, "Bottoms").getByRole("button", { name: "Black jeans" }).click();
  await closet(page, "Shoes").getByRole("button", { name: "White sneakers" }).click();
  await wearing(page).toHaveAttribute("data-wearing", "top=wardrope.tshirt:red bottom=wardrope.jeans:black shoes=wardrope.sneakers:white");
  const firstLook = await page.locator("canvas").screenshot();

  await closet(page, "Tops").getByRole("button", { name: "Grey hoodie" }).click();
  await closet(page, "Bottoms").getByRole("button", { name: "Beige shorts" }).click();
  await closet(page, "Shoes").getByRole("button", { name: "Brown boots" }).click();
  await closet(page, "Outerwear").getByRole("button", { name: "Navy jacket" }).click();
  await wearing(page).toHaveAttribute("data-wearing", "top=wardrope.hoodie:#808080 bottom=wardrope.shorts:beige shoes=wardrope.boots:brown outerwear=wardrope.jacket:navy");
  await expect(page.getByRole("img", { name: "Mannequin wearing Grey hoodie, Beige shorts, Brown boots, Navy jacket" })).toBeVisible();
  expect((await page.locator("canvas").screenshot()).equals(firstLook)).toBe(false);

  await closet(page, "Outerwear").getByRole("button", { name: "None" }).click();
  await wearing(page).toHaveAttribute("data-wearing", /^top=\S+ bottom=\S+ shoes=\S+$/);
  await page.getByRole("button", { name: "Take everything off" }).click();
  await wearing(page).toHaveAttribute("data-wearing", "");
  expect(await savedState(page)).toEqual(before);
});

test("every example garment can be put on without owning anything", async ({ page }) => {
  await page.goto("/preview");
  for (const [slot, count] of [["Headwear", 1], ["Tops", 4], ["Bottoms", 5], ["Shoes", 4], ["Outerwear", 2]] as const) {
    const choices = closet(page, slot).getByRole("button");
    await expect(choices).toHaveCount(count + 1);
    for (let i = 1; i <= count; i++) {
      await choices.nth(i).click();
      await expect(choices.nth(i)).toHaveAttribute("aria-pressed", "true");
      const shape = await choices.nth(i).getAttribute("title");
      const id = shape!.toLowerCase().replace(/ top$/, "").replace("t-shirt", "tshirt").replaceAll(" ", "-");
      await wearing(page).toHaveAttribute("data-wearing", new RegExp(`=wardrope\\.${id}:`));
    }
  }
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("outfits use owned items and plans are replaced, removed and cleaned up", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await setup(page);
  await addItem(page, "Owned shirt");
  await addItem(page, "Owned jacket");
  await page.getByRole("link", { name: "Outfits", exact: true }).click();
  await page.getByRole("button", { name: "Create outfit", exact: true }).click();
  await page.getByLabel("Outfit name (optional)").fill("Work outfit");
  await page.getByRole("button", { name: "Owned shirt", exact: true }).click();
  await page.getByRole("button", { name: "Owned jacket", exact: true }).click();
  await page.getByRole("button", { name: "Create outfit", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Work outfit" })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Outfit name (optional)").fill("Office outfit");
  await page.getByRole("button", { name: "Save outfit", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Toggle favorite" }).click();
  await expect
    .poll(async () => (await savedState(page)).outfits[0].isFavorite)
    .toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Office outfit" })).toBeVisible();
  expect((await savedState(page)).items).toHaveLength(2);
  expect((await savedState(page)).outfits[0].isFavorite).toBe(true);
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await page.getByLabel("Date", { exact: true }).fill("2035-06-15");
  await page.getByRole("combobox", { name: "Outfit", exact: true }).selectOption({ label: "Office outfit" });
  await page.getByRole("button", { name: "Schedule outfit" }).click();
  await expect
    .poll(async () => (await savedState(page)).plans.length)
    .toBe(1);
  await page.getByLabel("Notes (optional)").fill("Meeting");
  await page.getByRole("button", { name: "Update plan" }).click();
  await expect
    .poll(async () => (await savedState(page)).plans[0]?.description)
    .toBe("Meeting");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect
    .poll(async () => (await savedState(page)).plans.length)
    .toBe(0);
  await page.getByRole("combobox", { name: "Outfit", exact: true }).selectOption({ label: "Office outfit" });
  await page.getByRole("button", { name: "Schedule outfit" }).click();
  await expect
    .poll(async () => (await savedState(page)).plans.length)
    .toBe(1);
  await page.getByRole("link", { name: "Wardrobe", exact: true }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).first().click();
  await expect
    .poll(async () => (await savedState(page)).outfits[0]?.itemIds.length)
    .toBe(1);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No items yet", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await savedState(page)).outfits.length)
    .toBe(0);
  expect((await savedState(page)).plans).toHaveLength(0);
});

test("item dialog supports keyboard focus, containment and Escape", async ({ page }) => {
  await setup(page);
  const opener = page.getByRole("button", { name: "Add item", exact: true });
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Add item", exact: true });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Item name")).toBeFocused();
  for (let index = 0; index < 10; index++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
});

test("preview displays a saved top and trousers outfit without changing inventory", async ({ page }) => {
  await setup(page);
  await addRepresentedItem(page, "Preview top");
  await addRepresentedItem(page, "Preview trousers");
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("3D template").selectOption("wardrope.trousers");
  await page.getByLabel("Preview color").fill("#0000ff");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("link", { name: "Outfits", exact: true }).click();
  await page.getByRole("button", { name: "Create outfit", exact: true }).click();
  await page.getByLabel("Outfit name (optional)").fill("Preview look");
  await page.getByRole("button", { name: "Preview top", exact: true }).click();
  await page.getByRole("button", { name: "Preview trousers", exact: true }).click();
  await page.getByRole("button", { name: "Create outfit", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Preview look" })).toBeVisible();
  const before = await savedState(page);
  await page.getByRole("link", { name: "Preview", exact: true }).click();
  const selector = page.getByLabel("Put on a saved outfit");
  await expect(selector).toBeVisible();
  await selector.selectOption({ label: "Preview look" });
  await expect(page.getByRole("img", { name: /^Mannequin w/ })).toHaveAttribute("data-rendered", "true");
  await wearing(page).toHaveAttribute("data-wearing", "top=wardrope.tshirt:#ffffff bottom=wardrope.trousers:#0000ff");
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(await savedState(page)).toEqual(before);
});

// Width in pixels of the strongly blue area, which is only the trousers.
async function blueWidth(page: Page) {
  const image = (await page.locator("canvas").screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 2] > 90 && pixels[i] < 60 && pixels[i + 1] < 90) {
        const x = (i / 4) % bitmap.width;
        min = Math.min(min, x);
        max = Math.max(max, x);
      }
    }
    return max - min;
  }, image);
}

test("trousers turn with the mannequin", async ({ page }) => {
  await setup(page);
  await addRepresentedItem(page, "Blue trousers");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("3D template").selectOption("wardrope.trousers");
  await page.getByLabel("Preview color").fill("#0000ff");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("link", { name: "Outfits", exact: true }).click();
  await page.getByRole("button", { name: "Create outfit", exact: true }).click();
  await page.getByLabel("Outfit name (optional)").fill("Blue look");
  await page.getByRole("button", { name: "Blue trousers", exact: true }).click();
  await page.getByRole("button", { name: "Create outfit", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Blue look" })).toBeVisible();
  await page.getByRole("link", { name: "Preview", exact: true }).click();
  await page.getByLabel("Put on a saved outfit").selectOption({ label: "Blue look" });
  await wearing(page).toHaveAttribute("data-wearing", "bottom=wardrope.trousers:#0000ff");
  const front = await blueWidth(page);
  expect(front).toBeGreaterThan(50);
  await page.getByRole("button", { name: "side", exact: true }).click();
  await expect(page.locator("canvas")).toHaveAttribute("data-view", "side");
  expect(await blueWidth(page)).toBeLessThan(front * 0.85);
});

test("preview wears the T-shirt model and credits its author", async ({ page }) => {
  await page.goto("/preview");
  await expect(page.locator("canvas")).toHaveAttribute("data-wearing", /top=wardrope\.tshirt:#ffffff( |$)/);
  await expect(page.getByRole("link", { name: "MadeByYeshe" })).toBeVisible();
});

test("preview falls back to a simple shirt when the model cannot be loaded", async ({ page }) => {
  await page.route("**/models/**", (route) => route.abort());
  await page.goto("/preview");
  await expect(page.locator("canvas")).toHaveAttribute("data-wearing", /top=wardrope\.tshirt:#ffffff:simplified/);
  await expect(page.getByText("The T-shirt model could not be loaded", { exact: false })).toBeVisible();
});

test("every page fits a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page);
  await addItem(page, "Phone shirt");
  for (const path of ["/wardrobe", "/outfits", "/plan", "/setup", "/preview"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(360);
  }
});

test("primary buttons use white text", async ({ page }) => {
  await setup(page);
  await expect(page.getByRole("button", { name: "Add item", exact: true })).toHaveCSS("color", "rgb(255, 255, 255)");
});
test("preview mannequin renders front, side and back with clothes", async ({ page }, testInfo) => {
  await setup(page);
  const before = await savedState(page);
  await page.getByRole("link", { name: "Preview", exact: true }).click();
  const canvas = page.getByRole("img", { name: /^Mannequin w/ });
  await expect(canvas).toHaveAttribute("data-rendered", "true");
  for (const view of ["front", "side", "back"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    await expect(canvas).toHaveAttribute("data-view", view);
    await canvas.screenshot({ path: testInfo.outputPath(`${view}.png`) });
  }
  expect(await savedState(page)).toEqual(before);
});
test("preview camera supports orbit, bounded zoom and reset", async ({ page }) => {
  await page.goto("/preview");
  const canvas = page.getByRole("img", { name: /^Mannequin w/ });
  await expect(canvas).toHaveAttribute("data-rendered", "true");
  await canvas.hover({ position: { x: 300, y: 300 } });
  await page.mouse.down();
  await page.mouse.move(420, 300);
  await page.mouse.up();
  await page.mouse.wheel(0, -500);
  await page.getByRole("button", { name: "Reset camera", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-view", "front");
});
test("preview mannequin records navigation-to-render and view response", async ({ page }) => {
  const start = Date.now();
  await page.goto("/preview");
  const canvas = page.getByRole("img", { name: /^Mannequin w/ });
  await expect(canvas).toHaveAttribute("data-rendered", "true");
  const renderMs = Date.now() - start;
  const interactionStart = Date.now();
  await page.getByRole("button", { name: "side", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-view", "side");
  const interactionMs = Date.now() - interactionStart;
  console.log({ renderMs, interactionMs, note: "Includes browser automation overhead; not FPS." });
  expect(renderMs).toBeLessThan(3000);
  expect(interactionMs).toBeLessThan(1000);
});
test("retired remote APIs return not found", async ({ request }) => {
  expect((await request.get("/api/bootstrap")).status()).toBe(404);
  for (const resource of ["categories", "subcategories", "items", "outfits", "plans"]) {
    expect((await request.post(`/api/${resource}`, { data: {} })).status()).toBe(404);
  }
});
