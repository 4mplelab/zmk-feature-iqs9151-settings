import {
  COMBO_BEHAVIOR_ID,
  bindingLabel,
  comboContents,
  macroContents,
  type DescribeContext,
} from "../src/edgeDescribe";
import { MESSAGES } from "../src/i18n";
import type { Combo } from "../src/proto/cormoran/runtime_combo/runtime_combo";

const combo: Combo = {
  index: 2,
  name: "Copy",
  keyPositions: [12, 13],
  behavior: { behaviorId: 7, param1: 0x01070006, param2: 0 },
  layerMask: 0,
  enabled: true,
  timeoutMs: 0,
  requirePriorIdleMs: 0,
  slowReleaseOverride: 0,
  source: 3,
};

const ctx: DescribeContext = {
  macros: [
    {
      slot: 0,
      name: "Hello",
      steps: [
        { keyTapSequence: { packedKeys: new Uint8Array([0x8b, 0x0c]) } },
        { delay: { delayMs: 30 } },
        { tap: { behaviorId: 7, param1: 0x070028, param2: 0 } },
      ],
    },
    { slot: 1, name: "Locked" },
  ],
  combos: [combo],
  behaviorNames: new Map([[9, "Runtime Macro"]]),
  keyPressId: 7,
  macroBehaviorId: 9,
  t: MESSAGES.ja,
};

describe("edgeDescribe", () => {
  it("labels macros, combos, keys and nothing", () => {
    expect(bindingLabel({ behaviorId: 9, param1: 0, param2: 0 }, ctx)).toBe(
      "マクロ: Hello"
    );
    expect(
      bindingLabel({ behaviorId: COMBO_BEHAVIOR_ID, param1: 2, param2: 0 }, ctx)
    ).toBe("コンボ: Copy");
    expect(
      bindingLabel({ behaviorId: 7, param1: 0x0c00ea, param2: 0 }, ctx)
    ).toBe("Volume Down");
    expect(
      bindingLabel({ behaviorId: 0, param1: 0, param2: 0 }, ctx)
    ).toBeUndefined();
  });

  it("shows what a combo and a macro do", () => {
    expect(comboContents(combo, ctx)).toBe("キー位置 12 + 13 → Ctrl+C");
    expect(comboContents({ ...combo, enabled: false }, ctx)).toBe(
      "キー位置 12 + 13 → Ctrl+C（無効）"
    );
    expect(macroContents(ctx.macros[0], ctx)).toBe("Hi → 30ms待機 → Enter");
    expect(macroContents(ctx.macros[1], ctx)).toBeUndefined();
  });
});
