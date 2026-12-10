import { act, renderHook } from "@testing-library/react";
import {
  ZMKAppContext,
  useCustomSubsystem,
} from "@cormoran/zmk-studio-react-hook";
import type { ReactNode } from "react";
import {
  Notification,
  SettingNotificationKind,
  Setting,
} from "../src/proto/cormoran/zmk/custom_settings/custom_settings";
import { useCustomSettings } from "../src/useCustomSettings";

jest.mock("@cormoran/zmk-studio-react-hook", () => {
  const { createContext } = jest.requireActual("react");
  return {
    ZMKAppContext: createContext(null),
    useCustomSubsystem: jest.fn(),
  };
});

it("waits for a slow (BLE-queued) list response instead of returning nothing", async () => {
  jest.useFakeTimers();
  let notify!: (n: { payload: Uint8Array }) => void;
  const zmkApp = {
    findSubsystem: () => ({ index: 3 }),
    onNotification: ({ callback }: { callback: typeof notify }) => {
      notify = callback;
      return () => {
        notify = () => {};
      };
    },
  };
  const item = (key: string) => ({
    payload: Notification.encode({
      setting: {
        kind: SettingNotificationKind.SETTING_NOTIFICATION_KIND_LIST_ITEM,
        setting: Setting.fromPartial({ customSubsystemIndex: 3, key }),
      },
    } as Notification).finish(),
  });
  // The response arrives after 5 s; items stream in before and after it.
  const call = jest.fn(
    () =>
      new Promise((resolve) => {
        setTimeout(() => notify(item("a")), 4000);
        setTimeout(() => resolve({ status: {} }), 5000);
        setTimeout(() => notify(item("b")), 5300);
      })
  );
  jest
    .mocked(useCustomSubsystem)
    .mockReturnValue({ ready: true, subsystem: { index: 1 }, call } as never);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ZMKAppContext.Provider value={zmkApp as never}>
      {children}
    </ZMKAppContext.Provider>
  );
  const { result } = renderHook(() => useCustomSettings("module"), {
    wrapper,
  });
  let listed = -1;
  await act(async () => {
    const pending = result.current.list().then((v) => (listed = v.length));
    await jest.advanceTimersByTimeAsync(7000);
    await pending;
  });
  expect(listed).toBe(2);
  jest.useRealTimers();
});

it("accepts a relayed peripheral reset (0 affected) but not an empty local one", async () => {
  const call = jest.fn(async () => ({ status: { affectedCount: 0 } }));
  jest
    .mocked(useCustomSubsystem)
    .mockReturnValue({ ready: true, subsystem: { index: 1 }, call } as never);
  const zmkApp = {
    findSubsystem: () => ({ index: 3 }),
    onNotification: () => () => {},
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ZMKAppContext.Provider value={zmkApp as never}>
      {children}
    </ZMKAppContext.Provider>
  );
  const { result } = renderHook(() => useCustomSettings("module"), {
    wrapper,
  });
  await expect(result.current.reset(1)).resolves.toBeUndefined();
  await expect(result.current.reset(0)).rejects.toThrow(/no settings/);
});
