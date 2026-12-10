import { packedKeysText, usageName } from "../src/keyNames";

describe("keyNames", () => {
  it("names keyboard and consumer usages with modifiers", () => {
    expect(usageName(0x070006)).toBe("C");
    expect(usageName(0x01070006)).toBe("Ctrl+C");
    expect(usageName(0x0307004b)).toBe("Ctrl+Shift+Page Up");
    expect(usageName(0x0c00e9)).toBe("Volume Up");
    expect(usageName(0x0c0224)).toBe("Back");
    expect(usageName(0x07003a)).toBe("F1");
    expect(usageName(0x070068)).toBe("F13");
    expect(usageName(0x070073)).toBe("F24");
    expect(usageName(0x070027)).toBe("0");
    expect(usageName(0x0700ff)).toBe("0x700ff");
  });

  it("spells packed macro key taps", () => {
    // h, i, Shift+1 (!), Enter
    expect(packedKeysText(new Uint8Array([0x0b, 0x0c, 0x9e, 0x28]))).toBe(
      "hiShift+1[Enter]"
    );
    expect(packedKeysText(new Uint8Array([0x8b, 0x2c, 0x0c]))).toBe("H i");
  });
});
