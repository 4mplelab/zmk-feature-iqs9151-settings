import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMessages } from "./i18n";
import { EMBEDDED, useHostSaveBar } from "./parentBridge";
import {
  SaveRegistryContext,
  useLeaveWarning,
  type SaveStatus,
  type SlotHandlers,
  type SlotState,
} from "./saveSlot";

const SAVED_NOTICE_MS = 3000;

/**
 * One save bar for every page: saving or reverting covers the changes of all
 * of them, so switching pages does not leave changes behind.
 */
export function SaveBarProvider({
  children,
}: {
  children: (bar: {
    counts: Map<string, number>;
    busy: boolean;
    element: React.ReactNode;
  }) => React.ReactNode;
}) {
  const [slots, setSlots] = useState<Map<string, SlotState>>(new Map());
  const [status, setStatus] = useState<SaveStatus>(null);
  const [saving, setSaving] = useState(false);
  const handlers = useRef(new Map<string, SlotHandlers>());

  const setState = useCallback((id: string, state: SlotState | null) => {
    setSlots((prev) => {
      const old = prev.get(id);
      if (
        state &&
        old &&
        old.count === state.count &&
        old.busy === state.busy &&
        old.blocked === state.blocked
      ) {
        return prev;
      }
      const next = new Map(prev);
      if (state) next.set(id, state);
      else next.delete(id);
      return next;
    });
  }, []);
  const clearStatus = useCallback(() => setStatus(null), []);
  // The saved notice is a confirmation, not a state: let it go after a moment.
  useEffect(() => {
    if (status?.kind !== "saved") return;
    const timer = setTimeout(clearStatus, SAVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [status, clearStatus]);
  const registry = useMemo(
    () => ({ setState, handlers, clearStatus }),
    [setState, clearStatus]
  );

  const total = [...slots.values()].reduce((sum, s) => sum + s.count, 0);
  // Embedded, the host warns before leaving (its save bar includes these changes).
  useLeaveWarning(total > 0 && !EMBEDDED);

  // Resolves to why it could not save, or undefined when it saved.
  const save = async (): Promise<string | undefined> => {
    setSaving(true);
    try {
      for (const [id, slot] of slots) {
        if (slot.count === 0) continue;
        const error = await handlers.current.get(id)?.save();
        if (error !== undefined) {
          setStatus({ kind: "error", message: error });
          return error;
        }
      }
      setStatus({ kind: "saved" });
      return undefined;
    } finally {
      setSaving(false);
    }
  };

  const revert = () => {
    setStatus(null);
    for (const [id, slot] of slots) {
      if (slot.count > 0) handlers.current.get(id)?.revert();
    }
  };

  const busy = saving || [...slots.values()].some((s) => s.busy);
  const blocked = [...slots.values()].some((s) => s.count > 0 && s.blocked);
  useHostSaveBar(EMBEDDED, { count: total, busy, blocked }, { save, revert });

  return (
    <SaveRegistryContext.Provider value={registry}>
      {children({
        busy,
        counts: new Map([...slots].map(([id, s]) => [id, s.count])),
        // Embedded, the host's save bar is used instead.
        element: EMBEDDED ? null : (
          <SaveBar
            count={total}
            status={status}
            busy={busy}
            blocked={blocked}
            onSave={() => void save()}
            onRevert={revert}
          />
        ),
      })}
    </SaveRegistryContext.Provider>
  );
}

export function SaveBar({
  count,
  status,
  busy,
  blocked,
  onSave,
  onRevert,
}: {
  count: number;
  status: SaveStatus;
  busy: boolean;
  blocked: boolean;
  onSave: () => void;
  onRevert: () => void;
}) {
  const t = useMessages();
  if (count === 0 && !status) return null;
  return (
    <div className="save-bar" role="status">
      <span>
        {status?.kind === "saved"
          ? t.savedNotice
          : status?.kind === "error"
            ? t.failed(status.message)
            : t.unsavedBar(count)}
      </span>
      {count > 0 && (
        <div className="save-actions">
          <button
            type="button"
            className="btn btn-on-dark"
            disabled={busy}
            onClick={onRevert}
          >
            {t.revert}
          </button>
          <button
            type="button"
            className="btn btn-accent"
            disabled={busy || blocked}
            onClick={onSave}
          >
            {busy ? t.saving : t.save}
          </button>
        </div>
      )}
    </div>
  );
}
