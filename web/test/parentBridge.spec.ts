import { renderHook, waitFor, act } from "@testing-library/react";
import { call_rpc } from "@zmkfirmware/zmk-studio-ts-client";
import { useHostSaveBar, useParentApp } from "../src/parentBridge";

// In jsdom the page is its own parent, so the "host" here listens on the same window.
const fromHost = (data: object) =>
  window.dispatchEvent(new MessageEvent("message", { data, source: window }));

it("uses the host's connection: requests go to the host, responses and notifications come back", async () => {
  const requests: { id: number; request: Record<string, unknown> }[] = [];
  const host = (event: MessageEvent) => {
    if (event.data?.kind === "zmk-bridge:request") requests.push(event.data);
  };
  window.addEventListener("message", host);
  const { result } = renderHook(() => useParentApp(true));
  expect(result.current.isConnected).toBe(false);

  act(() =>
    fromHost({
      kind: "zmk-bridge:hello",
      deviceName: "LisM Pro",
      subsystems: [{ index: 3, identifier: "simplelab__iqs9151_settings" }],
    })
  );
  await waitFor(() => expect(result.current.isConnected).toBe(true));
  expect(
    result.current.findSubsystem("simplelab__iqs9151_settings")?.index
  ).toBe(3);

  const notified: number[] = [];
  result.current.onNotification({
    type: "custom",
    subsystemIndex: 3,
    callback: (n) => notified.push(n.payload[0]),
  });

  const pending = call_rpc(result.current.state.connection!, {
    core: { getLockState: true },
  });
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0].request).toEqual({ core: { getLockState: true } }); // no requestId: the host has its own
  fromHost({
    kind: "zmk-bridge:response",
    id: requests[0].id,
    response: { core: { getLockState: 1 } },
  });
  expect((await pending).core?.getLockState).toBe(1);

  fromHost({
    kind: "zmk-bridge:notification",
    subsystemIndex: 3,
    payload: new Uint8Array([7]),
  });
  expect(notified).toEqual([7]);

  act(() => fromHost({ kind: "zmk-bridge:closed" }));
  await waitFor(() => expect(result.current.isConnected).toBe(false));
  window.removeEventListener("message", host);
});

it("hands saving to the host: reports unsaved changes, saves and reverts when asked", async () => {
  const sent: Record<string, unknown>[] = [];
  const host = (event: MessageEvent) => {
    if (["zmk-bridge:changes", "zmk-bridge:saved"].includes(event.data?.kind))
      sent.push(event.data);
  };
  window.addEventListener("message", host);
  const save = jest.fn(async () => "locked" as string | undefined);
  const revert = jest.fn();
  const { rerender } = renderHook(
    ({ count }) =>
      useHostSaveBar(
        true,
        { count, busy: false, blocked: false },
        { save, revert }
      ),
    { initialProps: { count: 0 } }
  );
  rerender({ count: 2 });
  await waitFor(() =>
    expect(sent).toContainEqual({
      kind: "zmk-bridge:changes",
      count: 2,
      busy: false,
      blocked: false,
    })
  );

  fromHost({ kind: "zmk-bridge:save", id: 5 });
  await waitFor(() =>
    expect(sent).toContainEqual({
      kind: "zmk-bridge:saved",
      id: 5,
      error: "locked",
    })
  );
  fromHost({ kind: "zmk-bridge:revert" });
  expect(revert).toHaveBeenCalledTimes(1);
  window.removeEventListener("message", host);
});
