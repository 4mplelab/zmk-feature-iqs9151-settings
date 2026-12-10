import {
  connectGatt,
  type BleDevice,
  type BleCharacteristic,
} from "../src/bleTransport";

function fixture() {
  const characteristics: BleCharacteristic[] = [];
  const device = Object.assign(new EventTarget(), {
    id: "selected-lism",
    name: "LisM Pro",
    gatt: {
      connected: false,
      connect: jest.fn(async () => {
        device.gatt.connected = true;
      }),
      disconnect: jest.fn(() => {
        device.gatt.connected = false;
      }),
      getPrimaryService: jest.fn(async () => ({
        getCharacteristic: async () => {
          const ch = Object.assign(new EventTarget(), {
            properties: { writeWithoutResponse: false },
            startNotifications: jest.fn(async () => {}),
            stopNotifications: jest.fn(async () => {}),
            writeValue: jest.fn(async () => {}),
            writeValueWithoutResponse: jest.fn(async () => {}),
          });
          characteristics.push(ch);
          return ch;
        },
      })),
    },
  });
  return { device: device as BleDevice, gatt: device.gatt, characteristics };
}
it("reconnects the same device using fresh GATT handles and notification listeners", async () => {
  const { device, gatt, characteristics } = fixture();
  const lost = jest.fn();
  const first = await connectGatt(device, new AbortController().signal, lost);
  const old = characteristics[0];
  const reader = first.readable.getReader();
  const pending = reader.read();
  device.dispatchEvent(new Event("gattserverdisconnected"));
  await expect(pending).rejects.toThrow("disconnected");
  expect(lost).toHaveBeenCalledTimes(1);
  const second = await connectGatt(
    device,
    new AbortController().signal,
    jest.fn()
  );
  expect(gatt.connect).toHaveBeenCalledTimes(2);
  expect(characteristics[1]).not.toBe(old);
  const writer = second.writable.getWriter();
  await writer.write(new Uint8Array(45));
  expect(characteristics[1].writeValue).toHaveBeenCalledTimes(3);
  expect(old.writeValue).not.toHaveBeenCalled();
  second.abortController.abort();
});
it("manual cancellation closes GATT without scheduling a reconnect", async () => {
  const { device, gatt } = fixture();
  const lost = jest.fn();
  const cancel = new AbortController();
  const transport = await connectGatt(device, cancel.signal, lost);
  const reader = transport.readable.getReader();
  const pending = reader.read();
  cancel.abort();
  await expect(pending).rejects.toThrow();
  expect(gatt.disconnect).toHaveBeenCalled();
  expect(lost).not.toHaveBeenCalled();
});
it("times out a stalled GATT connection and disconnects the selected device", async () => {
  jest.useFakeTimers();
  const { device, gatt } = fixture();
  gatt.connect.mockImplementation(() => new Promise(() => {}));
  const connection = connectGatt(
    device,
    new AbortController().signal,
    jest.fn()
  );
  const result = expect(connection).rejects.toThrow("timed out");
  await jest.advanceTimersByTimeAsync(12000);
  await result;
  expect(gatt.disconnect).toHaveBeenCalled();
  jest.useRealTimers();
});
