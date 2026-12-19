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

  // When tolerance > 0, eliminate anti-aliased white/seed halos right along stroke borders
  // without ever propagating past the stroke (1-2px non-recursive edge decontamination pass).
  if (modified && tol > 0) {
    const isNearWhiteSeed = sr >= 240 && sg >= 240 && sb >= 240 && sa === 255;

    // Collect pixels directly touching the filled region (1st ring + 2nd ring for AA strokes)
    const fringe = new Uint8Array(width * height);
    let currentLayer = visited;

    for (let ring = 0; ring < 2; ring += 1) {
      const nextLayer = new Uint8Array(width * height);
      let anyInRing = false;

      for (let y = 0; y < height; y += 1) {
        const row = y * width;
        for (let x = 0; x < width; x += 1) {
          const pIdx = row + x;
          if (visited[pIdx] || fringe[pIdx]) continue;

          const touches =
            (x > 0 && currentLayer[pIdx - 1] === 1) ||
            (x < width - 1 && currentLayer[pIdx + 1] === 1) ||
            (y > 0 && currentLayer[pIdx - width] === 1) ||
            (y < height - 1 && currentLayer[pIdx + width] === 1);
          if (!touches) continue;

          const offset = pIdx * 4;
          const pr = data[offset] ?? 0;
          const pg = data[offset + 1] ?? 0;
          const pb = data[offset + 2] ?? 0;
          const pa = data[offset + 3] ?? 0;
          if (pa === 0) continue;

          if (isNearWhiteSeed) {
            // Exact linear white un-blending: preserves pure dark strokes (including default #1F2329)
            // while cleanly replacing the white component of anti-aliased fringe pixels with fill.
            const minCh = Math.min(pr, pg, pb);
            const maxCh = Math.max(pr, pg, pb);
            if (minCh <= 8 || (minCh <= 44 && maxCh <= 52)) continue;

            // Only expand to a 2nd ring when the pixel is strongly white-blended (AA fade)
            const weight = minCh / 255;
            const nr = Math.min(255, Math.max(0, Math.round(pr - weight * sr + weight * fill.r)));
            const ng = Math.min(255, Math.max(0, Math.round(pg - weight * sg + weight * fill.g)));
            const nb = Math.min(255, Math.max(0, Math.round(pb - weight * sb + weight * fill.b)));
            data[offset] = nr;
            data[offset + 1] = ng;
            data[offset + 2] = nb;
            fringe[pIdx] = 1;
            if (ring === 0 && minCh >= 120) {
              nextLayer[pIdx] = 1;
              anyInRing = true;
            }
          } else {
            // For non-white seeds, softly blend immediate border pixels within 2.5x tolerance
            const maxDist = Math.max(
              Math.abs(pr - sr),
              Math.abs(pg - sg),
              Math.abs(pb - sb),
            );
            const edgeTol = tol * 2.5;
            if (maxDist <= edgeTol) {
              const weight = 1 - maxDist / (edgeTol + 1);
              data[offset] = Math.round(pr + (fill.r - pr) * weight);
              data[offset + 1] = Math.round(pg + (fill.g - pg) * weight);
              data[offset + 2] = Math.round(pb + (fill.b - pb) * weight);
              fringe[pIdx] = 1;
              if (ring === 0 && maxDist <= tol * 1.5) {
                nextLayer[pIdx] = 1;
                anyInRing = true;
              }
            }
          }
        }
      }

      if (!anyInRing) break;
      currentLayer = nextLayer;
    }
  }

  return modified;
}
