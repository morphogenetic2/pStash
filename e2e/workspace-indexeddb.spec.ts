import { expect, test } from "@playwright/test";

test("migrates a legacy workspace and persists a large document when localStorage is full", async ({ page }) => {
  // Seed the origin before any workbench code runs. Use an isolated Playwright context.
  await page.route("**/workspace-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<main></main>" }),
  );
  await page.goto("/workspace-seed");
  await page.evaluate(() => {
    const doc = {
      id: "large", name: "Large fixture", sequence: "ACGT".repeat(625000),
      topology: "linear", features: [], primers: [], history: [], alignments: [],
      metadata: { tags: [], methylation: {}, createdAt: new Date().toISOString() },
    };
    localStorage.setItem("pstash.workbench.v1", JSON.stringify({
      constructs: [doc], openTabIds: [doc.id], activeConstructId: doc.id,
    }));
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const dismiss = page.getByRole("button", { name: "Dismiss Quick-Start Tour" });
  if (await dismiss.isVisible()) await dismiss.click();
  const tab = page.getByRole("tab", { name: /Large fixture/ });
  await expect(tab).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => localStorage.getItem("pstash.workbench.v1"))).toBeNull();

  await page.evaluate(() => {
    const chunk = "x".repeat(256 * 1024);
    for (let i = 0; i < 32; i++) {
      try {
        localStorage.setItem("padding-" + i, chunk);
      } catch (error) {
        if (error instanceof DOMException && error.name === "QuotaExceededError") return;
        throw error;
      }
    }
    throw new Error("Expected Chromium localStorage quota");
  });
  await tab.dblclick();
  const field = page.getByRole("textbox", { name: "Rename Large fixture", exact: true });
  await field.fill("Persisted fixture");
  await field.press("Enter");
  const read = (key: string) => page.evaluate(async (key) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("pstash.workspace");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const req = db.transaction("snapshots").objectStore("snapshots").get(key);
      return await new Promise((resolve, reject) => {
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const snapshot = typeof req.result === "string" ? JSON.parse(req.result) : req.result;
          const doc = snapshot?.constructs[0];
          resolve([doc?.name, doc?.sequence === "ACGT".repeat(625000)]);
        };
      });
    } finally {
      db.close();
    }
  }, key);
  expect(await read("legacy-backup")).toEqual(["Large fixture", true]);
  await expect.poll(() => read("pstash.workbench.v1")).toEqual(["Persisted fixture", true]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: /Persisted fixture/ })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("2,500,000 bp", { exact: true }).first()).toBeVisible();
});


test("an aborted migration retains the original workspace for the next launch", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("pstash.workbench.v1", JSON.stringify({ constructs: [] }));
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args);
      if (this.name === "snapshots") {
        request.onsuccess = () => this.transaction.abort();
      }
      return request;
    };
  });
  await page.goto("/");
  await expect(page.locator("#root")).toContainText("Could not open your workspace");
  expect(await page.evaluate(() => localStorage.getItem("pstash.workbench.v1")))
    .toBe(JSON.stringify({ constructs: [] }));
});
