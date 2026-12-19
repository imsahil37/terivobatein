import {
  GAME_CONFIG,
  scanlineFloodFill,
  type DrawingCommand,
  type DrawPoint,
  type StrokeChunkPayload,
  type StrokeCommand,
} from '@terivobatein/shared';

export function clearCanvasSurface(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, GAME_CONFIG.CANVAS_WIDTH, GAME_CONFIG.CANVAS_HEIGHT);
  ctx.restore();
}

export function renderStrokePoints(
  ctx: CanvasRenderingContext2D,
  color: string,
  size: number,
  points: readonly DrawPoint[],
): void {
  if (points.length === 0) return;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const first = points[0]!;
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(first.x, first.y, size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(first.x, first.y);

  if (points.length === 2) {
    const second = points[1]!;
    ctx.lineTo(second.x, second.y);
  } else {
    for (let i = 1; i < points.length - 1; i += 1) {
      const curr = points[i]!;
      const next = points[i + 1]!;
      const midX = (curr.x + next.x) / 2;
      const midY = (curr.y + next.y) / 2;
      ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
    }
    const last = points[points.length - 1]!;
    ctx.lineTo(last.x, last.y);
  }

  ctx.stroke();
  ctx.restore();
}

export function renderCommand(
  ctx: CanvasRenderingContext2D,
  command: DrawingCommand,
): void {
  if (command.type === 'clear') {
    clearCanvasSurface(ctx);
    return;
  }
  if (command.type === 'fill') {
    const img = ctx.getImageData(0, 0, GAME_CONFIG.CANVAS_WIDTH, GAME_CONFIG.CANVAS_HEIGHT);
    const changed = scanlineFloodFill(
      img.data,
      GAME_CONFIG.CANVAS_WIDTH,
      GAME_CONFIG.CANVAS_HEIGHT,
      command.x,
      command.y,
      command.color,
      GAME_CONFIG.FILL_COLOR_TOLERANCE,
    );
    if (changed) {
      ctx.putImageData(img, 0, 0);
    }
    return;
  }
  renderStrokePoints(
    ctx,
    command.isEraser ? '#FFFFFF' : command.color,
    command.size,
    command.points,
  );
}

export function replayDrawingCommands(
  ctx: CanvasRenderingContext2D,
  commands: readonly DrawingCommand[],
): void {
  clearCanvasSurface(ctx);
  for (const command of commands) {
    renderCommand(ctx, command);
  }
}

export function applyStrokeChunkToLog(
  commands: DrawingCommand[],
  chunk: StrokeChunkPayload,
): StrokeCommand {
  const existing = commands[commands.length - 1];
  if (existing && existing.type === 'stroke' && existing.id === chunk.id) {
    existing.points.push(...chunk.points);
    return existing;
  }
  const stroke: StrokeCommand = {
    type: 'stroke',
    id: chunk.id,
    color: chunk.isEraser ? '#FFFFFF' : chunk.color,
    size: chunk.size,
    isEraser: chunk.isEraser,
    points: chunk.points.map((p) => ({ x: p.x, y: p.y })),
  };
  commands.push(stroke);
  return stroke;
}
