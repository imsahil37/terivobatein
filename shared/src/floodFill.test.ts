import { describe, expect, it } from 'vitest';
import {
  GAME_CONFIG,
  parseHexColor,
  sanitizeFillPayload,
  scanlineFloodFill,
} from './index.js';

function createBuffer(width: number, height: number, r = 255, g = 255, b = 255, a = 255) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return data;
}

function setPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  const i = (y * width + x) * 4;
  data[i] = r;
  data[i + 1] = g;
  data[i + 2] = b;
  data[i + 3] = a;
}

function getPixel(data: Uint8ClampedArray, width: number, x: number, y: number) {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}

describe('floodFill & fill validation', () => {
  it('parses hex colors and sanitizes fill payloads', () => {
    expect(parseHexColor('#ff4d4d')).toEqual({ r: 255, g: 77, b: 77, a: 255 });
    expect(parseHexColor('nope')).toBeNull();

    const clean = sanitizeFillPayload({
      id: 'f-1',
      x: 999.9,
      y: -5.4,
      color: '#4dabf7',
    });
    expect(clean).toEqual({
      id: 'f-1',
      x: GAME_CONFIG.CANVAS_WIDTH - 1,
      y: 0,
      color: '#4DABF7',
    });

    expect(
      sanitizeFillPayload({ id: 'bad', x: 10, y: 10, color: '#123456' }),
    ).toBeNull();
    expect(
      sanitizeFillPayload({ id: 'nan', x: Number.NaN, y: 10, color: '#4DABF7' }),
    ).toBeNull();
  });

  it('fills an enclosed region without leaking across its border', () => {
    const w = 10;
    const h = 10;
    const buf = createBuffer(w, h, 255, 255, 255);

    // Draw a black box border from (2,2) to (7,7)
    for (let x = 2; x <= 7; x += 1) {
      setPixel(buf, w, x, 2, 0, 0, 0);
      setPixel(buf, w, x, 7, 0, 0, 0);
    }
    for (let y = 2; y <= 7; y += 1) {
      setPixel(buf, w, 2, y, 0, 0, 0);
      setPixel(buf, w, 7, y, 0, 0, 0);
    }

    const changed = scanlineFloodFill(buf, w, h, 4, 4, '#FF0000', 0);
    expect(changed).toBe(true);
    expect(getPixel(buf, w, 4, 4)).toEqual([255, 0, 0, 255]);
    expect(getPixel(buf, w, 3, 3)).toEqual([255, 0, 0, 255]);
    expect(getPixel(buf, w, 6, 6)).toEqual([255, 0, 0, 255]);
    // Border untouched
    expect(getPixel(buf, w, 2, 2)).toEqual([0, 0, 0, 255]);
    // Outside untouched
    expect(getPixel(buf, w, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(getPixel(buf, w, 9, 9)).toEqual([255, 255, 255, 255]);
  });

  it('respects tolerance and handles U-shaped regions deterministically', () => {
    const w = 12;
    const h = 8;
    const buf1 = createBuffer(w, h, 255, 255, 255);
    // Slightly off-white anti-aliased pixel inside
    setPixel(buf1, w, 3, 3, 240, 242, 245);
    // Divider wall forming a U-shape around bottom
    for (let y = 0; y <= 4; y += 1) {
      setPixel(buf1, w, 5, y, 0, 0, 0);
      setPixel(buf1, w, 6, y, 0, 0, 0);
    }
    const buf2 = new Uint8ClampedArray(buf1);

    const changed1 = scanlineFloodFill(buf1, w, h, 1, 1, '#00FF00', 24);
    const changed2 = scanlineFloodFill(buf2, w, h, 1, 1, '#00FF00', 24);

    expect(changed1).toBe(true);
    expect(changed2).toBe(true);
    expect(Array.from(buf1)).toEqual(Array.from(buf2));
    // Reached across bottom of U to the right arm
    expect(getPixel(buf1, w, 10, 1)).toEqual([0, 255, 0, 255]);
    // Absorbed near-white pixel within tolerance
    expect(getPixel(buf1, w, 3, 3)).toEqual([0, 255, 0, 255]);
    // Wall preserved
    expect(getPixel(buf1, w, 5, 2)).toEqual([0, 0, 0, 255]);
  });

  it('terminates safely when target color is within tolerance of fill color', () => {
    const w = 8;
    const h = 8;
    const buf = createBuffer(w, h, 245, 245, 245);
    const changed = scanlineFloodFill(buf, w, h, 2, 2, '#FFFFFF', 24);
    expect(changed).toBe(true);
    expect(getPixel(buf, w, 0, 0)).toEqual([255, 255, 255, 255]);

    // Exact match is a no-op
    expect(scanlineFloodFill(buf, w, h, 2, 2, '#FFFFFF', 24)).toBe(false);
  });

  it('handles full 800x600 canvas fill without overflowing stack', () => {
    const buf = createBuffer(GAME_CONFIG.CANVAS_WIDTH, GAME_CONFIG.CANVAS_HEIGHT, 255, 255, 255);
    const changed = scanlineFloodFill(
      buf,
      GAME_CONFIG.CANVAS_WIDTH,
      GAME_CONFIG.CANVAS_HEIGHT,
      400,
      300,
      '#4DABF7',
    );
    expect(changed).toBe(true);
    expect(getPixel(buf, GAME_CONFIG.CANVAS_WIDTH, 0, 0)).toEqual([77, 171, 247, 255]);
    expect(getPixel(buf, GAME_CONFIG.CANVAS_WIDTH, 799, 599)).toEqual([77, 171, 247, 255]);
  });

  it('removes anti-aliased white halos along borders without leaking past #1F2329 stroke', () => {
    const w = 10;
    const h = 5;
    const buf = createBuffer(w, h, 255, 255, 255);
    // Vertical wall at x=5 (#1F2329) with AA fringe pixel at x=4 (gray 180)
    for (let y = 0; y < h; y += 1) {
      setPixel(buf, w, 4, y, 180, 180, 180);
      setPixel(buf, w, 5, y, 31, 35, 41);
    }

    const changed = scanlineFloodFill(buf, w, h, 1, 2, '#4DABF7', 32);
    expect(changed).toBe(true);
    // Interior is exact fill blue
    expect(getPixel(buf, w, 1, 2)).toEqual([77, 171, 247, 255]);
    // AA fringe at x=4 is tinted blue (no bright gray/white halo left)
    const fringe = getPixel(buf, w, 4, 2);
    expect(fringe[2]!).toBeGreaterThan(fringe[0]! + 60);
    // Solid #1F2329 border is untouched
    expect(getPixel(buf, w, 5, 2)).toEqual([31, 35, 41, 255]);
    // Outside right of wall is pure white (zero leak)
    expect(getPixel(buf, w, 7, 2)).toEqual([255, 255, 255, 255]);
  });
});
