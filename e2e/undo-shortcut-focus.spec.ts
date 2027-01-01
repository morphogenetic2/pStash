import { expect, test, type Page } from "@playwright/test";

async function waitForCanvasReady(page: Page) {
  await page.waitForTimeout(250);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

async function dismissQuickStartIfOpen(page: Page) {
  const dismissBtn = page.getByRole("button", { name: "Dismiss Quick-Start Tour" });
  if (await dismissBtn.isVisible().catch(() => false)) {
    await dismissBtn.click();
    await expect(dismissBtn).toBeHidden();
    await waitForCanvasReady(page);
  }
}

test.describe("Cmd/Ctrl+Z from search and filter boxes", () => {
  const pageErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    pageErrors.length = 0;
    page.on("pageerror", (err) => pageErrors.push(err.message));
    await page.addInitScript(() => {
      window.localStorage.removeItem("pstash.workbench.v1");
      window.localStorage.removeItem("pstash.prefs.v1");
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await waitForCanvasReady(page);
    await dismissQuickStartIfOpen(page);
  });

  test.afterEach(() => {
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join("\n")}`).toEqual([]);
  });

  test("undoes and redoes the last workbench edit while the features filter has focus", async ({
    page,
  }) => {
    const filter = page.getByRole("textbox", { name: "Filter features" });
    if (!(await filter.isVisible().catch(() => false))) {
      await page.getByRole("button", { name: "Toggle Right Inspector Panel" }).click();
    }
    await expect(filter).toBeVisible();

    await filter.fill("ori");
    const deleteF1 = page.getByRole("button", { name: "Delete f1 ori", exact: true });
    await deleteF1.click();
    await expect(deleteF1).toBeHidden();

    // Focus back in the filter box: Ctrl+Z must undo the delete, not the typed "ori"
    await filter.click();
    await expect(filter).toBeFocused();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(deleteF1).toBeVisible();
    await expect(filter).toHaveValue("ori");

    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(deleteF1).toBeHidden();
    await expect(filter).toHaveValue("ori");
  });

  test("undoes the last workbench edit from the Find bar", async ({ page }) => {
    const filter = page.getByRole("textbox", { name: "Filter features" });
    if (!(await filter.isVisible().catch(() => false))) {
      await page.getByRole("button", { name: "Toggle Right Inspector Panel" }).click();
    }
    const deleteF1 = page.getByRole("button", { name: "Delete f1 ori", exact: true });
    await deleteF1.click();
    await expect(deleteF1).toBeHidden();

    await page.keyboard.press("ControlOrMeta+f");
    const findInput = page.getByRole("textbox", {
      name: "Search sequence, peptide, feature, or enzyme",
    });
    await expect(findInput).toBeFocused();
    await findInput.fill("GAATTC");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(deleteF1).toBeVisible();
    await expect(findInput).toHaveValue("GAATTC");
  });
});
