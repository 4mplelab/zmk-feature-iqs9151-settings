import { useEffect, useState } from "react";

type Tip = { text: string; x: number; y: number };

/** The text an element (or a parent a few levels up) cuts short, if it does. */
function cutText(target: Element | null): string {
  for (
    let el = target, i = 0;
    el && i < 4 && el instanceof HTMLElement;
    el = el.parentElement, i++
  ) {
    if (
      el.scrollWidth > el.clientWidth + 1 &&
      getComputedStyle(el).overflowX !== "visible" &&
      el.textContent?.trim()
    ) {
      return el.textContent.trim();
    }
  }
  return "";
}

/** Text cut short shows whole in a tooltip after 0.1 s, as in 4mple Keeb Studio. */
export function OverflowTips() {
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    let timer = 0;
    let shown = "";
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const text = cutText(e.target as Element | null);
      if (text === shown) return;
      shown = text;
      clearTimeout(timer);
      setTip(null);
      if (text)
        timer = window.setTimeout(
          () => setTip({ text, x: e.clientX, y: e.clientY }),
          100
        );
    };
    const hide = () => {
      shown = "";
      clearTimeout(timer);
      setTip(null);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerdown", hide);
    window.addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerdown", hide);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);
  if (!tip) return null;
  const left = Math.max(8, Math.min(tip.x + 12, window.innerWidth - 288));
  return (
    <div
      role="tooltip"
      className="tooltip overflow-tip"
      style={{ left, top: tip.y + 18 }}
    >
      {tip.text}
    </div>
  );
}
