import { useCallback, useEffect, useRef, useState } from "react";
import {
  useCustomSubsystem,
  useStudioLockState,
} from "@cormoran/zmk-studio-react-hook";
import {
  Request,
  Response,
} from "./proto/simplelab/iqs9151-settings/iqs9151_settings";
import { drainLivePreviews, useCustomSettings } from "./useCustomSettings";
import { useMessages } from "./i18n";
import { restoreFirmwareDefaults } from "./restoreDefaults";
import { Dialog } from "./ui";

export function ResetDefaults({
  moduleSubsystemIdentifier,
  onBusy,
  onReload,
  externallyBusy = false,
}: {
  moduleSubsystemIdentifier: string;
  onBusy: (busy: boolean) => void;
  onReload: () => void;
  externallyBusy?: boolean;
}) {
  const t = useMessages().resetDefaults;
  const settings = useCustomSettings(moduleSubsystemIdentifier);
  const rpc = useCustomSubsystem(moduleSubsystemIdentifier, {
    encode: (r: Request) => Request.encode(Request.create(r)).finish(),
    decode: Response.decode,
  });
  const { locked } = useStudioLockState();
  const [open, setOpen] = useState(false);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const latest = useRef({ settings, rpc, locked, externallyBusy });
  useEffect(() => {
    latest.current = { settings, rpc, locked, externallyBusy };
  });

  const reset = useCallback(
    async (id: string | null) => {
      if (running.current) return;
      const current = latest.current;
      if (
        current.locked ||
        current.externallyBusy ||
        !current.settings.ready ||
        current.settings.moduleIndex === undefined
      ) {
        setMessage(t.unavailable);
        if (id)
          window.parent.postMessage(
            {
              type: "lism:reset-result",
              requestId: id,
              ok: false,
              error: t.unavailable,
            },
            window.location.origin
          );
        return;
      }
      running.current = true;
      setBusy(true);
      setMessage("");
      onBusy(true);
      let error = "";
      try {
        // Let React unmount the editors and clean up pending preview timers.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await drainLivePreviews();
        await restoreFirmwareDefaults(
          { ...current.settings, moduleIndex: current.settings.moduleIndex },
          current.rpc.call
        );
        setMessage(t.success);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        setMessage(`${t.failed} ${error}`);
      } finally {
        onReload();
        onBusy(false);
        setBusy(false);
        running.current = false;
        if (id)
          window.parent.postMessage(
            { type: "lism:reset-result", requestId: id, ok: !error, error },
            window.location.origin
          );
      }
    },
    [onBusy, onReload, t]
  );

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        window.parent === window ||
        event.source !== window.parent ||
        event.origin !== window.location.origin ||
        event.data?.type !== "lism:reset-defaults" ||
        typeof event.data.requestId !== "string"
      )
        return;
      if (
        latest.current.locked ||
        latest.current.externallyBusy ||
        !latest.current.settings.ready ||
        !latest.current.settings.available ||
        running.current
      ) {
        window.parent.postMessage(
          {
            type: "lism:reset-result",
            requestId: event.data.requestId,
            ok: false,
            error: t.unavailable,
          },
          window.location.origin
        );
        return;
      }
      setRequestId(event.data.requestId);
      setOpen(true);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [t.unavailable]);

  const cancel = () => {
    setOpen(false);
    if (requestId)
      window.parent.postMessage(
        {
          type: "lism:reset-result",
          requestId,
          ok: false,
          error: t.cancel,
        },
        window.location.origin
      );
    setRequestId(null);
  };

  return (
    <section className="defaults-control">
      <button
        type="button"
        className="btn"
        disabled={
          busy ||
          externallyBusy ||
          locked ||
          !settings.ready ||
          !settings.available
        }
        onClick={() => {
          setRequestId(null);
          setOpen(true);
        }}
      >
        {t.button}
      </button>
      {busy && <p role="status">{t.busy}</p>}
      {message && <p role="status">{message}</p>}
      <Dialog open={open} title={t.title} onClose={cancel}>
        <p>{t.description}</p>
        <p>{t.scope}</p>
        <div className="save-actions">
          <button type="button" className="btn" onClick={cancel}>
            {t.cancel}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setOpen(false);
              void reset(requestId);
            }}
          >
            {t.confirm}
          </button>
        </div>
      </Dialog>
    </section>
  );
}

/** Reply immediately when the host requests a reset without a device. */
export function DefaultsUnavailable() {
  const message = useMessages().resetDefaults.unavailable;
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        window.parent !== window &&
        event.source === window.parent &&
        event.origin === window.location.origin &&
        event.data?.type === "lism:reset-defaults" &&
        typeof event.data.requestId === "string"
      ) {
        window.parent.postMessage(
          {
            type: "lism:reset-result",
            requestId: event.data.requestId,
            ok: false,
            error: message,
          },
          window.location.origin
        );
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [message]);
  return null;
}
