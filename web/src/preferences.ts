import { useCallback, useState } from "react";

// Display preferences of this browser. They are never written to the keyboard.
export type Language = "ja" | "en";
export type Theme = "light" | "dark" | "auto";
export type CentralPosition = "left" | "right";
// The host OS for OS-dependent edge presets.
export type HostOs = "mac" | "windows" | "linux";

export interface Preferences {
  language: Language;
  theme: Theme;
  centralPosition: CentralPosition;
  os: HostOs;
}

/** A guess of the OS this browser runs on. */
export function detectOs(userAgent: string): HostOs {
  if (/Mac|iPhone|iPad/.test(userAgent)) return "mac";
  if (/Linux|X11|CrOS/.test(userAgent) && !/Android/.test(userAgent))
    return "linux";
  return "windows";
}

export const DEFAULT_PREFERENCES: Preferences = {
  language: "ja",
  theme: "auto",
  centralPosition: "right",
  os: detectOs(typeof navigator === "undefined" ? "" : navigator.userAgent),
};

const STORAGE_KEY = "iqs9151-settings.preferences";

const ALLOWED: { [K in keyof Preferences]: readonly Preferences[K][] } = {
  language: ["ja", "en"],
  theme: ["light", "dark", "auto"],
  centralPosition: ["left", "right"],
  os: ["mac", "windows", "linux"],
};

// Storage can be missing or throw (private windows, blocked site data), so
// every access falls back to the defaults.
export function loadPreferences(): Preferences {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? "{}"
    ) as Partial<Record<keyof Preferences, unknown>>;
    const result = { ...DEFAULT_PREFERENCES };
    for (const key of Object.keys(ALLOWED) as (keyof Preferences)[]) {
      const value = stored[key];
      if ((ALLOWED[key] as readonly unknown[]).includes(value)) {
        (result as Record<string, unknown>)[key] = value;
      }
    }
    return result;
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(preferences: Preferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // The preference still applies until the page is reloaded.
  }
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(loadPreferences);

  const update = useCallback((change: Partial<Preferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...change };
      savePreferences(next);
      return next;
    });
  }, []);

  return { preferences, update };
}

export const NEXT_THEME: Record<Theme, Theme> = {
  light: "dark",
  dark: "auto",
  auto: "light",
};
