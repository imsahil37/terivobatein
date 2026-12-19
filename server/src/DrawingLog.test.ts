import { describe, expect, it } from 'vitest';
import { GAME_CONFIG, sanitizeStrokeChunk } from '@terivobatein/shared';
import { DrawingLog } from './DrawingLog.js';

describe('DrawingLog & validation', () => {
  it('clamps coordinates and validates color/size', () => {
    const clean = sanitizeStrokeChunk({
      id: 'stroke-1',
      color: '#ff4d4d',
      size: GAME_CONFIG.BRUSH_SIZES[1],
      isEraser: false,
      points: [
        { x: -20, y: 999 },
        { x: 400.44, y: 300.56 },
      ],
      done: true,
    });
    expect(clean).not.toBeNull();
    expect(clean?.color).toBe('#FF4D4D');
    expect(clean?.points).toEqual([
      { x: 0, y: GAME_CONFIG.CANVAS_HEIGHT },
      { x: 400.4, y: 300.6 },
    ]);

    expect(
      sanitizeStrokeChunk({
        id: 'bad-color',
        color: '#123456',
        size: GAME_CONFIG.BRUSH_SIZES[0],
        isEraser: false,
        points: [{ x: 1, y: 1 }],
      }),
    ).toBeNull();

    expect(
      sanitizeStrokeChunk({
        id: 'bad-size',
        color: '#FF4D4D',
        size: 999,
        isEraser: false,
        points: [{ x: 1, y: 1 }],
      }),
    ).toBeNull();

    const eraser = sanitizeStrokeChunk({
      id: 'eraser-1',
      color: '#123456',
      size: GAME_CONFIG.BRUSH_SIZES[2],
      isEraser: true,
      points: [{ x: 10, y: 20 }],
    });
    expect(eraser?.color).toBe('#FFFFFF');
    expect(eraser?.isEraser).toBe(true);
  });

  it('merges multi-chunk strokes into a single undoable command and blocks late chunks', () => {
    const log = new DrawingLog();
    log.appendStrokeChunk({
      id: 's1',
      color: '#1F2329',
      size: 9,
      isEraser: false,
      points: [
        { x: 10, y: 10 },
        { x: 20, y: 20 },
      ],
      done: false,
    });
    log.appendStrokeChunk({
      id: 's1',
      color: '#1F2329',
      size: 9,
      isEraser: false,
      points: [{ x: 30, y: 30 }],
      done: true,
    });

    expect(log.length).toBe(1);
    const cmds = log.getCommands();
    expect(cmds[0]?.type).toBe('stroke');
    if (cmds[0]?.type === 'stroke') {
      expect(cmds[0].points).toHaveLength(3);
    }

    // Late packet for already-finalized stroke is ignored
    const late = log.appendStrokeChunk({
      id: 's1',
      color: '#1F2329',
      size: 9,
      isEraser: false,
      points: [{ x: 40, y: 40 }],
    });
    expect(late).toBeNull();

    // Clear is undoable and restores the stroke
    const clearCmd = log.clear();
    expect(clearCmd?.type).toBe('clear');
    expect(log.clear()).toBeNull(); // no duplicate consecutive clears
    expect(log.length).toBe(2);

    const undoneClear = log.undo();
    expect(undoneClear?.type).toBe('clear');
    expect(log.length).toBe(1);

    const undoneStroke = log.undo();
    expect(undoneStroke?.type).toBe('stroke');
    expect(log.length).toBe(0);
  });

  it('caps points per stroke', () => {
    const log = new DrawingLog();
    const bigBatch = Array.from({ length: 250 }, (_, i) => ({ x: i, y: i }));
    for (let i = 0; i < 12; i += 1) {
      log.appendStrokeChunk({
        id: 'huge',
        color: '#1F2329',
        size: 4,
        isEraser: false,
        points: bigBatch,
      });
    }
    const cmds = log.getCommands();
    expect(cmds[0]?.type).toBe('stroke');
    if (cmds[0]?.type === 'stroke') {
      expect(cmds[0].points.length).toBe(GAME_CONFIG.MAX_POINTS_PER_STROKE);
    }
  });
});
