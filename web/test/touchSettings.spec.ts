import {
  marginOf,
  sliderFromTouch,
  touchFromSlider,
  touchLinePercent,
  weakestPeak,
} from "../src/touchSettings";

describe("touchSettings", () => {
  it("states the touch line as a rise over the reference", () => {
    // reference x (1 + 30 / 128)
    expect(touchLinePercent(30)).toBe(23);
    expect(touchLinePercent(64)).toBe(50);
  });

  it("moves the slider opposite to the threshold", () => {
    expect(touchFromSlider(sliderFromTouch(30))).toBe(30);
    expect(sliderFromTouch(20)).toBeGreaterThan(sliderFromTouch(30));
  });

  it("rates a peak against the line", () => {
    // Line at 30 is 234 per mille.
    expect(marginOf(0, 30)).toBe("unknown");
    expect(marginOf(500, 30)).toBe("ok");
    expect(marginOf(300, 30)).toBe("low");
    expect(marginOf(200, 30)).toBe("short");
  });

  it("judges by the weakest touch seen", () => {
    const signal = {
      peakPermille: 600,
      centerMaxPermille: 500,
      edgeMinPermille: 0,
    };
    expect(weakestPeak(signal)).toBe(500);
    expect(weakestPeak({ ...signal, edgeMinPermille: 300 })).toBe(300);
    expect(
      weakestPeak({ ...signal, centerMaxPermille: 0, edgeMinPermille: 0 })
    ).toBe(600);
  });
});
