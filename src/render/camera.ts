// Follow camera (overhaul O1). Pure maths, no Pixi: where the world is drawn
// for a given zoom and centre, and how the camera eases toward its target.
// Rendering only — nothing here touches the simulation.

import type { WorldFit } from './layout.ts'

export interface Camera {
  /** 1 = the whole island fits the view; >1 zooms in. */
  zoom: number
  /** Centre of the view, in world pixels. */
  cx: number
  cy: number
}

/** How far the camera zooms in on a followed person. */
export const FOLLOW_ZOOM = 2.6

/**
 * The world transform for a camera: scaled from the fit-to-view scale and
 * centred on (cx, cy), but never showing past the island's edges — a
 * dimension smaller than the view stays centred.
 */
export function viewFor(viewW: number, viewH: number, worldW: number, worldH: number, cam: Camera): WorldFit {
  if (viewW <= 0 || viewH <= 0 || worldW <= 0 || worldH <= 0) return { scale: 1, x: 0, y: 0 }
  const scale = Math.min(viewW / worldW, viewH / worldH) * cam.zoom
  const clamp = (view: number, size: number, centre: number) => {
    const span = size * scale
    if (span <= view) return (view - span) / 2
    return Math.min(0, Math.max(view - span, view / 2 - centre * scale))
  }
  return { scale, x: clamp(viewW, worldW, cam.cx), y: clamp(viewH, worldH, cam.cy) }
}

/** Ease `cur` toward `target` over `dtMs` of real time (exponential smoothing); snaps when close. */
export function approach(cur: Camera, target: Camera, dtMs: number, ratePerSecond = 6): Camera {
  const t = 1 - Math.exp((-ratePerSecond * Math.max(0, Math.min(dtMs, 250))) / 1000)
  const next = {
    zoom: cur.zoom + (target.zoom - cur.zoom) * t,
    cx: cur.cx + (target.cx - cur.cx) * t,
    cy: cur.cy + (target.cy - cur.cy) * t,
  }
  const close = Math.abs(next.zoom - target.zoom) < 0.002 && Math.abs(next.cx - target.cx) < 0.25 && Math.abs(next.cy - target.cy) < 0.25
  return close ? { ...target } : next
}

// ── Free camera (V2: big worlds, drag/wheel/pinch) ─────────────────────────

/** Keep the camera's centre where the view stays on the world (a dimension smaller than the view stays centred). */
export function clampCamera(viewW: number, viewH: number, worldW: number, worldH: number, cam: Camera, maxZoom: number): Camera {
  const zoom = Math.max(1, Math.min(maxZoom, cam.zoom))
  const scale = Math.min(viewW / worldW, viewH / worldH) * zoom
  const axis = (view: number, size: number, c: number) => {
    const half = view / 2 / scale
    return size <= 2 * half ? size / 2 : Math.max(half, Math.min(size - half, c))
  }
  return { zoom, cx: axis(viewW, worldW, cam.cx), cy: axis(viewH, worldH, cam.cy) }
}

/** Zoom by `factor`, keeping the world point under screen point (sx, sy) where it is. */
export function zoomAround(viewW: number, viewH: number, worldW: number, worldH: number, cam: Camera, factor: number, sx: number, sy: number, maxZoom: number): Camera {
  const v = viewFor(viewW, viewH, worldW, worldH, cam)
  const px = (sx - v.x) / v.scale
  const py = (sy - v.y) / v.scale
  const zoom = Math.max(1, Math.min(maxZoom, cam.zoom * factor))
  const scale = Math.min(viewW / worldW, viewH / worldH) * zoom
  return clampCamera(viewW, viewH, worldW, worldH, { zoom, cx: px + (viewW / 2 - sx) / scale, cy: py + (viewH / 2 - sy) / scale }, maxZoom)
}

/** Move the view by a screen-space drag of (dx, dy) pixels: the ground follows the finger. */
export function panBy(viewW: number, viewH: number, worldW: number, worldH: number, cam: Camera, dx: number, dy: number, maxZoom: number): Camera {
  const scale = Math.min(viewW / worldW, viewH / worldH) * cam.zoom
  return clampCamera(viewW, viewH, worldW, worldH, { zoom: cam.zoom, cx: cam.cx - dx / scale, cy: cam.cy - dy / scale }, maxZoom)
}

/** The zoom (relative to fit-the-world) that shows about `tilesAcross` tiles across the wider side; at least 1. */
export function zoomForTiles(viewW: number, viewH: number, worldW: number, worldH: number, tilesAcross: number, tileSize: number): number {
  const fit = Math.min(viewW / worldW, viewH / worldH)
  const want = Math.max(viewW, viewH) / (tilesAcross * tileSize)
  return Math.max(1, want / fit)
}
