import {
  DEFAULT_PREFERENCES,
  NEXT_THEME,
  detectOs,
  loadPreferences,
  savePreferences,
} from "../src/preferences";

const KEY = "iqs9151-settings.preferences";

describe("preferences", () => {
  beforeEach(() => window.localStorage.clear());

  it("defaults to Japanese, the OS theme, and the central on the right", () => {
    expect(loadPreferences()).toEqual({
      language: "ja",
      theme: "auto",
      centralPosition: "right",
      os: detectOs(navigator.userAgent),
    });
  });

  it("guesses the OS from the user agent", () => {
    expect(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe(
      "mac"
    );
    expect(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(
      "windows"
    );
    expect(detectOs("Mozilla/5.0 (X11; Linux x86_64)")).toBe("linux");
    expect(detectOs("Mozilla/5.0 (Linux; Android 14)")).toBe("windows");
  });

  it("round-trips saved values", () => {
    savePreferences({
      language: "en",
      theme: "dark",
      centralPosition: "left",
      os: "windows",
    });
    expect(loadPreferences()).toEqual({
      language: "en",
      theme: "dark",
      centralPosition: "left",
      os: "windows",
    });
  });

  it("ignores unknown or broken stored values", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ language: "fr" }));
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);

    window.localStorage.setItem(KEY, "{not json");
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it("falls back to the defaults when storage throws", () => {
    const getItem = jest
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
    getItem.mockRestore();
  });

  it("cycles light, dark, then the OS theme", () => {
    expect(NEXT_THEME.light).toBe("dark");
    expect(NEXT_THEME.dark).toBe("auto");
    expect(NEXT_THEME.auto).toBe("light");
  });
});
