/**
 * End-to-end: this web UI, in a real browser, against this module's real
 * firmware -- with no hardware.
 *
 * The firmware runs in the Renode emulator, booted by zmk-west-commands'
 * `west zmk-web-e2e`, which serves the DUT's ZMK Studio RPC (carried over its
 * emulated USB CDC) to the browser and hands us a `navigator.serial` shim at
 * $ZMK_WEB_E2E_SHIM_URL. Installing that shim is the only thing faked here: the
 * app, its transport, the RPC framing and the firmware are all real.
 *
 *   west zmk-build tests/zmk-config -af web_e2e
 *   west zmk-web-e2e --elf build/web_e2e/zephyr/zmk.elf -- npm --prefix web run e2e
 *
 * The DUT stores the gesture settings with zmk-feature-custom-settings, so this
 * saves a value through the UI and reads it back after a reload.
 */
import { test, expect } from "@playwright/test";

const SHIM_URL = process.env.ZMK_WEB_E2E_SHIM_URL;
// CONFIG_ZMK_KEYBOARD_NAME of the DUT (tests/zmk-config/config/tester_xiao.conf).
const DEVICE_NAME = process.env.ZMK_WEB_E2E_DEVICE_NAME || "Module Test";

test("the web UI saves a gesture setting to real firmware", async ({
  page,
  request,
}) => {
  test.skip(
    !SHIM_URL,
    "no DUT: run this through `west zmk-web-e2e` (see the file header)"
  );

  // Install the navigator.serial shim before the app's own scripts run, so the
  // app sees a serial port -- the DUT's Studio CDC in Renode -- to connect to.
  await page.addInitScript(await (await request.get(SHIM_URL!)).text());
  page.on("console", (m) => {
    if (m.text().startsWith("[iqs9151-settings]")) console.log(m.text());
  });
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto("/");

  // Click the app's real Connect button. Its transport opens the shimmed port,
  // completes the Studio handshake against the firmware, and the app renders
  // the name the firmware reported.
  await page.getByRole("button", { name: "USBで接続" }).click();
  await expect(page.getByText(DEVICE_NAME).first()).toBeVisible();

  // The firmware lists its gesture settings through the custom settings RPC.
  // The emulator is slow: the first listing can time out before every setting
  // arrives. Reload until the central's settings show (and log each try).
  const central = page.getByRole("heading", { name: "セントラル" });
  for (let i = 0; i < 4 && !(await central.isVisible()); i++) {
    const t = Date.now();
    await page.getByRole("button", { name: "再読み込み" }).click();
    await page.waitForTimeout(15_000);
    console.log(
      `reload ${i + 1}: central=${await central.isVisible()} (${Date.now() - t} ms)`
    );
  }
  await expect(central).toBeVisible();
  const tapTime = page.locator("#gesture-0-2f_tap_ms");
  await expect(tapTime).toHaveValue("250");

  await tapTime.fill("300");
  await page.getByRole("button", { name: "キーボードに保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();

  // Read the value back from the firmware.
  await page.getByRole("button", { name: "再読み込み" }).click();
  await expect(tapTime).toHaveValue("300");

  await page.getByRole("button", { name: "FWのデフォルトに戻す" }).click();
  await page.getByRole("button", { name: "初期化する", exact: true }).click();
  await expect(
    page.getByText("FWのデフォルトに戻しました。", { exact: true })
  ).toBeVisible();
  await expect(tapTime).toHaveValue("250");
  await page.reload();
  await expect(tapTime).toHaveValue("250");
});
