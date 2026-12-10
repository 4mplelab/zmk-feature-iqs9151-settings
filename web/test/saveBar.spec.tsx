import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { SaveBarProvider } from "../src/saveBar";
import { useSaveSlot } from "../src/saveSlot";

// A page with `initial` unsaved changes, which saving or reverting clears.
function Page({
  id,
  initial,
  onSave,
  ok = true,
}: {
  id: string;
  initial: number;
  onSave: (id: string) => void;
  ok?: boolean;
}) {
  const [count, setCount] = useState(initial);
  useSaveSlot(
    id,
    { count, busy: false, blocked: false },
    {
      save: async () => {
        onSave(id);
        if (ok) setCount(0);
        return ok ? undefined : "write failed";
      },
      revert: () => setCount(0),
    }
  );
  return (
    <button type="button" onClick={() => setCount((n) => n + 1)}>
      {`edit ${id}`}
    </button>
  );
}

function setup(pages: { id: string; initial: number; ok?: boolean }[]) {
  const onSave = jest.fn();
  let counts = new Map<string, number>();
  render(
    <SaveBarProvider>
      {(bar) => {
        counts = bar.counts;
        return (
          <>
            {pages.map((p) => (
              <Page key={p.id} {...p} onSave={onSave} />
            ))}
            {bar.element}
          </>
        );
      }}
    </SaveBarProvider>
  );
  return { onSave, counts: () => counts };
}

describe("shared save bar", () => {
  it("hides the saved notice after a few seconds", async () => {
    jest.useFakeTimers();
    try {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      setup([{ id: "a", initial: 1 }]);
      await user.click(
        await screen.findByRole("button", { name: "キーボードに保存" })
      );
      expect(await screen.findByText("保存しました")).toBeInTheDocument();
      act(() => jest.advanceTimersByTime(3000));
      expect(screen.queryByText("保存しました")).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it("saves the changes of every page at once", async () => {
    const { onSave, counts } = setup([
      { id: "gestures", initial: 2 },
      { id: "edges", initial: 1 },
    ]);
    expect(await screen.findByText(/3件/)).toBeInTheDocument();
    expect(counts().get("gestures")).toBe(2);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    expect(onSave.mock.calls).toEqual([["gestures"], ["edges"]]);

    // Editing again clears the notice.
    await user.click(screen.getByRole("button", { name: "edit edges" }));
    expect(await screen.findByText(/1件/)).toBeInTheDocument();
  });

  it("skips pages without changes and stops at a failure", async () => {
    const { onSave } = setup([
      { id: "gestures", initial: 0 },
      { id: "edges", initial: 1, ok: false },
      { id: "other", initial: 1 },
    ]);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "キーボードに保存" })
    );
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls).toEqual([["edges"]]);
    expect(screen.queryByText("保存しました")).not.toBeInTheDocument();
    expect(await screen.findByText(/write failed/)).toBeInTheDocument();
  });

  it("reverts every page", async () => {
    setup([
      { id: "gestures", initial: 1 },
      { id: "edges", initial: 1 },
    ]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "元に戻す" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("asks before leaving with unsaved changes", async () => {
    setup([{ id: "gestures", initial: 1 }]);
    await screen.findByRole("status");
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("does not ask when everything is saved", async () => {
    setup([{ id: "gestures", initial: 0 }]);
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});
