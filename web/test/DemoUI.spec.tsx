import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../src/App";

beforeEach(() => window.localStorage.clear());
it("uses the real settings pages offline, lets their values be changed and saved, and exits without hardware", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(
    screen.getByRole("button", { name: "デモを見る（接続不要）" })
  );
  expect(screen.getByText("デモ（未接続）")).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getAllByRole("slider").length).toBeGreaterThan(0)
  );
  const editors = document.querySelector(
    "fieldset.settings-editors"
  ) as HTMLFieldSetElement;
  expect(editors.disabled).toBe(false);
  for (const control of within(editors).queryAllByRole("slider"))
    expect(control).toBeEnabled();
  // Reset to the firmware's defaults needs a keyboard.
  expect(
    screen.queryByRole("button", { name: "FWのデフォルトに戻す" })
  ).not.toBeInTheDocument();

  // A change is saved like on a keyboard (kept only in the demo).
  const field = within(editors).getAllByRole("spinbutton")[0];
  await user.clear(field);
  await user.type(field, "120");
  await user.tab();
  const save = await screen.findByRole("button", { name: "キーボードに保存" });
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  await waitFor(() =>
    expect(screen.getByText("保存しました")).toBeInTheDocument()
  );
  expect(field).toHaveValue(120);

  const tabs = screen
    .getAllByRole("button")
    .filter((button) => /辺の操作|タッチ感度/.test(button.textContent || ""));
  expect(tabs.length).toBeGreaterThanOrEqual(2);
  for (const tab of tabs) {
    await user.click(tab);
    if (/辺の操作/.test(tab.textContent || "")) {
      const edge = await screen.findByRole("button", {
        name: /セントラル 右辺:/,
      });
      await user.click(edge);
      for (const input of within(editors).queryAllByRole("spinbutton"))
        expect(input).toBeEnabled();
    }
    expect(screen.getByText("デモ（未接続）")).toBeInTheDocument();
  }
  await user.click(screen.getByRole("button", { name: "切断" }));
  expect(
    screen.getByRole("button", { name: "デモを見る（接続不要）" })
  ).toBeInTheDocument();
});
