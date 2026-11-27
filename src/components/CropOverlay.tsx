import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import type { CropRect } from '../types/scanner';

type HandleKind = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface CropOverlayProps {
  imageUrl: string;
  initialCrop?: CropRect;
  onApply: (crop: CropRect) => void;
  onReset: () => void;
  onCancel: () => void;
}

const DEFAULT_CROP: CropRect = { x: 0.08, y: 0.08, width: 0.84, height: 0.84 };
const MIN_SIZE = 0.1;

export function CropOverlay({
  imageUrl,
  initialCrop,
  onApply,
  onReset,
  onCancel,
}: CropOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [crop, setCrop] = useState<CropRect>(initialCrop ?? DEFAULT_CROP);
  const dragStateRef = useRef<{
    kind: HandleKind;
    startX: number;
    startY: number;
    startCrop: CropRect;
  } | null>(null);

  function startDrag(kind: HandleKind, e: ReactPointerEvent<HTMLElement>) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLElement>) {
    const drag = dragStateRef.current;
    const container = containerRef.current;
    if (!drag || !container) return;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    const s = drag.startCrop;

    let nextX = s.x;
    let nextY = s.y;
    let nextW = s.width;
    let nextH = s.height;

    if (drag.kind === 'move') {
      nextX = Math.max(0, Math.min(1 - s.width, s.x + dx));
      nextY = Math.max(0, Math.min(1 - s.height, s.y + dy));
    } else {
      if (drag.kind.includes('w')) {
        const right = s.x + s.width;
        const clampedX = Math.max(0, Math.min(right - MIN_SIZE, s.x + dx));
        nextX = clampedX;
        nextW = right - clampedX;
      }
      if (drag.kind.includes('e')) {
        nextW = Math.max(MIN_SIZE, Math.min(1 - s.x, s.width + dx));
      }
      if (drag.kind.includes('n')) {
        const bottom = s.y + s.height;
        const clampedY = Math.max(0, Math.min(bottom - MIN_SIZE, s.y + dy));
        nextY = clampedY;
        nextH = bottom - clampedY;
      }
      if (drag.kind.includes('s')) {
        nextH = Math.max(MIN_SIZE, Math.min(1 - s.y, s.height + dy));
      }
    }

    setCrop({
      x: nextX,
      y: nextY,
      width: nextW,
      height: nextH,
    });
  }

  function endDrag() {
    dragStateRef.current = null;
  }

  const pctW = Math.round(crop.width * 100);
  const pctH = Math.round(crop.height * 100);

  return (
    <div className="space-y-3">
      <div className="relative bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center min-h-[300px] max-h-[480px] p-3 select-none">
        <div
          ref={containerRef}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative inline-block touch-none"
        >
          <img
            src={imageUrl}
            alt="Crop boundary preview"
            referrerPolicy="no-referrer"
            draggable={false}
            className="max-h-[440px] w-auto block select-none pointer-events-none"
          />

          {/* Darkened outer scrim using 4 border regions */}
          <div
            className="absolute left-0 right-0 top-0 bg-black/60 pointer-events-none"
            style={{ height: `${crop.y * 100}%` }}
          />
          <div
            className="absolute left-0 right-0 bottom-0 bg-black/60 pointer-events-none"
            style={{ height: `${(1 - (crop.y + crop.height)) * 100}%` }}
          />
          <div
            className="absolute left-0 bg-black/60 pointer-events-none"
            style={{
              top: `${crop.y * 100}%`,
              height: `${crop.height * 100}%`,
              width: `${crop.x * 100}%`,
            }}
          />
          <div
            className="absolute right-0 bg-black/60 pointer-events-none"
            style={{
              top: `${crop.y * 100}%`,
              height: `${crop.height * 100}%`,
              width: `${(1 - (crop.x + crop.width)) * 100}%`,
            }}
          />

          {/* Interactive Crop Selection Box */}
          <div
            onPointerDown={(e) => startDrag('move', e)}
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.width * 100}%`,
              height: `${crop.height * 100}%`,
            }}
            className="absolute border-2 border-blue-400 cursor-move touch-none"
          >
            {/* Rule-of-thirds guides */}
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/30" />
              <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/30" />
              <div className="absolute top-1/3 left-0 right-0 h-px bg-white/30" />
              <div className="absolute top-2/3 left-0 right-0 h-px bg-white/30" />
            </div>

            {/* Corner Drag Handles (44x44 touch target with visual corner bracket) */}
            <button
              type="button"
              aria-label="Drag top-left crop corner"
              onPointerDown={(e) => startDrag('nw', e)}
              className="absolute -top-5 -left-5 w-11 h-11 flex items-center justify-center cursor-nwse-resize touch-none"
            >
              <span className="w-4 h-4 border-t-4 border-l-4 border-white rounded-tl-sm block" />
            </button>
            <button
              type="button"
              aria-label="Drag top-right crop corner"
              onPointerDown={(e) => startDrag('ne', e)}
              className="absolute -top-5 -right-5 w-11 h-11 flex items-center justify-center cursor-nesw-resize touch-none"
            >
              <span className="w-4 h-4 border-t-4 border-r-4 border-white rounded-tr-sm block" />
            </button>
            <button
              type="button"
              aria-label="Drag bottom-left crop corner"
              onPointerDown={(e) => startDrag('sw', e)}
              className="absolute -bottom-5 -left-5 w-11 h-11 flex items-center justify-center cursor-nesw-resize touch-none"
            >
              <span className="w-4 h-4 border-b-4 border-l-4 border-white rounded-bl-sm block" />
            </button>
            <button
              type="button"
              aria-label="Drag bottom-right crop corner"
              onPointerDown={(e) => startDrag('se', e)}
              className="absolute -bottom-5 -right-5 w-11 h-11 flex items-center justify-center cursor-nwse-resize touch-none"
            >
              <span className="w-4 h-4 border-b-4 border-r-4 border-white rounded-br-sm block" />
            </button>

            {/* Edge Drag Handles */}
            <button
              type="button"
              aria-label="Drag top crop edge"
              onPointerDown={(e) => startDrag('n', e)}
              className="absolute -top-4 left-1/2 -translate-x-1/2 w-12 h-8 flex items-center justify-center cursor-ns-resize touch-none"
            >
              <span className="w-6 h-1.5 rounded-full bg-white shadow block" />
            </button>
            <button
              type="button"
              aria-label="Drag bottom crop edge"
              onPointerDown={(e) => startDrag('s', e)}
              className="absolute -bottom-4 left-1/2 -translate-x-1/2 w-12 h-8 flex items-center justify-center cursor-ns-resize touch-none"
            >
              <span className="w-6 h-1.5 rounded-full bg-white shadow block" />
            </button>
            <button
              type="button"
              aria-label="Drag left crop edge"
              onPointerDown={(e) => startDrag('w', e)}
              className="absolute -left-4 top-1/2 -translate-y-1/2 w-8 h-12 flex items-center justify-center cursor-ew-resize touch-none"
            >
              <span className="h-6 w-1.5 rounded-full bg-white shadow block" />
            </button>
            <button
              type="button"
              aria-label="Drag right crop edge"
              onPointerDown={(e) => startDrag('e', e)}
              className="absolute -right-4 top-1/2 -translate-y-1/2 w-8 h-12 flex items-center justify-center cursor-ew-resize touch-none"
            >
              <span className="h-6 w-1.5 rounded-full bg-white shadow block" />
            </button>
          </div>
        </div>
      </div>

      {/* Crop Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
        <span className="text-xs font-medium text-slate-600 tabular-nums px-1">
          Crop area: {pctW}% &times; {pctH}%
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCrop({ x: 0, y: 0, width: 1, height: 1 });
              onReset();
            }}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel</span>
          </button>

          <button
            type="button"
            onClick={() => onApply(crop)}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Apply Crop</span>
          </button>
        </div>
      </div>
    </div>
  );
}
