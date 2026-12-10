import { createContext, useContext, useEffect, type RefObject } from "react";

export type SaveStatus =
  | { kind: "saved" }
  | { kind: "error"; message: string }
  | null;

// What a page reports to the shared save bar.
export interface SlotState {
  count: number;
  busy: boolean;
  // Saving is not possible: locked, or a value is out of range.
  blocked: boolean;
}

export interface SlotHandlers {
  // Resolves to why the page could not save, or undefined when it saved.
  save: () => Promise<string | undefined>;
  revert: () => void;
}

export interface Registry {
  setState: (id: string, state: SlotState | null) => void;
  handlers: RefObject<Map<string, SlotHandlers>>;
  // Clears a saved or failed notice when a page is edited.
  clearStatus: () => void;
}

export const SaveRegistryContext = createContext<Registry | null>(null);

/**
 * Hands a page's unsaved changes to the shared save bar, when there is one.
 * Returns true then, and the page leaves out its own bar.
 */
export function useSaveSlot(
  id: string,
  state: SlotState,
  handlers: SlotHandlers
): boolean {
  const registry = useContext(SaveRegistryContext);
  const { count, busy, blocked } = state;

  // The handlers change every render; keep the latest without re-rendering.
  useEffect(() => {
    registry?.handlers.current.set(id, handlers);
  });
  useEffect(() => {
    registry?.setState(id, { count, busy, blocked });
  }, [registry, id, count, busy, blocked]);
  useEffect(() => {
    if (count > 0) registry?.clearStatus();
  }, [registry, count]);
  useEffect(
    () => () => {
      registry?.setState(id, null);
      registry?.handlers.current.delete(id);
    },
    [registry, id]
  );
  return registry !== null;
}

// Asks before the browser closes or reloads the page with unsaved changes.
export function useLeaveWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
}
