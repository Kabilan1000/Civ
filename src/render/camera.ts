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
