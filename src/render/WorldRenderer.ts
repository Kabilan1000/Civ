// PixiJS 8 renderer for the world. Reads simulation state, never writes it.
//
// Layers (bottom → top):
//   map         terrain + fog Graphics baked into ONE texture (BakedLayer);
//               re-baked only when terrain/`discovered` or the display
//               scale change
//   resources   one small sprite per bush/tree with shared per-depletion-
//               level textures (ResourceSprites); synced when map.version
//               changes — swapping a texture, never re-baking
//   structures  rebuilt when their summary changes (stage, wood, progress)
//   citizens    one small Container each, repositioned every frame
//   lights      campfire glow and lit shelter windows, additive blend
// Selection (M7): the UI passes a selected id in (setSelected) and gets clicks
// back (onPick). Hit testing uses the positions drawn in the last frame, so it
// is exact while citizens move; it never touches simulation state. The ring
// follows the selected citizen; dead or missing citizens simply show no ring.
// Citizens carry a tiny speech-bubble badge while talking/listening/giving,
// and briefly afterwards tinted by what happened (from their latest memory):
// white chat, red argument, pink food shared. Fog reveals from exploration
// re-bake the map layer via the discovered-array diff below.
// Day/night: the map, resource and structure layers are TINTED by the
// clock (render/daylight.ts) and citizens get a lighter tint — a colour
// multiply with no extra fill — while light sources grow brighter at night.
// No full-screen overlay is drawn.
// Fill cost per frame ≈ one map-sized quad plus tiny sprites, which keeps
// software-rendered GPUs fast. Resources under fog are dimmed via alpha.
// The Pixi ticker is disabled: the SimulationController's single
// requestAnimationFrame loop calls render().

// CSP-safe: replaces PixiJS's eval-based shader/uniform code generation, so the
// renderer also runs on hosts whose Content-Security-Policy forbids 'unsafe-eval'.
import 'pixi.js/unsafe-eval'
import { Application, Container, Graphics, Text } from 'pixi.js'
import {
  MINUTES_PER_TICK,
  getVisualPosition,
  minuteOfDayAt,
  seasonAt,
  toPoint,
  type Citizen,
  type Structure,
  type Terrain,
  type TileMap,
  type WorldState,
  freshnessMap,
  lifeStage,
  OBSERVE_INTERVAL,
  PLENTY_RADIUS,
  type LifeStage,
  territory,
  territoryKey,
  TICKS_PER_DAY,
} from '../sim/index.ts'
import { FOG_ALPHA } from './fogLevels.ts'
import type { FrameRenderer } from '../app/SimulationController.ts'
import { AppLifecycle } from './AppLifecycle.ts'
import { BakedLayer } from './BakedLayer.ts'
import { ResourceSprites } from './ResourceSprites.ts'
import { lightingAt, type SeasonName } from './daylight.ts'
import { fitWorld, type WorldFit } from './layout.ts'
import { approach, clampCamera, FOLLOW_ZOOM, panBy, viewFor, zoomAround, zoomForTiles, type Camera } from './camera.ts'
import { thoughtOf, type Thought } from './thoughts.ts'
import { AdaptiveQuality, qualityLevels } from './quality.ts'
import { pickCitizen, screenToWorld, type RenderedCitizen } from './selection.ts'
import { WorldChangeTracker } from './worldChange.ts'
import { COLORS, ROLE_COLORS, TERRAIN_COLORS, TILE_SIZE, shade, tileNoise, tribeColor } from './palette.ts'

/**
 * Real-time throttle for fog re-checks (ms). A fog change re-bakes the map
 * texture (terrain + fog): measured, that beats a separate fog layer, whose
 * extra full-map fill every frame cost more on software GPUs.
 */
const FOG_CHECK_MS = 3000

/** Ticks an omen's ring takes to expand and fade (O2 redesign). */
const OMEN_FX_TICKS = 30
/** …and how long it plays in real time (playtest 10: at speed a 30-tick ring flashed by unseen; miracles need to be seen). */
const OMEN_FX_MS = 2200

/** Children are drawn at this scale (Population V1). */
const CHILD_SCALE = 0.65

interface CitizenView {
  root: Container
  body: Graphics
  cargo: Graphics
  bubble: Graphics
  elderMark: Graphics
  thought: Graphics
  thoughtKind: Thought | null
  /** Golden halo while this person's prayer is open (O2). */
  halo: Graphics
  praying: boolean
  /** A small gold star for the blessed (v17). */
  blessMark: Graphics
  blessed: boolean
  /** A small green cross while ill (v18). */
  sickMark: Graphics
  sick: boolean
  stage: LifeStage | null
  cargoKind: 'berries' | 'wood' | null
  asleep: boolean
  bubbleTint: number | null
}

/** Click tolerance around a citizen's centre, in world pixels. */
const PICK_RADIUS = 11
/** Minimum pick radius in screen pixels: a fingertip, a mouse pointer. The nearest person within it is picked. */
const PICK_TOUCH_PX = 28
const PICK_MOUSE_PX = 16
/** Screen pixels a pointer must travel before a press becomes a drag (not a tap). */
const DRAG_THRESHOLD = 6

/** Ticks a post-interaction bubble lingers. */
const BUBBLE_AFTERGLOW_TICKS = 12
const SOCIAL_PHASES = new Set(['talk', 'listen', 'give'])

/** Bubble colour for a citizen right now, or null for none. */
function bubbleTint(state: WorldState, c: Citizen): number | null {
  if (c.task && SOCIAL_PHASES.has(c.task.phase)) return COLORS.bubble
  const last = c.memories.at(-1)
  if (!last || state.tick - last.tick > BUBBLE_AFTERGLOW_TICKS) return null
  if (last.kind === 'argument') return COLORS.bubbleArgue
  if (last.kind === 'receivedFood' || last.kind === 'gaveFood') return COLORS.bubbleShare
  if (last.kind === 'chat') return COLORS.bubble
  return null
}

function sameArray<T>(a: ArrayLike<T>, b: ArrayLike<T>): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

interface PixiHandle {
  app: Application
  destroy(): void
}

async function createPixiApp(): Promise<PixiHandle> {
  const app = new Application()
  await app.init({
    width: 1,
    height: 1,
    background: COLORS.background,
    // MSAA doubles frame cost on software-rendered GPUs; the baked map is
    // antialiased at bake time, so only the small citizen shapes forgo it.
    antialias: false,
    autoDensity: true,
    resolution: 1, // replaced by the adaptive quality level once the canvas has a size
    autoStart: false, // the SimulationController drives rendering
    sharedTicker: false,
  })
  return {
    app,
    destroy: () => app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true }),
  }
}

export class WorldRenderer implements FrameRenderer {
  private readonly parent: HTMLElement
  private readonly lifecycle = new AppLifecycle(createPixiApp)
  private resizeObserver: ResizeObserver | null = null

  private readonly world = new Container()
  private readonly mapLayer = new BakedLayer()
  private readonly terrain = new Graphics()
  private readonly fog = new Graphics()
  /** Territory borders (V2): baked with the map, re-drawn when the land or the fog changes. */
  private readonly borders = new Graphics()
  private bordersKey = ''
  /** Bumped whenever the drawn fog (what the player knows) changes. */
  private fogSerial = 0
  private readonly resources = new ResourceSprites()
  private bakedScale = 0
  private readonly structures = new Container()
  private readonly citizens = new Container()
  private readonly lights = new Container()
  private readonly selectionRing = new Graphics()
  /** Omen effects (O2 redesign): a golden ring where an omen landed, rain streaks while it rains. Drawn only while active. */
  private readonly fx = new Graphics()
  private fxActive = false
  /** When each omen's effect started playing (real ms), keyed by act. Visual state only. */
  private fxSeen = new Map<string, number>()
  /** Freshness of every tile as last drawn (schema v9). */
  private freshness: Uint8Array = new Uint8Array(0)
  private fogTick = -Infinity
  private fogCheckedAt = -Infinity
  private readonly citizenViews = new Map<number, CitizenView>()
  private readonly renderedCitizens: RenderedCitizen[] = []
  /** What is actually drawn: the fit-to-view layout through the follow camera (O1). */
  private view: WorldFit = { scale: 1, x: 0, y: 0 }
  private viewW = 1
  private viewH = 1
  private cam: Camera = { zoom: 1, cx: 0, cy: 0 }
  private camAt = 0
  private followId: number | null = null
  /** Where the camera rests when nobody is followed: set by drag, wheel and pinch (V2 free camera). Null until the first resize. */
  private free: Camera | null = null
  /** Pointers down on the canvas (mouse, pen or fingers), for drag and pinch. */
  private readonly pointers = new Map<number, { x: number; y: number }>()
  private dragDistance = 0
  private pinchDistance = 0
  private cameraListener: (() => void) | null = null
  /** Zoom the map texture is baked at: 1, or the follow zoom (capped to a safe texture size). */
  private bakeZoom = 1
  private readonly nameTag = new Text({ text: '', style: { fontFamily: 'system-ui, sans-serif', fontSize: 9, fill: 0xffffff, fontWeight: '600', stroke: { color: 0x0e1217, width: 3 } } })
  private selectedId: number | null = null
  private hoverId: number | null = null
  private pickListener: ((id: number | null) => void) | null = null
  private canvas: HTMLCanvasElement | null = null
  /** Adaptive canvas resolution (render/quality.ts); affects pixels drawn, never the simulation. */
  private quality: AdaptiveQuality | null = null
  private lastFrameAt = 0
  private readonly fireGlows: Graphics[] = []
  private lastTint = -1

  private mapRef: TileMap | null = null
  private mapVersion = -1
  private terrainCopy: Terrain[] = []
  private discoveredCopy: (0 | 1)[] = []
  private structuresKey = ''
  private readonly worldTracker = new WorldChangeTracker<WorldState>()

  constructor(parent: HTMLElement) {
    this.parent = parent
    this.mapLayer.source.addChild(this.terrain, this.borders, this.fog)
    this.lights.blendMode = 'add'
    this.selectionRing
      .circle(0, 0, 10.5)
      .stroke({ width: 2, color: COLORS.selection })
      .circle(0, 0, 13)
      .stroke({ width: 1, color: COLORS.selection, alpha: 0.45 })
    this.selectionRing.visible = false
    this.nameTag.anchor.set(0.5, 1)
    this.nameTag.resolution = 4 // crisp when the camera zooms in (playtest 10: the name read blurry)
    this.nameTag.visible = false
    this.world.addChild(
      this.mapLayer.sprite, this.resources.container, this.structures, this.selectionRing, this.citizens, this.fx, this.lights, this.nameTag,
    )
  }

  /** Highlight a citizen (UI state; never written into the simulation). */
  setSelected(id: number | null): void {
    this.selectedId = id
  }

  /** Follow a citizen with the camera (UI state, O1); null returns to the whole island. */
  setFollow(id: number | null): void {
    this.followId = id
  }

  /** Called when the player moves the camera by hand (the UI stops following). */
  onUserCamera(listener: (() => void) | null): void {
    this.cameraListener = listener
  }

  /** Centre on the camp at the starting zoom ('camp') or show the whole world ('world'). */
  resetView(kind: 'camp' | 'world'): void {
    if (!this.mapRef) return
    this.free = kind === 'world' ? { zoom: 1, cx: this.worldW / 2, cy: this.worldH / 2 } : this.campView()
    if (this.followId !== null) {
      this.followId = null
      this.cameraListener?.()
    }
  }

  private fitScale(): number {
    return fitWorld(this.viewW, this.viewH, this.worldW, this.worldH).scale
  }

  /** Centre the view on a tile at the starting zoom (e.g. a rival's camp); stops following. */
  showTile(tile: number): void {
    if (!this.mapRef) return
    const zoom = Math.max(this.cam.zoom, zoomForTiles(this.viewW, this.viewH, this.worldW, this.worldH, this.viewW < 720 ? 18 : 30, TILE_SIZE))
    // Left of centre on wide screens: moment cards stack on the right of the map (a playtest: the camp landed under them).
    const shift = this.viewW >= 720 ? (this.viewW * 0.15) / (zoom * this.fitScale()) : 0
    const cx = ((tile % this.mapRef.width) + 0.5) * TILE_SIZE + shift
    const cy = (Math.floor(tile / this.mapRef.width) + 0.5) * TILE_SIZE
    this.free = clampCamera(this.viewW, this.viewH, this.worldW, this.worldH, { zoom, cx, cy }, this.maxZoom)
    if (this.followId !== null) {
      this.followId = null
      this.cameraListener?.()
    }
  }

  private get worldW(): number {
    return (this.mapRef?.width ?? 1) * TILE_SIZE
  }

  private get worldH(): number {
    return (this.mapRef?.height ?? 1) * TILE_SIZE
  }

  /** Closest zoom: about 10 tiles across (and at least the old follow zoom). */
  private get maxZoom(): number {
    return Math.max(FOLLOW_ZOOM * 1.5, zoomForTiles(this.viewW, this.viewH, this.worldW, this.worldH, 10, TILE_SIZE))
  }

  /** Follow zoom: about 16 tiles across on any world size. */
  private get followZoom(): number {
    return Math.max(FOLLOW_ZOOM, zoomForTiles(this.viewW, this.viewH, this.worldW, this.worldH, 16, TILE_SIZE))
  }

  /** The starting view: the camp, about 36 tiles across (18 on a phone; a small island shows whole). */
  private campView(): Camera {
    const fire = this.campTile
    const cx = fire === null ? this.worldW / 2 : ((fire % this.mapRef!.width) + 0.5) * TILE_SIZE
    const cy = fire === null ? this.worldH / 2 : (Math.floor(fire / this.mapRef!.width) + 0.5) * TILE_SIZE
    const zoom = zoomForTiles(this.viewW, this.viewH, this.worldW, this.worldH, this.viewW < 720 ? 18 : 36, TILE_SIZE) // phones start closer
    return clampCamera(this.viewW, this.viewH, this.worldW, this.worldH, { zoom, cx, cy }, this.maxZoom)
  }

  private campTile: number | null = null

  /** The player moved the camera: it rests there, and following stops. */
  private moveFree(next: Camera): void {
    if (this.followId !== null) {
      this.followId = null
      this.cameraListener?.()
    }
    this.free = next
    this.cam = next // direct manipulation: no easing
    this.applyCamera()
  }

  private localPoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.canvas!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  /** Called with the clicked citizen's id, or null for a click on empty ground. */
  onPick(listener: ((id: number | null) => void) | null): void {
    this.pickListener = listener
  }

  private citizenAt(event: PointerEvent): number | null {
    if (!this.canvas) return null
    const rect = this.canvas.getBoundingClientRect()
    const p = screenToWorld(this.view, event.clientX - rect.left, event.clientY - rect.top)
    // A finger needs a generous target (playtest 10: people are small dots that move; six taps in a row missed).
    const screenRadius = event.pointerType === 'touch' ? PICK_TOUCH_PX : PICK_MOUSE_PX
    return pickCitizen(this.renderedCitizens, p.x, p.y, Math.max(PICK_RADIUS, screenRadius / this.view.scale))
  }

  // Pointer input (V2): a tap or click picks; a drag pans; two fingers pinch-zoom; the wheel zooms at the cursor.
  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!this.canvas) return
    this.canvas.setPointerCapture?.(event.pointerId)
    this.pointers.set(event.pointerId, this.localPoint(event))
    if (this.pointers.size === 1) this.dragDistance = 0
    else this.dragDistance = Infinity // a second finger: never a tap
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      this.pinchDistance = Math.hypot(a!.x - b!.x, a!.y - b!.y)
    }
  }

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return
    this.pointers.delete(event.pointerId)
    if (this.pointers.size === 0 && this.dragDistance < DRAG_THRESHOLD && event.type === 'pointerup') this.pickListener?.(this.citizenAt(event))
    if (this.pointers.size === 1) this.dragDistance = Infinity // lifting one finger of two: keep panning, no tap
  }

  private readonly handleWheel = (event: WheelEvent): void => {
    if (!this.mapRef || !this.canvas) return
    event.preventDefault()
    const p = this.localPoint(event)
    const factor = Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.0025)
    this.moveFree(zoomAround(this.viewW, this.viewH, this.worldW, this.worldH, this.cam, factor, p.x, p.y, this.maxZoom))
  }

  private readonly handlePointerLeave = (): void => {
    this.hoverId = null
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const prev = this.pointers.get(event.pointerId)
    if (prev && this.canvas && this.mapRef) {
      const p = this.localPoint(event)
      if (this.pointers.size === 1) {
        this.dragDistance += Math.hypot(p.x - prev.x, p.y - prev.y)
        this.pointers.set(event.pointerId, p)
        if (this.dragDistance >= DRAG_THRESHOLD) {
          this.moveFree(panBy(this.viewW, this.viewH, this.worldW, this.worldH, this.cam, p.x - prev.x, p.y - prev.y, this.maxZoom))
          this.canvas.style.cursor = 'grabbing'
        }
        return
      }
      if (this.pointers.size === 2) {
        const [aBefore, bBefore] = [...this.pointers.values()]
        this.pointers.set(event.pointerId, p)
        const [a, b] = [...this.pointers.values()]
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
        const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }
        const midBefore = { x: (aBefore!.x + bBefore!.x) / 2, y: (aBefore!.y + bBefore!.y) / 2 }
        let next = panBy(this.viewW, this.viewH, this.worldW, this.worldH, this.cam, mid.x - midBefore.x, mid.y - midBefore.y, this.maxZoom)
        if (this.pinchDistance > 0 && dist > 0) next = zoomAround(this.viewW, this.viewH, this.worldW, this.worldH, next, dist / this.pinchDistance, mid.x, mid.y, this.maxZoom)
        this.pinchDistance = dist
        this.moveFree(next)
        return
      }
    }
    if (this.pointers.size > 0) return
    const id = this.citizenAt(event)
    if (id === this.hoverId || !this.canvas) return
    this.hoverId = id
    this.canvas.style.cursor = id === null ? 'default' : 'pointer'
  }

  /** Resolves true when ready, false if destroyed before initialisation finished. */
  async init(): Promise<boolean> {
    const handle = await this.lifecycle.start()
    if (!handle) return false
    const { app } = handle
    app.canvas.classList.add('map-canvas')
    app.canvas.setAttribute('aria-label', 'Village map — click a citizen to inspect them')
    this.parent.appendChild(app.canvas)
    this.canvas = app.canvas
    app.canvas.addEventListener('pointerdown', this.handlePointerDown)
    app.canvas.addEventListener('pointermove', this.handlePointerMove)
    app.canvas.addEventListener('pointerleave', this.handlePointerLeave)
    app.canvas.addEventListener('pointerup', this.handlePointerUp)
    app.canvas.addEventListener('pointercancel', this.handlePointerUp)
    app.canvas.addEventListener('wheel', this.handleWheel, { passive: false })
    app.canvas.style.touchAction = 'none'
    app.stage.addChild(this.world)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.parent)
    this.resize()
    return true
  }

  get isDestroyed(): boolean {
    return this.lifecycle.isDisposed
  }

  destroy(): void {
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    this.canvas?.removeEventListener('pointerdown', this.handlePointerDown)
    this.canvas?.removeEventListener('pointermove', this.handlePointerMove)
    this.canvas?.removeEventListener('pointerleave', this.handlePointerLeave)
    this.canvas?.removeEventListener('pointerup', this.handlePointerUp)
    this.canvas?.removeEventListener('pointercancel', this.handlePointerUp)
    this.canvas?.removeEventListener('wheel', this.handleWheel)
    this.cameraListener = null
    this.canvas = null
    this.pickListener = null
    this.citizenViews.clear()
    this.fireGlows.length = 0
    this.mapLayer.destroy()
    this.resources.destroy()
    this.lifecycle.dispose() // destroys the stage tree and the Pixi app
  }

  private get app(): Application | null {
    return this.lifecycle.current?.app ?? null
  }

  /** Current canvas resolution (device pixels per CSS pixel). */
  get resolution(): number {
    return this.app?.renderer.resolution ?? 1
  }

  private resize(): void {
    const app = this.app
    const w = Math.max(1, this.parent.clientWidth)
    const h = Math.max(1, this.parent.clientHeight)
    // Pixel-density caps depend on the canvas size, so recompute the levels on every resize.
    const levels = qualityLevels(window.devicePixelRatio || 1, w, h)
    if (!this.quality) this.quality = new AdaptiveQuality(levels)
    const resolution = this.quality.setLevels(levels)
    if (!app) return
    if (app.renderer.resolution !== resolution) this.bakedScale = 0 // textures must match the new density
    app.renderer.resize(w, h, resolution)
    if (this.canvas) this.canvas.dataset.resolution = String(resolution)
    if (!this.mapRef) return
    const worldW = this.mapRef.width * TILE_SIZE
    const worldH = this.mapRef.height * TILE_SIZE
    const fit = fitWorld(w, h, worldW, worldH)
    this.viewW = w
    this.viewH = h
    if (this.free === null) {
      this.free = this.campView()
      this.cam = { ...this.free }
    } else {
      this.free = clampCamera(w, h, worldW, worldH, this.free, this.maxZoom)
      this.cam = clampCamera(w, h, worldW, worldH, this.cam, this.maxZoom)
    }
    this.applyCamera()
    // Bake the map at the zoom it is shown at (a power of two at or above the camera's), never above a 4096 px texture.
    const maxZoom = 4096 / Math.max(1, worldW * fit.scale * resolution)
    const bakeScale = fit.scale * Math.max(1, Math.min(this.bakeZoom, maxZoom))
    if (bakeScale !== this.bakedScale) {
      this.bakedScale = bakeScale
      this.bakeMap()
      this.resources.buildTextures(app.renderer, this.displayResolution)
      this.resources.sync(this.mapRef, this.freshness)
    }
  }

  /** Draw the world through the camera; picking uses the same transform. */
  private applyCamera(): void {
    if (!this.mapRef) return
    const view = viewFor(this.viewW, this.viewH, this.mapRef.width * TILE_SIZE, this.mapRef.height * TILE_SIZE, this.cam)
    this.view = view
    this.world.scale.set(view.scale)
    this.world.position.set(view.x, view.y)
  }

  /** Ease the camera toward the followed citizen (or the whole island); re-bake once when following starts or stops. */
  private updateCamera(target: { x: number; y: number } | null): void {
    if (!this.mapRef) return
    const now = performance.now() // rendering only
    const dt = this.camAt === 0 ? 16 : now - this.camAt
    this.camAt = now
    if (this.free === null) return
    const want = target ? clampCamera(this.viewW, this.viewH, this.worldW, this.worldH, { zoom: this.followZoom, cx: target.x, cy: target.y }, this.maxZoom) : this.free
    if (target) this.free = { ...this.cam } // when following stops, the camera rests where it is
    // Re-bake only when the zoom crosses a power of two (no re-bake every frame of a pinch).
    let bakeZoom = 1
    while (bakeZoom < Math.max(this.cam.zoom, want.zoom) - 1e-6) bakeZoom *= 2
    if (bakeZoom !== this.bakeZoom) {
      this.bakeZoom = bakeZoom
      this.resize() // re-bakes the map and resource sprites at the new display scale
    }
    const next = approach(this.cam, want, dt)
    if (next.zoom !== this.cam.zoom || next.cx !== this.cam.cx || next.cy !== this.cam.cy) {
      this.cam = next
      this.applyCamera()
    }
  }

  private get displayResolution(): number {
    return Math.max(0.25, this.bakedScale * (this.app?.renderer.resolution ?? 1))
  }

  /** Re-render terrain + fog into the cached map texture. */
  private bakeMap(): void {
    const app = this.app
    if (!app || !this.mapRef) return
    this.mapLayer.bake(app.renderer, this.mapRef.width * TILE_SIZE, this.mapRef.height * TILE_SIZE, this.displayResolution)
  }

  /**
   * A different world (load/restart): drop everything cached from the old one
   * — citizen views (ids are reused across worlds), structures, resource
   * sprites and the baked map — so the next lines rebuild it all.
   */
  private resetForNewWorld(): void {
    for (const view of this.citizenViews.values()) view.root.destroy({ children: true })
    this.citizenViews.clear()
    this.renderedCitizens.length = 0
    this.structuresKey = ''
    this.bordersKey = ''
    this.resources.clear()
    this.mapRef = null
    this.mapVersion = -1
    this.lastTint = -1
    this.cam = { zoom: 1, cx: 0, cy: 0 }
    this.free = null // re-centred on the new world's camp at the next resize
    this.pointers.clear()
  }

  render(state: WorldState, alpha: number): void {
    const app = this.app
    if (!app) return
    if (this.worldTracker.changed(state)) this.resetForNewWorld()

    if (state.map !== this.mapRef) {
      // New world: redraw everything and re-fit (re-bakes all layers).
      this.mapRef = state.map
      this.campTile = state.structures.find((x) => x.kind === 'campfire')?.tile ?? null
      this.mapVersion = state.map.version
      this.snapshotMap(state.map)
      this.fogSerial++
      this.drawTerrain(state.map)
      this.freshness = freshnessMap(state.map, state.tick)
      this.fogTick = state.tick
      this.drawFog(state.map)
      this.resources.clear()
      this.bakedScale = 0
      this.resize() // re-fits, bakes the map and syncs resource sprites
    } else if (state.map.version !== this.mapVersion) {
      this.mapVersion = state.map.version
      const terrainChanged = !sameArray(this.terrainCopy, state.map.terrain)
      const fogChanged = !sameArray(this.discoveredCopy, state.map.discovered)
      if (terrainChanged || fogChanged) {
        this.snapshotMap(state.map)
        if (terrainChanged) this.drawTerrain(state.map)
        if (fogChanged) {
          this.fogSerial++
          this.freshness = freshnessMap(state.map, state.tick)
          this.drawFog(state.map)
        }
        this.bakeMap()
      }
      this.resources.sync(state.map, this.freshness)
    }
    if (state.map === this.mapRef) this.refreshFog(state)
    if (state.tribes.length > 0) this.refreshBorders(state)
    else if (this.bordersKey !== 'none') {
      // No borders in a world without other tribes, and none left over from the last world (playtest 11).
      this.bordersKey = 'none'
      this.borders.clear()
      this.bakeMap()
    }

    const key = state.structures.map((s) => `${s.id}:${s.kind}:${s.tile}:${s.stage}:${s.woodDelivered}:${Math.floor((s.buildProgress / Math.max(1, s.buildCost)) * 4)}${s.tribe === 0 ? '' : `:${state.map.discovered[s.tile]}:${state.tribes.find((t) => t.id === s.tribe)?.turnedTick ?? ''}`}`).join('|')
    if (key !== this.structuresKey) {
      this.structuresKey = key
      this.drawStructures(state)
    }

    this.adaptQuality()
    const followed = this.updateCitizens(state, alpha)
    this.updateCamera(followed)
    this.drawOmenEffects(state)
    this.applyLighting(minuteOfDayAt(state.tick) + alpha * MINUTES_PER_TICK, seasonAt(state.tick))
    this.animateFire()
    app.render()
  }

  // ── Static layers ─────────────────────────────────────────────────────────

  private drawTerrain(map: TileMap): void {
    const g = this.terrain.clear()
    for (let i = 0; i < map.terrain.length; i++) {
      const { x, y } = toPoint(i, map.width)
      const terrain = map.terrain[i]!
      const variation = terrain === 'water' ? 0.04 : 0.07
      g.rect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE).fill(
        shade(TERRAIN_COLORS[terrain], 1 + tileNoise(i) * variation),
      )
    }
  }

  private snapshotMap(map: TileMap): void {
    this.terrainCopy = [...map.terrain]
    this.discoveredCopy = [...map.discovered]
  }

  /** Fog by freshness (schema v9): clear where observed, thickening where unseen, full where never discovered. */
  /** Borders only where the player's people know the land; re-baked only when the land or the fog changes. */
  private refreshBorders(state: WorldState): void {
    const key = `${territoryKey(state)}#${this.fogSerial}`
    if (key === this.bordersKey) return
    this.bordersKey = key
    const land = territory(state)
    const { width, height, discovered } = state.map
    const g = this.borders.clear()
    const colorOf = (t: number) => (t === 0 ? COLORS.prayer : tribeColor(t))
    for (let i = 0; i < land.length; i++) {
      const owner = land[i]!
      if (owner === -1 || discovered[i] !== 1) continue
      const x = (i % width) * TILE_SIZE
      const y = Math.floor(i / width) * TILE_SIZE
      if (owner !== 0) g.rect(x, y, TILE_SIZE, TILE_SIZE).fill({ color: tribeColor(owner), alpha: 0.2 }) // their land, faintly (readable at World zoom and at night)
      const edge = (n: number, ok: boolean) => !ok || land[n] !== owner
      const c = { color: colorOf(owner), alpha: 1 }
      const w = 3
      if (edge(i - width, i >= width)) g.rect(x, y, TILE_SIZE, w).fill(c)
      if (edge(i + width, i + width < width * height)) g.rect(x, y + TILE_SIZE - w, TILE_SIZE, w).fill(c)
      if (edge(i - 1, i % width !== 0)) g.rect(x, y, w, TILE_SIZE).fill(c)
      if (edge(i + 1, (i + 1) % width !== 0)) g.rect(x + TILE_SIZE - w, y, w, TILE_SIZE).fill(c)
    }
    this.bakeMap()
  }

  private drawFog(map: TileMap): void {
    const g = this.fog.clear()
    this.freshness.forEach((f, i) => {
      if (f === 0) return
      const { x, y } = toPoint(i, map.width)
      g.rect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE).fill({ color: COLORS.fog, alpha: FOG_ALPHA[f]! })
    })
  }

  /**
   * Freshness changes with time, not with map.version. Re-check at most once per
   * observation interval of sim time and every FOG_CHECK_MS of real time, and
   * re-bake only if some tile's level changed — rare even at 100×.
   */
  private refreshFog(state: WorldState): void {
    const now = performance.now() // rendering only
    if (Math.abs(state.tick - this.fogTick) < OBSERVE_INTERVAL || now - this.fogCheckedAt < FOG_CHECK_MS) return
    this.fogTick = state.tick
    this.fogCheckedAt = now
    const next = freshnessMap(state.map, state.tick)
    if (sameArray(this.freshness, next)) return
    this.freshness = next
    this.drawFog(state.map)
    this.bakeMap() // fog lives in the baked map texture: no extra full-map layer to fill each frame
    this.resources.sync(state.map, this.freshness)
  }

  /** Feed the frame interval to the quality controller; apply a change (rare) by re-fitting. */
  private adaptQuality(): void {
    const now = performance.now() // rendering only; never fed into the simulation
    const interval = now - this.lastFrameAt
    this.lastFrameAt = now
    const next = this.quality?.sample(interval, now)
    if (next != null) this.resize()
  }

  /** Tint layers for the time of day; only touches Pixi when the tint actually changes. */
  private applyLighting(minuteOfDay: number, season: SeasonName): void {
    const light = lightingAt(minuteOfDay, season)
    if (light.sceneTint === this.lastTint) return
    this.lastTint = light.sceneTint
    this.mapLayer.sprite.tint = light.sceneTint
    this.resources.container.tint = light.sceneTint
    this.structures.tint = light.sceneTint
    this.citizens.tint = light.citizenTint
    this.lights.alpha = light.lightAlpha
  }

  private drawStructures(state: WorldState): void {
    for (const layer of [this.structures, this.lights]) {
      for (const child of layer.removeChildren()) child.destroy({ children: true })
    }
    this.fireGlows.length = 0
    for (const s of state.structures) {
      if (s.tribe !== 0 && state.map.discovered[s.tile] !== 1) continue // a rival's camp stays hidden until found (V2)
      const { x, y } = toPoint(s.tile, state.map.width)
      const cx = x * TILE_SIZE + TILE_SIZE / 2
      const cy = y * TILE_SIZE + TILE_SIZE / 2
      const view = new Container()
      view.position.set(cx, cy)
      if (s.kind === 'campfire') {
        const logs = new Graphics()
          .rect(-8, 2, 16, 4).fill(COLORS.log)
          .rect(-2, -4, 4, 12).fill(shade(COLORS.log, 0.85))
        const flame = new Graphics()
          .circle(0, -1, 5.5).fill(COLORS.flame)
          .circle(0, 0, 2.8).fill(COLORS.flameCore)
        view.addChild(logs, flame)
        if (s.tribe !== 0) {
          // A rival camp's banner in its tribe's colour.
          const banner = new Graphics()
            .rect(7, -16, 1.6, 18).fill(COLORS.log)
            .poly([8.6, -16, 17, -13, 8.6, -10]).fill(tribeColor(s.tribe))
          // A tribe that turned to you flies your gold beside its colour (V2 stage 3).
          if (state.tribes.find((t) => t.id === s.tribe)?.turnedTick !== undefined) banner.circle(7.8, -18, 2.6).fill(COLORS.prayer)
          view.addChild(banner)
        }
        // The glow lives in the untinted, additive lights layer so it shines at night.
        const glow = new Graphics()
          .circle(0, 0, TILE_SIZE * 2.2).fill({ color: COLORS.glow, alpha: 0.35 })
          .circle(0, 0, TILE_SIZE * 1.1).fill({ color: COLORS.glow, alpha: 0.45 })
        glow.position.set(cx, cy)
        this.lights.addChild(glow)
        this.fireGlows.push(glow)
      } else {
        view.addChild(drawShelter(s))
        if (s.tribe !== 0) view.addChild(new Graphics().poly([-1, -13, 6, -10.5, -1, -8]).fill(tribeColor(s.tribe)).rect(-1.8, -13, 1.4, 7).fill(COLORS.log)) // their pennant
        if (s.stage === 'complete') {
          const window = new Graphics().rect(-7, -1, 4, 4).fill({ color: COLORS.windowLight, alpha: 0.9 })
          window.position.set(cx, cy)
          this.lights.addChild(window)
        }
      }
      this.structures.addChild(view)
    }
  }

  /** A ring expanding from each omen cast in the last OMEN_FX_TICKS, and rain streaks while it rains (visual only). */
  private drawOmenEffects(state: WorldState): void {
    // Each act plays for OMEN_FX_MS of real time from when it was first drawn (still at most a day of game time old).
    const now = performance.now() // visual only
    for (const a of state.spirit.acts) {
      if (state.tick - a.tick > TICKS_PER_DAY) continue
      const key = `${a.tick}:${a.omen}:${a.targetId ?? ''}:${a.tile ?? ''}`
      if (!this.fxSeen.has(key)) this.fxSeen.set(key, state.tick - a.tick < OMEN_FX_TICKS ? now : now - OMEN_FX_MS)
    }
    for (const [k, t] of this.fxSeen) if (now - t > OMEN_FX_MS * 4) this.fxSeen.delete(k)
    const recent = state.spirit.acts.filter((a) => {
      const t = this.fxSeen.get(`${a.tick}:${a.omen}:${a.targetId ?? ''}:${a.tile ?? ''}`)
      return t !== undefined && now - t < OMEN_FX_MS
    })
    const raining = state.spirit.rainUntil > state.tick
    if (recent.length === 0 && !raining) {
      if (this.fxActive) this.fx.clear()
      this.fxActive = false
      return
    }
    this.fxActive = true
    const g = this.fx.clear()
    for (const a of recent) {
      const p = Math.min(1, (now - this.fxSeen.get(`${a.tick}:${a.omen}:${a.targetId ?? ''}:${a.tile ?? ''}`)!) / OMEN_FX_MS)
      let x: number
      let y: number
      const drawn = a.targetId === undefined ? undefined : this.renderedCitizens.find((c) => c.id === a.targetId)
      if (a.tile !== undefined) {
        x = (a.tile % state.map.width) * TILE_SIZE + TILE_SIZE / 2
        y = Math.floor(a.tile / state.map.width) * TILE_SIZE + TILE_SIZE / 2
      } else if (drawn) {
        x = drawn.x
        y = drawn.y
      } else {
        x = (state.map.width * TILE_SIZE) / 2
        y = (state.map.height * TILE_SIZE) / 2
      }
      const reach = a.omen === 'plenty' ? (PLENTY_RADIUS + 0.5) * TILE_SIZE : a.omen === 'rain' ? 6 * TILE_SIZE : 1.6 * TILE_SIZE
      const ease = 1 - (1 - p) * (1 - p)
      const r = 6 + reach * ease
      g.circle(x, y, r).stroke({ width: 4 * (1 - p) + 1, color: COLORS.prayer, alpha: 1 - p })
      g.circle(x, y, r * 0.7).stroke({ width: 2 * (1 - p), color: 0xffffff, alpha: 0.6 * (1 - p) })
      g.circle(x, y, r * 0.55).fill({ color: COLORS.prayer, alpha: 0.3 * (1 - p) })
      // A flash at the start, then golden motes rising from where it landed.
      if (p < 0.25) g.circle(x, y, 10 + 30 * p).fill({ color: 0xffffff, alpha: 0.5 * (1 - p / 0.25) })
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 // visual only (the renderer, not the sim)
        const spread = 4 + 14 * ease
        const mx = x + Math.cos(ang) * spread
        const my = y + Math.sin(ang) * spread * 0.5 - 34 * ease - (i % 3) * 4 * ease
        g.circle(mx, my, 2.2 * (1 - p) + 0.6).fill({ color: i % 2 ? 0xfff3c4 : COLORS.prayer, alpha: 1 - p })
      }
      // An answered prayer: a heart of thanks rises over them (playtest 11: "the miracle is only text").
      if (a.answered > 0 && !a.misread) {
        const hp = Math.max(0, (p - 0.12) / 0.88)
        const size = 4 + 4 * Math.min(1, hp * 5)
        const hx = x
        const hy = y - 20 - 30 * hp
        const alpha = 1 - hp * hp
        g.circle(hx - size * 0.5, hy, size * 0.58).circle(hx + size * 0.5, hy, size * 0.58).fill({ color: 0xff6b8a, alpha })
        g.poly([hx - size * 1.06, hy + size * 0.18, hx + size * 1.06, hy + size * 0.18, hx, hy + size * 1.35]).fill({ color: 0xff6b8a, alpha })
        g.circle(hx - size * 0.45, hy - size * 0.15, size * 0.18).fill({ color: 0xffffff, alpha: 0.7 * alpha })
      }
    }
    if (raining) {
      const t = performance.now() / 1000 // visual only
      const w = state.map.width * TILE_SIZE
      const h = state.map.height * TILE_SIZE
      for (let i = 0; i < 70; i++) {
        const sx = ((i * 97.13) % 1) * w
        const fall = (t * 160 + i * 53) % (h + 20)
        const x0 = (sx + i * 37) % w
        g.moveTo(x0, fall - 20).lineTo(x0 - 4, fall - 10)
      }
      g.stroke({ width: 1.2, color: 0x9cc7ff, alpha: 0.55 })
    }
  }

  private animateFire(): void {
    if (this.fireGlows.length === 0) return
    const t = performance.now() / 1000 // visual only; never fed into the simulation
    const s = 1 + 0.06 * Math.sin(t * 7) + 0.03 * Math.sin(t * 13)
    for (const glow of this.fireGlows) glow.scale.set(s)
  }

  // ── Citizens ──────────────────────────────────────────────────────────────

  private createCitizenView(c: Citizen): CitizenView {
    const root = new Container()
    const shadow = new Graphics().ellipse(0, 6, 6, 2.5).fill({ color: COLORS.shadow, alpha: 0.3 })
    // Rival tribes (V2) wear their tribe's colour with a pale rim; the player's people their role's.
    const body = c.tribe === 0
      ? new Graphics().circle(0, 0, 6).fill(ROLE_COLORS[c.role]).stroke({ width: 1.5, color: COLORS.outline, alpha: 0.9 })
      : new Graphics().circle(0, 0, 6).fill(tribeColor(c.tribe)).stroke({ width: 1.5, color: 0xf2f2f2, alpha: 0.85 })
    // Cargo badge: white shape tinted per load (berries red, wood brown).
    const cargo = new Graphics().circle(5, -5, 3).fill(0xffffff).stroke({ width: 1, color: COLORS.shadow, alpha: 0.6 })
    cargo.visible = false
    // Speech bubble: white shape tinted per interaction.
    const bubble = new Graphics()
      .roundRect(-9, -17, 9, 6, 2)
      .fill(0xffffff)
      .poly([-6, -11, -4, -11, -6, -9])
      .fill(0xffffff)
    bubble.visible = false
    // Elders: a small pale crown mark (Population V1).
    const elderMark = new Graphics().circle(0, -6.5, 2.2).fill(COLORS.elder).stroke({ width: 1, color: COLORS.outline, alpha: 0.7 })
    elderMark.visible = false
    // Thought bubble (O1): redrawn only when the thought changes.
    const thought = new Graphics()
    thought.visible = false
    // Prayer halo (O2): a soft golden ring under the body while a prayer is open.
    const halo = new Graphics()
      .circle(0, 0, 10).fill({ color: COLORS.prayer, alpha: 0.22 })
      .circle(0, 0, 9).stroke({ width: 1.6, color: COLORS.prayer, alpha: 0.95 })
    halo.visible = false
    const blessMark = new Graphics()
      .poly([-5, -7.5, -4.2, -5.6, -2.2, -5.6, -3.8, -4.4, -3.2, -2.4, -5, -3.6, -6.8, -2.4, -6.2, -4.4, -7.8, -5.6, -5.8, -5.6])
      .fill(COLORS.prayer)
      .stroke({ width: 0.6, color: COLORS.outline, alpha: 0.7 })
    blessMark.visible = false
    const sickMark = new Graphics()
      .rect(4.2, -8.5, 1.6, 5)
      .rect(2.5, -6.8, 5, 1.6)
      .fill(0x6fcf6f)
      .stroke({ width: 0.5, color: COLORS.outline, alpha: 0.8 })
    sickMark.visible = false
    root.addChild(halo, shadow, body, elderMark, blessMark, sickMark, cargo, bubble, thought)
    root.label = `citizen-${c.id}`
    return { root, body, cargo, bubble, elderMark, thought, thoughtKind: null, halo, praying: false, blessMark, blessed: false, sickMark, sick: false, stage: null, cargoKind: null, asleep: false, bubbleTint: null }
  }

  /** Positions every citizen; returns where the followed citizen is drawn (null if not following or gone). */
  private updateCitizens(state: WorldState, alpha: number): { x: number; y: number } | null {
    const seen = new Set<number>()
    this.renderedCitizens.length = 0
    let ring: { x: number; y: number } | null = null
    let followed: { x: number; y: number } | null = null
    const labelId = this.hoverId ?? this.followId ?? this.selectedId
    let labelled = false
    const zoomed = this.view.scale * TILE_SIZE > 40 // tiles big on screen, whatever the world size
    const praying = new Set(state.spirit.prayers.map((p) => p.citizenId))
    const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 260) // visual only
    for (const c of state.citizens) {
      if (!c.alive) continue
      seen.add(c.id)
      let view = this.citizenViews.get(c.id)
      if (!view) {
        view = this.createCitizenView(c)
        this.citizenViews.set(c.id, view)
        this.citizens.addChild(view.root)
      }
      const stage = lifeStage(state, c)
      if (stage !== view.stage) {
        view.stage = stage
        view.root.scale.set(stage === 'child' ? CHILD_SCALE : 1) // children are drawn smaller
        view.elderMark.visible = stage === 'elder'
      }
      // Rival people are seen only on land the player's people know (V2).
      if (c.tribe !== 0 && state.map.discovered[c.pos.y * state.map.width + c.pos.x] !== 1) {
        view.root.visible = false
        continue
      }
      const p = getVisualPosition(state, c, alpha)
      const px = p.x * TILE_SIZE + TILE_SIZE / 2
      const py = p.y * TILE_SIZE + TILE_SIZE / 2
      view.root.position.set(px, py)

      const cargoKind = c.carrying?.kind ?? null
      if (cargoKind !== view.cargoKind) {
        view.cargoKind = cargoKind
        view.cargo.visible = cargoKind !== null
        if (cargoKind) view.cargo.tint = cargoKind === 'berries' ? COLORS.berry : COLORS.log
      }
      const asleep = c.task?.phase === 'sleep'
      if (asleep !== view.asleep) {
        view.asleep = asleep
        view.body.alpha = asleep ? 0.5 : 1
      }
      const tint = bubbleTint(state, c)
      if (tint !== view.bubbleTint) {
        view.bubbleTint = tint
        view.bubble.visible = tint !== null
        if (tint !== null) view.bubble.tint = tint
      }
      // Asleep inside their own shelter: drawn as the lit house, not a dot on the roof.
      view.root.visible = !(asleep && c.homeId !== null && c.task?.targetTile === c.pos.y * state.map.width + c.pos.x)
      // Pickable at the position actually drawn (a resident asleep inside is picked at the house).
      this.renderedCitizens.push({ id: c.id, x: px, y: py })
      if (c.id === this.selectedId) ring = { x: px, y: py }
      const sick = c.sickUntil !== null
      if (sick !== view.sick) {
        view.sick = sick
        view.sickMark.visible = sick
      }
      if (c.blessed !== view.blessed) {
        view.blessed = c.blessed
        view.blessMark.visible = c.blessed
      }
      const prays = praying.has(c.id)
      if (prays !== view.praying) {
        view.praying = prays
        view.halo.visible = prays
      }
      if (prays) view.halo.alpha = pulse
      // Thoughts: for everyone when zoomed in, otherwise for the selected or followed person.
      const showThought = zoomed || c.id === this.selectedId || c.id === this.followId
      const kind = showThought && !view.bubble.visible ? thoughtOf(state, c) : null
      if (kind !== view.thoughtKind) {
        view.thoughtKind = kind
        view.thought.visible = kind !== null
        if (kind) drawThought(view.thought.clear(), kind)
      }
      if (c.id === this.followId) followed = { x: px, y: py }
      // A name over whoever the pointer rests on, else the followed, else the selected (playtest 10: "people are
      // identical circles; only the followed one has a name").
      if (c.id === labelId) {
        const tribe = c.tribe === 0 ? undefined : state.tribes.find((t) => t.id === c.tribe)?.name
        const text = tribe ? `${c.name} · ${tribe}` : c.name
        if (this.nameTag.text !== text) this.nameTag.text = text
        this.nameTag.position.set(px, py - (stage === 'child' ? 13 : 18))
        labelled = true
      }
    }
    this.nameTag.visible = labelled
    this.selectionRing.visible = ring !== null
    if (ring) this.selectionRing.position.set(ring.x, ring.y)
    for (const [id, view] of this.citizenViews) {
      if (seen.has(id)) continue
      view.root.destroy({ children: true })
      this.citizenViews.delete(id)
    }
    return followed
  }
}

/** A tiny thought bubble over the head: white disc with a symbol (O1). Hungry and tired get a warm/cool disc. */
function drawThought(g: Graphics, kind: Thought): void {
  const y = -15
  const disc = kind === 'hungry' ? 0xffd9d4 : kind === 'tired' ? 0xd6e4ff : COLORS.bubble
  g.circle(6, y, 4.6).fill(disc).stroke({ width: 0.8, color: COLORS.outline, alpha: 0.6 })
  g.circle(3.2, y + 5, 1.1).fill(disc)
  switch (kind) {
    case 'forage':
      g.circle(6, y + 0.6, 2).fill(COLORS.berry).circle(7.2, y - 1.8, 0.9).fill(0x3f9a46)
      break
    case 'eat':
      g.circle(6, y - 0.6, 1.5).fill(COLORS.berry).poly([3.4, y + 0.6, 8.6, y + 0.6, 7.4, y + 2.6, 4.6, y + 2.6]).fill(COLORS.log)
      break
    case 'hungry':
      g.circle(6, y + 0.4, 2).fill(COLORS.berry).rect(5.5, y - 3.2, 1, 1.6).fill(0xb3261e)
      break
    case 'work':
      g.rect(3.4, y - 1, 5.2, 2.2).fill(COLORS.log).rect(5.4, y - 3, 1.2, 5.8).fill(shade(COLORS.log, 0.7))
      break
    case 'sleep':
    case 'tired':
      g.poly([4.2, y - 2, 7.8, y - 2, 4.2, y + 2, 7.8, y + 2]).stroke({ width: 1.1, color: 0x4a6fd1 })
      break
    case 'explore':
      g.poly([6, y - 3, 8.2, y, 6, y + 3, 3.8, y]).fill(0x2fa6b8)
      break
  }
}

/** Shelter by stage: planned = staked outline + delivered logs; under construction = rising frame; complete = house. */
function drawShelter(s: Structure): Graphics {
  const g = new Graphics()
  const h = TILE_SIZE / 2 - 2
  if (s.stage === 'planned') {
    for (const [px, py] of [[-h, -h], [h, -h], [-h, h], [h, h]] as const) g.rect(px - 1.5, py - 1.5, 3, 3).fill(COLORS.stake)
    g.rect(-h, -h, 2 * h, 2 * h).stroke({ width: 1, color: COLORS.stake, alpha: 0.7 })
    const logs = Math.ceil((s.woodDelivered / Math.max(1, s.woodRequired)) * 4)
    for (let k = 0; k < logs; k++) g.rect(-6, 5 - k * 3, 12, 2.2).fill(COLORS.log)
    return g
  }
  if (s.stage === 'underConstruction') {
    const t = s.buildProgress / Math.max(1, s.buildCost)
    const wallTop = h - (2 * h - 4) * t
    g.rect(-h, -h + 4, 2 * h, 2 * h - 4).stroke({ width: 1.5, color: COLORS.log, alpha: 0.9 })
    g.rect(-h, wallTop, 2 * h, h - wallTop).fill(COLORS.wall)
    g.poly([-h - 1, -h + 4, 0, -h - 4, h + 1, -h + 4]).stroke({ width: 1.5, color: COLORS.log })
    return g
  }
  g.rect(-h, -h + 4, 2 * h, 2 * h - 4).fill(COLORS.wall).stroke({ width: 1, color: shade(COLORS.wall, 0.6) })
  g.poly([-h - 2, -h + 5, 0, -h - 4, h + 2, -h + 5]).fill(COLORS.roof)
  g.rect(1, 0, 5, h).fill(shade(COLORS.wall, 0.45)) // door
  g.rect(-7, -1, 4, 4).fill(shade(COLORS.wall, 0.55)) // window (lit at night by the lights layer)
  return g
}
