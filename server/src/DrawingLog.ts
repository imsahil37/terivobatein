import { randomUUID } from 'node:crypto';
import {
  GAME_CONFIG,
  type ClearCommand,
  type DrawingCommand,
  type FillCommand,
  type FillPayload,
  type StrokeChunkPayload,
  type StrokeCommand,
} from '@terivobatein/shared';

/**
 * Ordered command log for the current turn (or lobby preview canvas).
 * Supports incremental stroke streaming while keeping each continuous drag
 * as a single undoable command.
 */
export class DrawingLog {
  private commands: DrawingCommand[] = [];
  private activeStrokeId: string | null = null;
  private readonly finalizedStrokeIds = new Set<string>();

  get length(): number {
    return this.commands.length;
  }

  getCommands(): DrawingCommand[] {
    return this.commands.map((cmd) =>
      cmd.type === 'stroke'
        ? { ...cmd, points: cmd.points.map((p) => ({ x: p.x, y: p.y })) }
        : { ...cmd },
    );
  }

  appendStrokeChunk(chunk: StrokeChunkPayload): StrokeChunkPayload | null {
    // Reject late packets belonging to a stroke that was already finished/undone/cleared
    if (this.finalizedStrokeIds.has(chunk.id)) {
      return null;
    }

    const last = this.commands[this.commands.length - 1];
    if (last && last.type === 'stroke' && last.id === chunk.id) {
      const remaining = GAME_CONFIG.MAX_POINTS_PER_STROKE - last.points.length;
      if (remaining <= 0) {
        if (chunk.done) {
          this.finalizeActiveStroke();
        }
        return null;
      }

      const acceptedPoints = chunk.points.slice(0, remaining);
      last.points.push(...acceptedPoints);

      if (chunk.done) {
        this.finalizeActiveStroke();
      }

      return {
        id: last.id,
        color: last.color,
        size: last.size,
        isEraser: last.isEraser,
        points: acceptedPoints,
        done: chunk.done === true,
      };
    }

    // Starting a new stroke finalizes any previously active stroke
    if (this.activeStrokeId && this.activeStrokeId !== chunk.id) {
      this.finalizeActiveStroke();
    }

    if (this.commands.length >= GAME_CONFIG.MAX_COMMANDS_PER_TURN) {
      return null;
    }

    const acceptedPoints = chunk.points.slice(0, GAME_CONFIG.MAX_POINTS_PER_STROKE);
    const stroke: StrokeCommand = {
      type: 'stroke',
      id: chunk.id,
      color: chunk.color,
      size: chunk.size,
      isEraser: chunk.isEraser,
      points: acceptedPoints.map((p) => ({ x: p.x, y: p.y })),
    };

    this.commands.push(stroke);
    if (chunk.done) {
      this.finalizedStrokeIds.add(chunk.id);
      this.activeStrokeId = null;
    } else {
      this.activeStrokeId = chunk.id;
    }

    return {
      id: stroke.id,
      color: stroke.color,
      size: stroke.size,
      isEraser: stroke.isEraser,
      points: acceptedPoints,
      done: chunk.done === true,
    };
  }

  appendFill(payload: FillPayload): FillCommand | null {
    this.finalizeActiveStroke();
    if (this.commands.length >= GAME_CONFIG.MAX_COMMANDS_PER_TURN) {
      return null;
    }

    const cmd: FillCommand = {
      type: 'fill',
      id: payload.id,
      x: payload.x,
      y: payload.y,
      color: payload.color,
    };
    this.commands.push(cmd);
    return cmd;
  }

  clear(): ClearCommand | null {
    // Avoid stacking redundant consecutive clear commands
    const last = this.commands[this.commands.length - 1];
    if (!last || last.type === 'clear') {
      return null;
    }

    this.finalizeActiveStroke();
    if (this.commands.length >= GAME_CONFIG.MAX_COMMANDS_PER_TURN) {
      // Allow clear even at command limit so the drawer is never stuck
      this.commands = [];
      this.finalizedStrokeIds.clear();
      return { type: 'clear', id: randomUUID() };
    }

    const cmd: ClearCommand = { type: 'clear', id: randomUUID() };
    this.commands.push(cmd);
    return cmd;
  }

  undo(): DrawingCommand | null {
    if (this.commands.length === 0) return null;
    const removed = this.commands.pop()!;
    if (removed.type === 'stroke') {
      this.finalizedStrokeIds.add(removed.id);
      if (this.activeStrokeId === removed.id) {
        this.activeStrokeId = null;
      }
    }
    return removed;
  }

  reset(): void {
    this.commands = [];
    this.activeStrokeId = null;
    this.finalizedStrokeIds.clear();
  }

  private finalizeActiveStroke(): void {
    if (this.activeStrokeId) {
      this.finalizedStrokeIds.add(this.activeStrokeId);
      this.activeStrokeId = null;
    }
  }
}
