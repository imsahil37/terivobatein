import { GAME_CONFIG } from './config.js';

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseHexColor(hex: string): RgbaColor | null {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return null;
  const raw = match[1]!;
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
    a: 255,
  };
}

function matchesSeed(
  data: Uint8ClampedArray,
  offset: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number,
  tolerance: number,
): boolean {
  return (
    Math.abs((data[offset] ?? 0) - sr) <= tolerance &&
    Math.abs((data[offset + 1] ?? 0) - sg) <= tolerance &&
    Math.abs((data[offset + 2] ?? 0) - sb) <= tolerance &&
    Math.abs((data[offset + 3] ?? 0) - sa) <= tolerance
  );
}

/**
 * Deterministic iterative scanline flood fill operating directly on an RGBA buffer.
 * Uses integer Chebyshev color distance and a visited mask so results are identical
 * across JS engines and never overflow the call stack or loop infinitely.
 *
 * Returns true if at least one pixel was modified.
 */
export function scanlineFloodFill(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fillHex: string,
  tolerance: number = GAME_CONFIG.FILL_COLOR_TOLERANCE,
): boolean {
  if (width <= 0 || height <= 0) return false;
  if (data.length < width * height * 4) return false;

  const fill = parseHexColor(fillHex);
  if (!fill) return false;

  const sx = Math.min(width - 1, Math.max(0, Math.floor(startX)));
  const sy = Math.min(height - 1, Math.max(0, Math.floor(startY)));

  const seedIdx = (sy * width + sx) * 4;
  const sr = data[seedIdx] ?? 0;
  const sg = data[seedIdx + 1] ?? 0;
  const sb = data[seedIdx + 2] ?? 0;
  const sa = data[seedIdx + 3] ?? 0;

  if (sr === fill.r && sg === fill.g && sb === fill.b && sa === fill.a) {
    return false;
  }

  const tol = Math.max(0, Math.floor(tolerance));
  const visited = new Uint8Array(width * height);
  const stackX: number[] = [sx];
  const stackY: number[] = [sy];
  let modified = false;

  while (stackX.length > 0) {
    const x = stackX.pop()!;
    const y = stackY.pop()!;

    const startPixelIndex = y * width + x;
    if (visited[startPixelIndex]) continue;
    if (!matchesSeed(data, startPixelIndex * 4, sr, sg, sb, sa, tol)) continue;

    // Expand left to find the start of this horizontal span
    let left = x;
    while (left > 0) {
      const nextIdx = y * width + (left - 1);
      if (visited[nextIdx]) break;
      if (!matchesSeed(data, nextIdx * 4, sr, sg, sb, sa, tol)) break;
      left -= 1;
    }

    // Expand right to fill the entire span
    let right = x;
    while (right < width - 1) {
      const nextIdx = y * width + (right + 1);
      if (visited[nextIdx]) break;
      if (!matchesSeed(data, nextIdx * 4, sr, sg, sb, sa, tol)) break;
      right += 1;
    }

    // Fill span and push adjacent row span starts
    for (const ny of [y - 1, y + 1]) {
      const validRow = ny >= 0 && ny < height;
      let inSpan = false;
      for (let cx = left; cx <= right; cx += 1) {
        if (validRow) {
          const nIdx = ny * width + cx;
          if (!visited[nIdx] && matchesSeed(data, nIdx * 4, sr, sg, sb, sa, tol)) {
            if (!inSpan) {
              stackX.push(cx);
              stackY.push(ny);
              inSpan = true;
            }
          } else {
            inSpan = false;
          }
        }
      }
    }

    for (let cx = left; cx <= right; cx += 1) {
      const pIdx = y * width + cx;
      visited[pIdx] = 1;
      const offset = pIdx * 4;
      data[offset] = fill.r;
      data[offset + 1] = fill.g;
      data[offset + 2] = fill.b;
      data[offset + 3] = fill.a;
      modified = true;
    }
  }

  return modified;
}
