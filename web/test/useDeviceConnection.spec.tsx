import { act, renderHook, waitFor } from "@testing-library/react";
import { useCallback, useState } from "react";
import {
  connectToPairedSerial,
  useZMKApp,
} from "@cormoran/zmk-studio-react-hook";
import { connectGatt, type BleDevice } from "../src/bleTransport";
import { useDeviceConnection } from "../src/useDeviceConnection";

jest.mock("@cormoran/zmk-studio-react-hook", () => ({
  ...jest.requireActual("@cormoran/zmk-studio-react-hook"),
  useZMKApp: jest.fn(),
  connectToPairedSerial: jest.fn(async () => null),
}));
jest.mock("../src/bleTransport", () => ({
  ...jest.requireActual("../src/bleTransport"),
  connectGatt: jest.fn(),
}));

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  (useZMKApp as jest.Mock).mockImplementation(() => {
    const [isConnected, setConnected] = useState(false);
    const connect = useCallback(async (fn: () => Promise<unknown>) => {
      await fn();
      setConnected(true);
    }, []);
    const disconnect = useCallback(() => setConnected(false), []);
    return {
      isConnected,
      connect,
      disconnect,
      state: { connection: null, deviceInfo: null },
      findSubsystem: () => null,
      onNotification: () => () => {},
    };
  });
});
it("reconnects the exact selected device after a power-loss event without asking again, and manual disconnect stops it", async () => {
  const device = { id: "chosen-id", name: "LisM Pro" } as BleDevice;
  const requestDevice = jest.fn(async () => device);
  Object.defineProperty(navigator, "bluetooth", {
    configurable: true,
    value: { requestDevice },
  });
  const lost: (() => void)[] = [];
  (connectGatt as jest.Mock).mockImplementation(
    async (_device, _signal, callback) => {
      lost.push(callback);
      return { abortController: new AbortController() };
    }
  );
  const { result, unmount } = renderHook(useDeviceConnection);
  await act(async () => {
    await result.current.connectBluetooth();
  });
  await waitFor(() => expect(result.current.app.isConnected).toBe(true));
  await act(async () => {
    lost[0]();
  });
  await waitFor(() => expect(connectGatt).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current.app.isConnected).toBe(true));
  expect(requestDevice).toHaveBeenCalledTimes(1);
  expect(
    (connectGatt as jest.Mock).mock.calls.every((call) => call[0] === device)
  ).toBe(true);
  act(() => result.current.disconnect());
  expect(result.current.phase).toBe("disconnected");
  await act(async () => {
    lost[1]();
  });
  expect(connectGatt).toHaveBeenCalledTimes(2);
  unmount();
});
it("keeps a successful link when React commits the connected state after connect() resolves", async () => {
  (useZMKApp as jest.Mock).mockImplementation(() => {
    const [isConnected, setConnected] = useState(false);
    const connect = useCallback(async (fn: () => Promise<unknown>) => {
      await fn();
      // The handshake succeeded, but the state reaches the effect later.
      setTimeout(() => setConnected(true), 100);
    }, []);
    const disconnect = useCallback(() => setConnected(false), []);
    return {
      isConnected,
      connect,
      disconnect,
      state: { connection: null, deviceInfo: null },
      findSubsystem: () => null,
      onNotification: () => () => {},
    };
  });
  const device = { id: "chosen-id", name: "LisM Pro" } as BleDevice;
  Object.defineProperty(navigator, "bluetooth", {
    configurable: true,
    value: { requestDevice: jest.fn(async () => device) },
  });
  const abortController = new AbortController();
  (connectGatt as jest.Mock).mockImplementation(async () => ({
    abortController,
  }));
  const { result, unmount } = renderHook(useDeviceConnection);
  await act(async () => {
    await result.current.connectBluetooth();
  });
  await waitFor(() => expect(result.current.phase).toBe("connected"));
  expect(abortController.signal.aborted).toBe(false);
  expect(connectGatt).toHaveBeenCalledTimes(1);
  unmount();
});

it("a late permission lookup cannot reconnect after the user enters demo/disconnects", async () => {
  localStorage.setItem("iqs9151.bluetooth", "chosen-id");
  let complete!: (devices: BleDevice[]) => void;
  Object.defineProperty(navigator, "bluetooth", {
    configurable: true,
    value: {
      getDevices: () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    },
  });
  const { result } = renderHook(useDeviceConnection);
  act(() => result.current.disconnect());
  await act(async () => {
    complete([{ id: "chosen-id", name: "LisM Pro" } as BleDevice]);
  });
  expect(connectGatt).not.toHaveBeenCalled();
});

it("closes a late serial auto-restore when demo/manual disconnect already cancelled it", async () => {
  let complete!: (transport: unknown) => void;
  (connectToPairedSerial as jest.Mock).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  );
  const { result } = renderHook(useDeviceConnection);
  act(() => result.current.disconnect());
  const abortController = new AbortController();
  await act(async () => {
    complete({ abortController });
  });
  expect(abortController.signal.aborted).toBe(true);
});
