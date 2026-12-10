import { useCallback, useEffect, useRef, useState } from "react";
import {
  useZMKApp,
  connectSerial,
  connectToPairedSerial,
  isUserCancelledError,
} from "@cormoran/zmk-studio-react-hook";
import {
  bluetoothAccess,
  connectGatt,
  STUDIO_SERVICE,
  type BleDevice,
} from "./bleTransport";
import { Reconnector } from "./reconnect";

export type LinkState =
  | "disconnected"
  | "connecting"
  | "reconnecting"
  | "connected"
  | "locked"
  | "unknown"
  | "demo";
export function useDeviceConnection() {
  const app = useZMKApp({ connectTimeoutMs: 8000 });
  const latest = useRef(app);
  const [phase, setPhase] = useState<LinkState>("disconnected");
  const [target, setTarget] = useState("");
  const [transport, setTransport] = useState<"bluetooth" | "usb" | null>(null);
  const [error, setError] = useState("");
  const selected = useRef<BleDevice | null>(null);
  const reconnect = useRef<Reconnector | null>(null);
  const connected = useRef(false);
  const picker = useRef(false);
  const restoreAllowed = useRef(true);
  useEffect(() => {
    latest.current = app;
    connected.current = app.isConnected;
  });
  const stop = useCallback(() => {
    restoreAllowed.current = false;
    reconnect.current?.stop();
    reconnect.current = null;
    selected.current = null;
    connected.current = false;
    latest.current.disconnect();
    setPhase("disconnected");
    setError("");
  }, []);
  const attach = useCallback((device: BleDevice) => {
    reconnect.current?.stop();
    selected.current = device;
    setTarget(device.name || "Bluetooth keyboard");
    setTransport("bluetooth");
    const controller = new Reconnector(
      async (signal) => {
        setPhase("reconnecting");
        setError("");
        const transport = await connectGatt(device, signal, () => {
          if (selected.current !== device || signal.aborted) return;
          latest.current.disconnect();
          connected.current = false;
          // Current attempt may still be completing; replace it only after this callback returns.
          setTimeout(() => {
            if (selected.current === device) reconnect.current?.start();
          }, 0);
        });
        if (signal.aborted) {
          transport.abortController.abort();
          return false;
        }
        await latest.current.connect(() => Promise.resolve(transport));
        // connect() resolves before React commits the new state, and
        // connected.current is updated in an effect. One macrotask is not
        // always enough, so wait (bounded) instead of dropping a good link.
        const deadline = Date.now() + 2000;
        while (!connected.current && !signal.aborted && Date.now() < deadline)
          await new Promise((resolve) => setTimeout(resolve, 20));
        if (signal.aborted) return false;
        if (!connected.current) {
          transport.abortController.abort();
          return false;
        }
        setPhase("connected");
        return true;
      },
      () => {
        setPhase("reconnecting");
      }
    );
    reconnect.current = controller;
    controller.start();
  }, []);
  const connectBluetooth = useCallback(async () => {
    if (picker.current) return;
    picker.current = true;
    setError("");
    try {
      const access = bluetoothAccess();
      if (!access) throw new Error("Bluetooth API unavailable");
      // Only this explicit click opens a picker. Retries retain the exact BluetoothDevice.
      const device = await access.requestDevice({
        filters: [
          { services: [STUDIO_SERVICE] },
          { services: ["battery_service"] },
        ],
        optionalServices: [STUDIO_SERVICE],
      });
      stop();
      attach(device);
      try {
        localStorage.setItem("iqs9151.bluetooth", device.id);
      } catch {
        /* Optional. */
      }
    } catch (e) {
      if (
        !isUserCancelledError(e) &&
        !(e instanceof DOMException && e.name === "NotFoundError")
      )
        setError(String(e));
    } finally {
      picker.current = false;
    }
  }, [stop, attach]);
  const connectUsb = useCallback(async () => {
    stop();
    setTransport("usb");
    setPhase("connecting");
    await latest.current.connect(connectSerial);
    setPhase("disconnected");
  }, [stop]);
  const disconnect = useCallback(() => {
    stop();
    setTransport(null);
    setTarget("");
    try {
      localStorage.removeItem("iqs9151.bluetooth");
    } catch {
      /* Optional. */
    }
  }, [stop]);
  useEffect(() => {
    let cancelled = false;
    // Restore only an explicitly remembered and still browser-authorized BLE device.
    void (async () => {
      let id: string | null = null;
      try {
        id = localStorage.getItem("iqs9151.bluetooth");
      } catch {
        /* Optional. */
      }
      if (id) {
        try {
          const devices = await bluetoothAccess()?.getDevices?.();
          if (
            !cancelled &&
            restoreAllowed.current &&
            !selected.current &&
            !picker.current
          ) {
            const device = devices?.find((d) => d.id === id);
            if (device) attach(device);
          }
        } catch {
          /* A manual click is required when browser permission has expired. */
        }
        return;
      }
      try {
        const serial = await connectToPairedSerial();
        if (cancelled) {
          serial?.abortController.abort();
          return;
        }
        if (
          serial &&
          restoreAllowed.current &&
          !selected.current &&
          !picker.current
        ) {
          setTransport("usb");
          await latest.current.connect(() => Promise.resolve(serial));
        } else serial?.abortController.abort();
      } catch {
        /* Stay disconnected. */
      }
    })();
    return () => {
      cancelled = true;
      reconnect.current?.stop();
    };
  }, [attach]);
  return {
    app: { ...app, disconnect },
    phase: app.isConnected ? ("connected" as const) : phase,
    target: target || app.state.deviceInfo?.name || "",
    transport,
    error,
    connectBluetooth,
    connectUsb,
    disconnect,
  };
}
