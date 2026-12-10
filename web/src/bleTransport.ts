import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";

export const STUDIO_SERVICE = "00000000-0196-6107-c967-c5cfb1c2482a";
const RPC_CHARACTERISTIC = "00000001-0196-6107-c967-c5cfb1c2482a";
// The browser types are intentionally structural: Web Bluetooth is not in lib.dom.
export interface BleCharacteristic extends EventTarget {
  value?: DataView;
  properties: { writeWithoutResponse: boolean };
  startNotifications(): Promise<unknown>;
  stopNotifications(): Promise<unknown>;
  writeValue(value: Uint8Array): Promise<unknown>;
  writeValueWithoutResponse(value: Uint8Array): Promise<unknown>;
}
export interface BleDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<unknown>;
    disconnect(): void;
    getPrimaryService(uuid: string): Promise<{
      getCharacteristic(uuid: string): Promise<BleCharacteristic>;
    }>;
  };
}
export interface BluetoothAccess {
  requestDevice(options: object): Promise<BleDevice>;
  getDevices?: () => Promise<BleDevice[]>;
}
export function bluetoothAccess(): BluetoothAccess | undefined {
  return (navigator as Navigator & { bluetooth?: BluetoothAccess }).bluetooth;
}

/** Rebuild services and notifications for every connection. Never cache GATT handles. */
export async function connectGatt(
  device: BleDevice,
  signal: AbortSignal,
  lost: () => void
): Promise<RpcTransport> {
  const gatt = device.gatt;
  if (!gatt) throw new Error("Bluetooth GATT is unavailable");
  const abortController = new AbortController();
  let input: ReadableStreamDefaultController<Uint8Array> | undefined;
  let characteristic: BleCharacteristic | undefined;
  let ended = false;
  const value = () => {
    if (!ended && characteristic?.value) {
      const v = characteristic.value;
      input?.enqueue(
        new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()
      );
    }
  };
  const finish = (notify: boolean) => {
    if (ended) return;
    ended = true;
    characteristic?.removeEventListener("characteristicvaluechanged", value);
    device.removeEventListener("gattserverdisconnected", disconnected);
    signal.removeEventListener("abort", cancelled);
    input?.error(new Error("Bluetooth disconnected"));
    if (notify) lost();
  };
  const disconnected = () => finish(true);
  const cancelled = () => {
    finish(false);
    gatt.disconnect();
  };
  signal.addEventListener("abort", cancelled, { once: true });
  abortController.signal.addEventListener("abort", cancelled, { once: true });
  device.addEventListener("gattserverdisconnected", disconnected);
  const timer = setTimeout(() => abortController.abort(), 12000);
  const check = () => {
    if (ended || signal.aborted || abortController.signal.aborted)
      throw new Error("Bluetooth connection cancelled");
  };
  // Race GATT setup too: the upstream RPC timeout starts only after transport creation.
  const cancelledPromise = new Promise<never>((_, reject) => {
    const rejectAbort = () =>
      reject(new Error("Bluetooth connection timed out or cancelled"));
    abortController.signal.addEventListener("abort", rejectAbort, {
      once: true,
    });
    signal.addEventListener("abort", rejectAbort, { once: true });
  });
  try {
    const setup = async () => {
      check();
      await gatt.connect();
      check();
      const service = await gatt.getPrimaryService(STUDIO_SERVICE);
      check();
      characteristic = await service.getCharacteristic(RPC_CHARACTERISTIC);
      check();
      const readable = new ReadableStream<Uint8Array>({
        start(controller) {
          input = controller;
        },
      });
      characteristic.addEventListener("characteristicvaluechanged", value);
      await characteristic.stopNotifications().catch(() => {});
      check();
      await characteristic.startNotifications();
      check();
      const ch = characteristic;
      const writable = new WritableStream<Uint8Array>({
        async write(chunk) {
          check();
          if (ch.properties.writeWithoutResponse)
            await ch.writeValueWithoutResponse(chunk);
          else
            for (let i = 0; i < chunk.length; i += 20)
              await ch.writeValue(chunk.slice(i, i + 20));
        },
      });
      return {
        label: device.name || "Bluetooth keyboard",
        abortController,
        readable,
        writable,
      };
    };
    return await Promise.race([setup(), cancelledPromise]);
  } catch (error) {
    finish(false);
    gatt.disconnect();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
