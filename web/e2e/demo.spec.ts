import { test, expect } from "@playwright/test";

test("offline demo shows all existing pages without asking for a device", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "serial", {
      configurable: true,
      value: {
        getPorts: async () => [],
        requestPort: async () => {
          throw Error("Demo must not request serial");
        },
      },
    });
    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      value: {
        requestDevice: async () => {
          throw Error("Demo must not request Bluetooth");
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "デモを見る（接続不要）" }).click();
  await expect(page.getByText("デモ（未接続・閲覧のみ）")).toBeVisible();
  await expect(
    page.locator('fieldset.settings-editors input[type="range"]').first()
  ).toBeDisabled();
  for (const name of ["辺の操作", "タッチ感度", "ジェスチャー"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { name, exact: true })
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "切断", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "デモを見る（接続不要）" })
  ).toBeVisible();
});
