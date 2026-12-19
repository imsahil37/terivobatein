import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  forwardRef,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  GAME_CONFIG,
  type ClearCommand,
  type DrawingCommand,
  type DrawPoint,
  type FillCommand,
  type FillPayload,
  type StrokeChunkPayload,
} from '@terivobatein/shared';
import {
  applyStrokeChunkToLog,
  clearCanvasSurface,
  renderCommand,
  renderStrokePoints,
  replayDrawingCommands,
} from '../drawing/renderer';

export interface DrawingBoardHandle {
  syncCommands: (commands: DrawingCommand[]) => void;
  applyRemoteChunk: (chunk: StrokeChunkPayload) => void;
  applyRemoteFill: (command: FillCommand) => void;
  applyRemoteClear: (command: ClearCommand) => void;
}

interface DrawingBoardProps {
  canDraw: boolean;
  drawerName: string;
  initialCommands: DrawingCommand[];
  onStrokeChunk: (chunk: StrokeChunkPayload) => void;
  onFill: (payload: FillPayload) => void;
  onClear: () => void;
  onUndo: () => void;
}

type Tool = 'brush' | 'eraser' | 'fill';

function ToolIcon({ name }: { name: 'brush' | 'eraser' | 'fill' | 'undo' | 'clear' }) {
  switch (name) {
    case 'brush':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 3a2.8 2.8 0 0 1 4 4L10 19l-5 1 1-5L18 3z" />
          <path d="M14 7l3 3" />
        </svg>
      );
    case 'eraser':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 20H8l-4-4a2.4 2.4 0 0 1 0-3.4l8.6-8.6a2.4 2.4 0 0 1 3.4 0l4.6 4.6a2.4 2.4 0 0 1 0 3.4L13 19.6" />
          <path d="M8.5 8.5l7 7" />
        </svg>
      );
    case 'fill':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 11l-8-8-8.5 8.5a2 2 0 0 0 0 2.8l5.2 5.2a2 2 0 0 0 2.8 0L19 11z" />
          <path d="M5 12h13" />
          <path d="M20 15c1.6 2 2 3.2 2 4a2 2 0 1 1-4 0c0-.8.4-2 2-4z" />
        </svg>
      );
    case 'undo':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 14L4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
        </svg>
      );
    case 'clear':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 6h18" />
          <path d="M8 6V4h8v2" />
          <path d="M19 6l-1 14H6L5 6" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
        </svg>
      );
  }
}

function makeStrokeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function toLogicalPoint(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
): DrawPoint {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? GAME_CONFIG.CANVAS_WIDTH / rect.width : 1;
  const scaleY = rect.height > 0 ? GAME_CONFIG.CANVAS_HEIGHT / rect.height : 1;
  const rawX = (clientX - rect.left) * scaleX;
  const rawY = (clientY - rect.top) * scaleY;
  return {
    x: Math.min(GAME_CONFIG.CANVAS_WIDTH, Math.max(0, Math.round(rawX * 10) / 10)),
    y: Math.min(GAME_CONFIG.CANVAS_HEIGHT, Math.max(0, Math.round(rawY * 10) / 10)),
  };
}

export const DrawingBoard = forwardRef<DrawingBoardHandle, DrawingBoardProps>(
  function DrawingBoard(
    { canDraw, drawerName, initialCommands, onStrokeChunk, onFill, onClear, onUndo },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const commandsRef = useRef<DrawingCommand[]>([]);

    // Active local drag state
    const activePointerIdRef = useRef<number | null>(null);
    const activePointerTypeRef = useRef<string>('mouse');
    const activeStrokeIdRef = useRef<string | null>(null);
    const activeStrokePointsRef = useRef<DrawPoint[]>([]);
    const pendingPointsRef = useRef<DrawPoint[]>([]);
    const activeMetaRef = useRef<{ color: string; size: number; isEraser: boolean }>({
      color: '#1F2329',
      size: GAME_CONFIG.BRUSH_SIZES[1],
      isEraser: false,
    });
    const flushTimerRef = useRef<number | null>(null);

    const [tool, setTool] = useState<Tool>('brush');
    const [color, setColor] = useState<string>('#1F2329');
    const [brushSize, setBrushSize] = useState<number>(GAME_CONFIG.BRUSH_SIZES[1]);
    const [commandCount, setCommandCount] = useState<number>(initialCommands.length);

    const ensureBaseCanvas = useCallback((): CanvasRenderingContext2D | null => {
      if (!baseCanvasRef.current) {
        const off = document.createElement('canvas');
        off.width = GAME_CONFIG.CANVAS_WIDTH;
        off.height = GAME_CONFIG.CANVAS_HEIGHT;
        baseCanvasRef.current = off;
      }
      return baseCanvasRef.current.getContext('2d', { willReadFrequently: true });
    }, []);

    const getDisplayCtx = useCallback((): CanvasRenderingContext2D | null => {
      return canvasRef.current?.getContext('2d', { willReadFrequently: true }) ?? null;
    }, []);

    const blitBaseWithOverlay = useCallback(
      (overlay?: { color: string; size: number; isEraser: boolean; points: readonly DrawPoint[] }) => {
        const displayCtx = getDisplayCtx();
        const baseCanvas = baseCanvasRef.current;
        if (!displayCtx || !baseCanvas) return;
        displayCtx.drawImage(baseCanvas, 0, 0);
        if (overlay && overlay.points.length > 0) {
          renderStrokePoints(
            displayCtx,
            overlay.isEraser ? '#FFFFFF' : overlay.color,
            overlay.size,
            overlay.points,
          );
        }
      },
      [getDisplayCtx],
    );

    const rebuildFromLog = useCallback(
      (commands: DrawingCommand[]) => {
        const baseCtx = ensureBaseCanvas();
        const displayCtx = getDisplayCtx();
        if (!baseCtx || !displayCtx) return;

        commandsRef.current = commands.map((cmd) =>
          cmd.type === 'stroke'
            ? { ...cmd, points: cmd.points.map((p) => ({ x: p.x, y: p.y })) }
            : { ...cmd },
        );
        replayDrawingCommands(baseCtx, commandsRef.current);
        displayCtx.drawImage(baseCanvasRef.current!, 0, 0);
        setCommandCount(commandsRef.current.length);
      },
      [ensureBaseCanvas, getDisplayCtx],
    );

    // Track remote active stroke id so base canvas snapshots stay exact
    const remoteActiveStrokeIdRef = useRef<string | null>(null);

    const commitRemoteStrokeIfDifferent = useCallback(
      (nextStrokeId: string | null) => {
        const prevId = remoteActiveStrokeIdRef.current;
        if (prevId && prevId !== nextStrokeId) {
          const baseCtx = ensureBaseCanvas();
          const last = commandsRef.current[commandsRef.current.length - 1];
          if (baseCtx && last && last.type === 'stroke' && last.id === prevId) {
            renderCommand(baseCtx, last);
          }
          remoteActiveStrokeIdRef.current = null;
        }
      },
      [ensureBaseCanvas],
    );

    const lastSentPointRef = useRef<DrawPoint | null>(null);

    const flushPendingPoints = useCallback(
      (done: boolean) => {
        const strokeId = activeStrokeIdRef.current;
        if (!strokeId) return;

        const batch = pendingPointsRef.current;
        const meta = activeMetaRef.current;

        if (batch.length === 0) {
          if (done && lastSentPointRef.current) {
            onStrokeChunk({
              id: strokeId,
              color: meta.isEraser ? '#FFFFFF' : meta.color,
              size: meta.size,
              isEraser: meta.isEraser,
              points: [lastSentPointRef.current],
              done: true,
            });
          }
          return;
        }

        while (batch.length > 0) {
          const next = batch.splice(0, GAME_CONFIG.MAX_POINTS_PER_STROKE_CHUNK);
          lastSentPointRef.current = next[next.length - 1] ?? lastSentPointRef.current;
          onStrokeChunk({
            id: strokeId,
            color: meta.isEraser ? '#FFFFFF' : meta.color,
            size: meta.size,
            isEraser: meta.isEraser,
            points: next,
            done: done && batch.length === 0,
          });
        }
      },
      [onStrokeChunk],
    );

    const stopFlushTimer = useCallback(() => {
      if (flushTimerRef.current !== null) {
        window.clearInterval(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    }, []);

    const finishActiveStroke = useCallback((finalPoint?: DrawPoint) => {
      if (!activeStrokeIdRef.current) return;
      stopFlushTimer();
      const baseCtx = ensureBaseCanvas();
      const meta = activeMetaRef.current;
      const points = activeStrokePointsRef.current;

      // Let the stabilizer gently catch up to the final pointer position so closed loops close cleanly
      if (finalPoint && points.length > 0) {
        const last = points[points.length - 1]!;
        const dist = Math.hypot(finalPoint.x - last.x, finalPoint.y - last.y);
        if (dist >= 2 && points.length < GAME_CONFIG.MAX_POINTS_PER_STROKE) {
          points.push(finalPoint);
          pendingPointsRef.current.push(finalPoint);
          const currentCmd = commandsRef.current[commandsRef.current.length - 1];
          if (currentCmd && currentCmd.type === 'stroke' && currentCmd.id === activeStrokeIdRef.current) {
            currentCmd.points.push(finalPoint);
          }
        }
      }

      flushPendingPoints(true);

      if (baseCtx && points.length > 0) {
        renderStrokePoints(baseCtx, meta.isEraser ? '#FFFFFF' : meta.color, meta.size, points);
      }
      blitBaseWithOverlay();
      activePointerIdRef.current = null;
      activeStrokeIdRef.current = null;
      activeStrokePointsRef.current = [];
      pendingPointsRef.current = [];
      lastSentPointRef.current = null;
    }, [stopFlushTimer, ensureBaseCanvas, flushPendingPoints, blitBaseWithOverlay]);

    useImperativeHandle(
      ref,
      () => ({
        syncCommands(commands: DrawingCommand[]) {
          remoteActiveStrokeIdRef.current = null;
          rebuildFromLog(commands);
        },
        applyRemoteChunk(chunk: StrokeChunkPayload) {
          commitRemoteStrokeIfDifferent(chunk.id);
          const stroke = applyStrokeChunkToLog(commandsRef.current, chunk);
          if (chunk.done) {
            const baseCtx = ensureBaseCanvas();
            if (baseCtx) {
              renderCommand(baseCtx, stroke);
            }
            remoteActiveStrokeIdRef.current = null;
            blitBaseWithOverlay();
          } else {
            remoteActiveStrokeIdRef.current = stroke.id;
            blitBaseWithOverlay({
              color: stroke.color,
              size: stroke.size,
              isEraser: stroke.isEraser,
              points: stroke.points,
            });
          }
          setCommandCount(commandsRef.current.length);
        },
        applyRemoteFill(command: FillCommand) {
          commitRemoteStrokeIfDifferent(null);
          commandsRef.current.push(command);
          const baseCtx = ensureBaseCanvas();
          if (baseCtx) {
            renderCommand(baseCtx, command);
          }
          blitBaseWithOverlay();
          setCommandCount(commandsRef.current.length);
        },
        applyRemoteClear(command: ClearCommand) {
          remoteActiveStrokeIdRef.current = null;
          commandsRef.current.push(command);
          const baseCtx = ensureBaseCanvas();
          if (baseCtx) {
            clearCanvasSurface(baseCtx);
          }
          blitBaseWithOverlay();
          setCommandCount(commandsRef.current.length);
        },
      }),
      [rebuildFromLog, commitRemoteStrokeIfDifferent, ensureBaseCanvas, blitBaseWithOverlay],
    );

    // Initial render (subsequent authoritative updates arrive via ref.syncCommands)
    const initializedRef = useRef(false);
    useEffect(() => {
      if (!initializedRef.current) {
        initializedRef.current = true;
        rebuildFromLog(initialCommands);
      }
      return () => {
        stopFlushTimer();
      };
    }, [initialCommands, rebuildFromLog, stopFlushTimer]);

    // Cancel drag cleanly if drawer loses permission
    useEffect(() => {
      if (!canDraw && activeStrokeIdRef.current) {
        stopFlushTimer();
        activePointerIdRef.current = null;
        activeStrokeIdRef.current = null;
        activeStrokePointsRef.current = [];
        pendingPointsRef.current = [];
      }
    }, [canDraw, stopFlushTimer]);

    const handleUndo = useCallback(() => {
      if (!canDraw || commandCount === 0) return;
      finishActiveStroke();
      onUndo();
    }, [canDraw, commandCount, finishActiveStroke, onUndo]);

    const handleClear = useCallback(() => {
      if (!canDraw) return;
      finishActiveStroke();
      onClear();
    }, [canDraw, finishActiveStroke, onClear]);

    // Keyboard shortcuts for desktop convenience
    useEffect(() => {
      if (!canDraw) return;
      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          handleUndo();
        } else if (e.key.toLowerCase() === 'b') {
          setTool('brush');
        } else if (e.key.toLowerCase() === 'e') {
          setTool('eraser');
        } else if (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'g') {
          setTool('fill');
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [canDraw, handleUndo]);

    function handlePointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
      if (!canDraw) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (activePointerIdRef.current !== null) return;

      const canvas = canvasRef.current;
      if (!canvas) return;
      e.preventDefault();
      // Snapshot any in-progress remote stroke before starting local action
      commitRemoteStrokeIfDifferent(null);

      const point = toLogicalPoint(canvas, e.clientX, e.clientY);

      if (tool === 'fill') {
        const fillId = makeStrokeId();
        const fx = Math.min(GAME_CONFIG.CANVAS_WIDTH - 1, Math.max(0, Math.floor(point.x)));
        const fy = Math.min(GAME_CONFIG.CANVAS_HEIGHT - 1, Math.max(0, Math.floor(point.y)));
        const cmd: FillCommand = {
          type: 'fill',
          id: fillId,
          x: fx,
          y: fy,
          color: color.toUpperCase(),
        };
        commandsRef.current.push(cmd);
        const baseCtx = ensureBaseCanvas();
        if (baseCtx) {
          renderCommand(baseCtx, cmd);
        }
        blitBaseWithOverlay();
        setCommandCount(commandsRef.current.length);
        onFill({ id: fillId, x: fx, y: fy, color: cmd.color });
        return;
      }

      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic or non-capturable pointers
      }

      const strokeId = makeStrokeId();
      const isEraser = tool === 'eraser';
      const activeColor = isEraser ? '#FFFFFF' : color;

      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType || 'mouse';
      activeStrokeIdRef.current = strokeId;
      activeMetaRef.current = { color: activeColor, size: brushSize, isEraser };
      activeStrokePointsRef.current = [point];
      pendingPointsRef.current = [point];

      commandsRef.current.push({
        type: 'stroke',
        id: strokeId,
        color: activeColor,
        size: brushSize,
        isEraser,
        points: [point],
      });
      setCommandCount(commandsRef.current.length);

      blitBaseWithOverlay({
        color: activeColor,
        size: brushSize,
        isEraser,
        points: activeStrokePointsRef.current,
      });

      stopFlushTimer();
      flushTimerRef.current = window.setInterval(() => {
        flushPendingPoints(false);
      }, GAME_CONFIG.STROKE_BATCH_INTERVAL_MS);
    }

    function handlePointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
      if (!canDraw || activePointerIdRef.current !== e.pointerId) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      e.preventDefault();

      const raw = toLogicalPoint(canvas, e.clientX, e.clientY);
      const pts = activeStrokePointsRef.current;
      const last = pts[pts.length - 1];
      if (!last) return;
      if (pts.length >= GAME_CONFIG.MAX_POINTS_PER_STROKE) return;

      // Apply gentle exponential smoothing (stronger on touch for a Samsung-Notes-like feel)
      const isTouch = activePointerTypeRef.current === 'touch';
      const minDist = isTouch
        ? GAME_CONFIG.TOUCH_MIN_POINT_DIST
        : GAME_CONFIG.MOUSE_MIN_POINT_DIST;
      const alpha = isTouch
        ? GAME_CONFIG.TOUCH_STABILIZER_ALPHA
        : GAME_CONFIG.MOUSE_STABILIZER_ALPHA;

      const dist = Math.hypot(raw.x - last.x, raw.y - last.y);
      if (dist < minDist) return;

      const point: DrawPoint = {
        x: Math.min(
          GAME_CONFIG.CANVAS_WIDTH,
          Math.max(0, Math.round((last.x + (raw.x - last.x) * alpha) * 10) / 10),
        ),
        y: Math.min(
          GAME_CONFIG.CANVAS_HEIGHT,
          Math.max(0, Math.round((last.y + (raw.y - last.y) * alpha) * 10) / 10),
        ),
      };
      if (point.x === last.x && point.y === last.y) return;

      pts.push(point);
      pendingPointsRef.current.push(point);

      const currentCmd = commandsRef.current[commandsRef.current.length - 1];
      if (currentCmd && currentCmd.type === 'stroke' && currentCmd.id === activeStrokeIdRef.current) {
        currentCmd.points.push(point);
      }

      blitBaseWithOverlay({
        color: activeMetaRef.current.color,
        size: activeMetaRef.current.size,
        isEraser: activeMetaRef.current.isEraser,
        points: pts,
      });
    }

    function handlePointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
      if (activePointerIdRef.current !== e.pointerId) return;
      e.preventDefault();
      try {
        if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
          canvasRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      const canvas = canvasRef.current;
      const finalPoint = canvas ? toLogicalPoint(canvas, e.clientX, e.clientY) : undefined;
      finishActiveStroke(finalPoint);
    }

    return (
      <div className="drawing-board">
        <div className={`canvas-frame ${canDraw ? 'is-drawable' : 'is-readonly'} ${canDraw && tool === 'fill' ? 'is-fill-tool' : ''}`}>
          <canvas
            ref={canvasRef}
            width={GAME_CONFIG.CANVAS_WIDTH}
            height={GAME_CONFIG.CANVAS_HEIGHT}
            className="drawing-canvas"
            data-testid="drawing-canvas"
            style={{ touchAction: 'none' }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
        </div>

        {canDraw ? (
          <div className="toolbar" data-testid="drawing-toolbar">
            <div className="palette-grid" role="group" aria-label="Color palette">
              {GAME_CONFIG.COLOR_PALETTE.map((swatchColor) => {
                const isActive = tool !== 'eraser' && color.toUpperCase() === swatchColor.toUpperCase();
                return (
                  <button
                    key={swatchColor}
                    type="button"
                    className={`palette-swatch ${isActive ? 'is-active' : ''}`}
                    style={{ backgroundColor: swatchColor }}
                    title={swatchColor}
                    aria-label={`Color ${swatchColor}`}
                    data-testid={`color-swatch-${swatchColor.replace('#', '')}`}
                    onClick={() => {
                      setColor(swatchColor);
                      if (tool === 'eraser') setTool('brush');
                    }}
                  />
                );
              })}
            </div>

            <div className="tool-controls">
              <div className="brush-sizes" role="group" aria-label="Brush sizes">
                {GAME_CONFIG.BRUSH_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={`size-btn ${brushSize === size ? 'is-active' : ''}`}
                    aria-label={`Brush size ${size}`}
                    data-testid={`brush-size-${size}`}
                    onClick={() => setBrushSize(size)}
                  >
                    <span
                      className="size-dot"
                      style={{
                        width: Math.min(26, Math.max(6, size)),
                        height: Math.min(26, Math.max(6, size)),
                        backgroundColor: tool === 'eraser' ? '#adb5bd' : color,
                      }}
                    />
                  </button>
                ))}
              </div>

              <div className="tool-buttons">
                <button
                  type="button"
                  className={`btn btn-sm tool-btn ${tool === 'brush' ? 'btn-secondary' : 'btn-subtle'}`}
                  data-testid="tool-brush"
                  onClick={() => setTool('brush')}
                >
                  <ToolIcon name="brush" />
                  <span>Brush</span>
                </button>
                <button
                  type="button"
                  className={`btn btn-sm tool-btn ${tool === 'eraser' ? 'btn-secondary' : 'btn-subtle'}`}
                  data-testid="tool-eraser"
                  onClick={() => setTool('eraser')}
                >
                  <ToolIcon name="eraser" />
                  <span>Eraser</span>
                </button>
                <button
                  type="button"
                  className={`btn btn-sm tool-btn ${tool === 'fill' ? 'btn-secondary' : 'btn-subtle'}`}
                  data-testid="tool-fill"
                  onClick={() => setTool('fill')}
                >
                  <ToolIcon name="fill" />
                  <span>Fill</span>
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-sm tool-btn"
                  disabled={commandCount === 0}
                  data-testid="tool-undo"
                  onClick={handleUndo}
                >
                  <ToolIcon name="undo" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-sm tool-btn"
                  disabled={commandCount === 0}
                  data-testid="tool-clear"
                  onClick={handleClear}
                >
                  <ToolIcon name="clear" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="readonly-bar" data-testid="readonly-canvas-bar">
            Read-only canvas — <strong>{drawerName}</strong> holds the brush
          </div>
        )}
      </div>
    );
  },
);
