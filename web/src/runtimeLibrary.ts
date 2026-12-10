import { useCallback } from "react";
import { useCustomSubsystem } from "@cormoran/zmk-studio-react-hook";
import {
  Request as MacroRequest,
  Response as MacroResponse,
  type MacroStep,
} from "./proto/cormoran/runtime_macro/runtime_macro";
import {
  Request as ComboRequest,
  Response as ComboResponse,
  type Combo,
} from "./proto/cormoran/runtime_combo/runtime_combo";

export const RUNTIME_MACRO_IDENTIFIER = "cormoran__runtime_macro";
export const RUNTIME_COMBO_IDENTIFIER = "cormoran__runtime_combo";

export interface MacroEntry {
  slot: number;
  name: string;
  // Present only while Studio is unlocked.
  steps?: MacroStep[];
}

export interface Library {
  macros: MacroEntry[];
  combos: Combo[];
  // From runtime-macro's global settings, readable without unlocking.
  keyPressId?: number;
}

/**
 * Macros and combos from zmk-feature-runtime-macro / -combo, when the
 * firmware has them. Listing needs no unlock; a macro's steps do.
 */
export function useRuntimeLibrary() {
  const macro = useCustomSubsystem(RUNTIME_MACRO_IDENTIFIER, {
    encode: (r: MacroRequest) =>
      MacroRequest.encode(MacroRequest.create(r)).finish(),
    decode: MacroResponse.decode,
  });
  const combo = useCustomSubsystem(RUNTIME_COMBO_IDENTIFIER, {
    encode: (r: ComboRequest) =>
      ComboRequest.encode(ComboRequest.create(r)).finish(),
    decode: ComboResponse.decode,
  });

  const load = useCallback(async (): Promise<Library> => {
    const library: Library = { macros: [], combos: [] };

    if (macro.ready) {
      try {
        const list = await macro.call({ listMacros: {} });
        library.macros = (list?.listMacros?.macros ?? []).map((m) => ({
          slot: m.slot,
          name: m.name,
        }));
        const global = await macro.call({ getMacroGlobalSettings: {} });
        library.keyPressId =
          global?.getMacroGlobalSettings?.settings?.keyPressBehaviorId;
        for (const entry of library.macros) {
          const detail = await macro
            .call({ getMacro: { slot: entry.slot } })
            .catch(() => null);
          entry.steps = detail?.getMacro?.macro?.steps;
        }
      } catch {
        // Keep what was read so far.
      }
    }

    if (combo.ready) {
      try {
        const list = await combo.call({ listCombos: {} });
        library.combos = list?.listCombos?.combos ?? [];
      } catch {
        // No combos.
      }
    }
    return library;
  }, [macro, combo]);

  return { load, hasMacros: macro.ready, hasCombos: combo.ready };
}
