import { useEffect, useRef } from 'react'
import type { SimulationController } from '../../app/SimulationController.ts'
import type { WorldRenderer } from '../../render/WorldRenderer.ts'

interface Props {
  controller: SimulationController
  aspect: string
  selectedId: number | null
  onSelect: (id: number | null) => void
  /** Followed citizen (O1 follow camera), or null for the whole island. */
  followId: number | null
  onFollow: (id: number | null) => void
  /** Told when the renderer is ready (or gone), for camera moves from panels. */
  onRenderer?: (renderer: WorldRenderer | null) => void
  children?: React.ReactNode
}

export function MapView({ controller, aspect, selectedId, onSelect, followId, onFollow, onRenderer, children }: Props) {
  const onRendererRef = useRef(onRenderer)
  useEffect(() => {
    onRendererRef.current = onRenderer
  }, [onRenderer])
  const ref = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<WorldRenderer | null>(null)
  // Latest selection callback/id, read by the renderer without re-creating it.
  const onSelectRef = useRef(onSelect)
  const selectedRef = useRef(selectedId)

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

  useEffect(() => {
    selectedRef.current = selectedId
    rendererRef.current?.setSelected(selectedId)
  }, [selectedId])

  const onFollowRef = useRef(onFollow)
  useEffect(() => {
    onFollowRef.current = onFollow
  }, [onFollow])

  const followRef = useRef(followId)
  useEffect(() => {
    followRef.current = followId
    rendererRef.current?.setFollow(followId)
  }, [followId])

  useEffect(() => {
    const host = ref.current
    if (!host) return
    // PixiJS is code-split: the renderer module loads on first mount.
    const mount: { renderer: WorldRenderer | null; unmounted: boolean } = { renderer: null, unmounted: false }
    import('../../render/WorldRenderer.ts')
      .then(async ({ WorldRenderer }) => {
        if (mount.unmounted) return
        const r = new WorldRenderer(host)
        mount.renderer = r
        const ready = await r.init()
        // A StrictMode/unmount cleanup may have destroyed it while initialising.
        if (!ready || r.isDestroyed) return
        r.setSelected(selectedRef.current)
        r.setFollow(followRef.current)
        r.onPick((id) => onSelectRef.current(id))
        r.onUserCamera(() => onFollowRef.current(null)) // dragging or zooming by hand stops following
        rendererRef.current = r
        controller.setRenderer(r)
        onRendererRef.current?.(r)
      })
      .catch((err: unknown) => console.error('Renderer failed to initialise', err))
    return () => {
      mount.unmounted = true
      if (mount.renderer) {
        controller.detachRenderer(mount.renderer)
        mount.renderer.destroy() // also removes its canvas listeners
        if (rendererRef.current === mount.renderer) {
          rendererRef.current = null
          onRendererRef.current?.(null)
        }
      }
    }
  }, [controller])

  const nameOf = (id: number) => controller.state.citizens.find((c) => c.id === id)
  const followed = followId === null ? undefined : nameOf(followId)
  const selected = selectedId === null ? undefined : nameOf(selectedId)
  return (
    <section className="map" style={{ aspectRatio: aspect }} aria-label="World map">
      <div ref={ref} className="map-host" />
      <div className="map-overlay">
        {followed ? (
          <button type="button" className="chip follow-chip" aria-pressed onClick={() => onFollow(null)} title="Stop following (Esc)">
            {followed.alive ? `Following ${followed.name}` : `${followed.name} has died`} · Stop
          </button>
        ) : (
          selected?.alive && (
            <button type="button" className="chip follow-chip" onClick={() => onFollow(selected.id)} title="Zoom in and follow (F)">
              Follow {selected.name}
            </button>
          )
        )}
      </div>
      <div className="map-view-buttons">
        <button type="button" className="chip" onClick={() => rendererRef.current?.resetView('camp')} title="Back to the camp">
          Camp
        </button>
        <button type="button" className="chip" onClick={() => rendererRef.current?.resetView('world')} title="Show the whole world">
          World
        </button>
      </div>
      {children}
    </section>
  )
}
