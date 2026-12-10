import {
  call_rpc,
  type RpcConnection,
} from "@zmkfirmware/zmk-studio-ts-client";

// display-names of ZMK's &kp and zmk-feature-runtime-macro's &rmacro.
export const KEY_PRESS_NAME = "Key Press";
export const RUNTIME_MACRO_NAME = "Runtime Macro";

/**
 * Display names of the firmware's behaviors by local id. Behavior details need
 * ZMK Studio to be unlocked; while locked the map is empty.
 */
export async function listBehaviorNames(
  connection: RpcConnection
): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  try {
    const list = await call_rpc(connection, {
      behaviors: { listAllBehaviors: true },
    });
    for (const id of list.behaviors?.listAllBehaviors?.behaviors ?? []) {
      const details = await call_rpc(connection, {
        behaviors: { getBehaviorDetails: { behaviorId: id } },
      });
      const name = details.behaviors?.getBehaviorDetails?.displayName;
      if (name) names.set(id, name);
    }
  } catch {
    // Locked or unsupported: keep what was read.
  }
  return names;
}

export function behaviorIdByName(
  names: Map<number, string>,
  displayName: string
): number | undefined {
  for (const [id, name] of names) {
    if (name === displayName) return id;
  }
  return undefined;
}
