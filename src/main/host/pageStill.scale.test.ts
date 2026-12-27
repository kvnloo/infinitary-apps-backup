import { describe, expect, it } from "vitest";
import { boxesInPoints, pixelsPerPoint } from "./pageStill";

/**
 * How a Chrome page on a screen of more than one pixel to the point reads
 * its layout (INA-3's review of pull request 3101). The readings are those
 * Chrome 159 gave on a screen of 2 pixels to the point
 * (chromeEngine.scale.integration.test.ts).
 */

describe("the pixels the browser draws for a point", () => {
  const screen = {
    layoutViewport: { clientWidth: 2560 },
    cssLayoutViewport: { clientWidth: 1280 },
  };

  it("is the screen's scale for a screenshot's clip", () => {
    expect(pixelsPerPoint(screen, false)).toBe(2);
  });

  it("leaves a page zoom of the browser's window out of a screenshot's scale, but not out of a snapshot's boxes", () => {
    // A page zoomed to 125% on that screen draws 2.5 device pixels to a point.
    const zoomed = {
      layoutViewport: { clientWidth: 3200 },
      cssLayoutViewport: { clientWidth: 1280 },
      cssVisualViewport: { zoom: 1.25 },
    };
    expect(pixelsPerPoint(zoomed, false)).toBe(2);
    expect(pixelsPerPoint(zoomed, true)).toBe(2.5);
  });

  it("is 1 when the browser has told nothing", () => {
    expect(pixelsPerPoint({}, false)).toBe(1);
  });
});

describe("a snapshot's boxes", () => {
  // A 360-point pop-up's frame and its button, as the browser read them at 2 pixels to the point.
  const frame = () => ({
    documents: [
      {
        layout: {
          bounds: [
            [0, 0, 720, 600],
            [229.59375, 44.5, 260.8125, 30],
          ],
        },
      },
    ],
  });

  it("come back in points, so a one-pixel limit means one point", () => {
    expect(boxesInPoints(frame(), 2).documents[0]?.layout.bounds).toEqual([
      [0, 0, 360, 300],
      [114.796875, 22.25, 130.40625, 15],
    ]);
  });

  it("stay as they are at one pixel to the point", () => {
    expect(boxesInPoints(frame(), 1)).toEqual(frame());
  });
});
