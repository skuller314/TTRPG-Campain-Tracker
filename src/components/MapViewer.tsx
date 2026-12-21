// Pan-and-zoom map with pins. Drag to pan, wheel or pinch to zoom. Pins keep their size on
// screen at any zoom. In edit mode, clicking empty map reports a spot and pins can be dragged.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { Pin } from '../lib/types';
import { useCampaign } from '../store';

interface View {
  s: number;
  tx: number;
  ty: number;
}

/** A spot on the image, as fractions of its width and height. */
export interface Spot {
  x: number;
  y: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const CLICK_SLOP = 5; // pixels a pointer may move and still count as a click

export function MapViewer({
  url,
  width,
  height,
  pins,
  selectedId,
  pending,
  focus,
  onPinClick,
  onMapClick,
  onPinMove,
}: {
  url: string;
  width: number;
  height: number;
  pins: Pin[];
  selectedId?: string;
  /** a spot being given a new pin (edit mode) */
  pending?: Spot | null;
  /** centre the view on this pin whenever `n` changes */
  focus?: { id: string; n: number };
  onPinClick?: (pin: Pin) => void;
  onMapClick?: (spot: Spot) => void;
  /** given in edit mode: pins can be dragged */
  onPinMove?: (pin: Pin, spot: Spot) => void;
}) {
  const c = useCampaign();
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const fitScale = useRef(1);

  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const s = Math.min(el.clientWidth / width, el.clientHeight / height) || 1;
    fitScale.current = s;
    setView({ s, tx: (el.clientWidth - width * s) / 2, ty: (el.clientHeight - height * s) / 2 });
  }, [width, height]);
  useLayoutEffect(fit, [fit]);

  /** Zoom by `factor` keeping the screen point (px, py) still. */
  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    setView((v) => {
      if (!v) return v;
      const s = Math.min(Math.max(v.s * factor, fitScale.current / 2), Math.max(4, fitScale.current * 8));
      const k = s / v.s;
      return { s, tx: px - (px - v.tx) * k, ty: py - (py - v.ty) * k };
    });
  }, []);

  // Wheel zoom needs a non-passive listener so the page doesn't scroll.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  useEffect(() => {
    const el = box.current;
    const pin = focus && pins.find((p) => p.id === focus.id);
    if (!el || !pin) return;
    setView((v) => v && { ...v, tx: el.clientWidth / 2 - pin.x * width * v.s, ty: el.clientHeight / 2 - pin.y * height * v.s });
  }, [focus?.n]); // only when asked to focus, not whenever pins change

  // ---- pointer handling: pan, pinch, drag a pin, click.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ pinId?: string; moved: number; pinch?: number } | null>(null);

  const local = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toSpot = (p: { x: number; y: number }): Spot => {
    const v = viewRef.current!;
    return { x: clamp01((p.x - v.tx) / v.s / width), y: clamp01((p.y - v.ty) / v.s / height) };
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    box.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    const pinEl = (e.target as HTMLElement).closest<HTMLElement>('[data-pin]');
    gesture.current = pointers.current.size === 1 ? { pinId: pinEl?.dataset.pin, moved: 0 } : { moved: CLICK_SLOP + 1 };
  };

  const onPointerMove = (e: PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    const g = gesture.current;
    if (!prev || !g) return;
    const cur = local(e);
    pointers.current.set(e.pointerId, cur);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.pinch) zoomAt(dist / g.pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      g.pinch = dist;
      return;
    }
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    g.moved += Math.abs(dx) + Math.abs(dy);
    if (g.moved <= CLICK_SLOP) return;
    const pin = g.pinId ? pins.find((p) => p.id === g.pinId) : undefined;
    if (pin && onPinMove) onPinMove(pin, toSpot(cur));
    else setView((v) => v && { ...v, tx: v.tx + dx, ty: v.ty + dy });
  };

  const onPointerUp = (e: PointerEvent) => {
    const g = gesture.current;
    const at = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) return;
    gesture.current = null;
    if (!g || !at || g.moved > CLICK_SLOP) return;
    const pin = g.pinId ? pins.find((p) => p.id === g.pinId) : undefined;
    if (pin) onPinClick?.(pin);
    else onMapClick?.(toSpot(at));
  };

  const zoomCentre = (factor: number) => {
    const el = box.current;
    if (el) zoomAt(factor, el.clientWidth / 2, el.clientHeight / 2);
  };

  return (
    <div className={'map-viewer' + (onMapClick ? ' editing' : '')}>
      <div
        ref={box}
        className="map-box"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {view && (
          <div
            className="map-layer"
            style={{ width, height, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})` }}
          >
            <img src={url} width={width} height={height} alt="" draggable={false} />
            {pins.map((p) => (
              <div
                key={p.id}
                data-pin={p.id}
                className={`map-pin pin-kind-${p.kind}` + (p.id === selectedId ? ' selected' : '')}
                style={{ left: p.x * width, top: p.y * height, transform: `translate(-50%, -50%) scale(${1 / view.s})` }}
                title={p.kind === 'key' ? [p.label, p.title].filter(Boolean).join(' · ') : undefined}
              >
                {p.kind === 'key' ? (
                  <span className="pin-key">{p.label || '?'}</span>
                ) : (
                  <>
                    <span className="pin-dot" />
                    <span className="pin-name">{c.entityById.get(p.entityId)?.name ?? '(deleted place)'}</span>
                  </>
                )}
              </div>
            ))}
            {pending && (
              <div
                className="map-pin pin-pending"
                style={{ left: pending.x * width, top: pending.y * height, transform: `translate(-50%, -50%) scale(${1 / view.s})` }}
              >
                <span className="pin-dot" />
              </div>
            )}
          </div>
        )}
      </div>
      <div className="map-zoom">
        <button type="button" className="btn small" onClick={() => zoomCentre(1.4)} aria-label="Zoom in">
          +
        </button>
        <button type="button" className="btn small" onClick={() => zoomCentre(1 / 1.4)} aria-label="Zoom out">
          −
        </button>
        <button type="button" className="btn small" onClick={fit}>
          Fit
        </button>
      </div>
    </div>
  );
}
