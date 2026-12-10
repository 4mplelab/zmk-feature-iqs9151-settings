import { useCallback, useContext, useEffect, useRef } from "react";
import {
  ZMKAppContext,
  useCustomSubsystem,
} from "@cormoran/zmk-studio-react-hook";
import {
  Notification,
  Request,
  Response,
  SettingNotificationKind,
  SettingWriteMode,
  type Setting,
  type SettingValue,
} from "./proto/cormoran/zmk/custom_settings/custom_settings";
import {
  CUSTOM_SETTINGS_IDENTIFIER,
  SOURCE_ALL,
  SOURCE_LOCAL,
} from "./gestureSettings";

// Split halves answer a list request with notifications that can arrive after
// the RPC response, so the list is complete once no item arrived for a while.
// Both timers start at the response: over BLE, RPCs queue behind each other
// and the response alone can take several seconds.
const LIST_QUIET_MS = 600;
const LIST_MAX_WAIT_MS = 10000;

/**
 * Reads and writes this module's settings in zmk-feature-custom-settings, on
 * every split half.
 */
export function useCustomSettings(moduleSubsystemIdentifier: string) {
  const zmkApp = useContext(ZMKAppContext);
  const { ready, subsystem, call } = useCustomSubsystem(
    CUSTOM_SETTINGS_IDENTIFIER,
    {
      encode: (r: Request) => Request.encode(Request.create(r)).finish(),
      decode: Response.decode,
    }
  );
  const moduleIndex = zmkApp?.findSubsystem(moduleSubsystemIdentifier)?.index;

  // requireDefault adds each setting's default when it differs from the value.
  const list = useCallback(
    async (requireDefault = false): Promise<Setting[]> => {
      if (!zmkApp || !subsystem || moduleIndex === undefined) {
        console.debug(
          "[iqs9151-settings] list skipped " +
            JSON.stringify({
              app: !!zmkApp,
              settingsSubsystem: subsystem?.index,
              moduleIndex,
            })
        );
        return [];
      }

      const collected: Setting[] = [];
      let notified = 0;
      let finish: () => void = () => {};
      const done = new Promise<void>((resolve) => (finish = resolve));
      let quietTimer: ReturnType<typeof setTimeout> | undefined;
      let responded = false;
      const restartQuietTimer = () => {
        if (!responded) return;
        clearTimeout(quietTimer);
        quietTimer = setTimeout(finish, LIST_QUIET_MS);
      };
      let maxTimer: ReturnType<typeof setTimeout> | undefined;

      const unsubscribe = zmkApp.onNotification({
        type: "custom",
        subsystemIndex: subsystem.index,
        callback: (notification) => {
          notified++;
          const decoded = Notification.decode(notification.payload);
          if (
            decoded.setting?.kind ===
              SettingNotificationKind.SETTING_NOTIFICATION_KIND_LIST_ITEM &&
            decoded.setting.setting
          ) {
            collected.push(decoded.setting.setting);
            restartQuietTimer();
          }
        },
      });

      try {
        const resp = await call({
          listSettings: {
            scope: { customSubsystemIndex: moduleIndex, source: SOURCE_ALL },
            requireMeta: false,
            requireDefault,
          },
        });
        if (resp?.error) throw new Error(resp.error.message || "List failed");
        responded = true;
        maxTimer = setTimeout(finish, LIST_MAX_WAIT_MS);
        restartQuietTimer();
        await done;
      } finally {
        unsubscribe();
        clearTimeout(quietTimer);
        clearTimeout(maxTimer);
      }
      console.debug(
        "[iqs9151-settings] listed " +
          JSON.stringify({
            moduleIndex,
            count: collected.length,
            notified,
            sources: [...new Set(collected.map((x) => x.source))],
            subsystems: [
              ...new Set(collected.map((x) => x.customSubsystemIndex)),
            ],
          })
      );
      return collected;
    },
    [zmkApp, subsystem, moduleIndex, call]
  );

  // PERSIST saves the value; MEMORY only changes it until saved or rebooted.
  const write = useCallback(
    async (
      key: string,
      source: number,
      value: SettingValue,
      mode: SettingWriteMode = SettingWriteMode.SETTING_WRITE_MODE_PERSIST
    ) => {
      if (moduleIndex === undefined) throw new Error("No settings subsystem");
      const resp = await call({
        writeSetting: {
          setting: { customSubsystemIndex: moduleIndex, key, source },
          value,
          mode,
        },
      });
      if (!resp || resp.error) {
        throw new Error(resp?.error?.message || key);
      }
    },
    [call, moduleIndex]
  );

  const reset = useCallback(
    async (source: number) => {
      if (moduleIndex === undefined) throw new Error("No settings subsystem");
      const resp = await call({
        resetSettings: {
          scope: { customSubsystemIndex: moduleIndex, source },
        },
      });
      // The central relays a peripheral's reset without waiting for it, so it
      // reports 0 affected; the caller re-reads the list to confirm instead.
      if (
        !resp?.status ||
        resp.error ||
        (source === SOURCE_LOCAL && resp.status.affectedCount === 0)
      ) {
        throw new Error(
          resp?.error?.message || "Reset failed: no settings acknowledged"
        );
      }
    },
    [call, moduleIndex]
  );

  return {
    available: !!subsystem && moduleIndex !== undefined,
    ready,
    moduleIndex,
    list,
    write,
    reset,
  };
}

// Slider drags change the value many times a second; send the latest once
// the value rests this long.
const PREVIEW_DELAY_MS = 150;
const pendingPreviews = new Set<Promise<unknown>>();

// Reset first unmounts the editors (cancelling their debounce timers), then
// drains outstanding writes so an old edit cannot overwrite restored values.
export async function drainLivePreviews() {
  await Promise.allSettled([...pendingPreviews]);
}

export type SettingEntry = readonly [
  source: number,
  key: string,
  value: SettingValue,
];

const entryId = (source: number, key: string) => `${source}:${key}`;

/**
 * Applies the edited values on the keyboard right away (MEMORY writes), so
 * they can be tried before saving. `entries` are the values the screen shows;
 * whatever differs from what the keyboard has is sent. Reverting the screen to
 * the saved values sends those back the same way. Call `sync` with what the
 * keyboard has after loading or saving.
 */
export function useLivePreview(
  write: (
    key: string,
    source: number,
    value: SettingValue,
    mode: SettingWriteMode
  ) => Promise<void>,
  entries: SettingEntry[],
  enabled: boolean,
  onError: (message: string) => void
) {
  const known = useRef(new Map<string, string>());
  const queue = useRef(Promise.resolve());

  const sync = useCallback((applied: SettingEntry[]) => {
    known.current = new Map(
      applied.map(([source, key, value]) => [
        entryId(source, key),
        JSON.stringify(value),
      ])
    );
  }, []);

  const signature = JSON.stringify(entries);
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => {
      const changed = entries.filter(
        ([source, key, value]) =>
          known.current.get(entryId(source, key)) !== JSON.stringify(value)
      );
      for (const [source, key, value] of changed) {
        known.current.set(entryId(source, key), JSON.stringify(value));
        queue.current = queue.current
          .then(() =>
            write(
              key,
              source,
              value,
              SettingWriteMode.SETTING_WRITE_MODE_MEMORY
            )
          )
          .catch((e) => {
            // Send it again with the next change.
            known.current.delete(entryId(source, key));
            onError(e instanceof Error ? e.message : String(e));
          });
        const pending = queue.current;
        pendingPreviews.add(pending);
        void pending.finally(() => pendingPreviews.delete(pending));
      }
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
    // `signature` stands for `entries`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, enabled]);

  return { sync };
}

/** Values of this module's settings, by split source and key. */
export function valuesBySource(
  settings: Setting[],
  moduleIndex: number
): Map<number, Map<string, SettingValue>> {
  const result = new Map<number, Map<string, SettingValue>>();
  for (const setting of settings) {
    if (setting.customSubsystemIndex !== moduleIndex || !setting.value) {
      continue;
    }
    const values = result.get(setting.source) ?? new Map();
    values.set(setting.key, setting.value);
    result.set(setting.source, values);
  }
  return result;
}
