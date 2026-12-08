import { useEffect, useMemo, useRef } from 'react'
import './CategoryOrbit.css'

// Everything here is in design pixels: the Figma frame is 1920 x 944 and the page scales the stage to fit.
const CENTER = { x: 960, y: 472 } // where the CATEGORIES title sits
const CARD = { w: 344, h: 164 }
const GAP = 6 // smallest space between two cards in the opening circle
const TITLE = { w: 600, h: 168 } // the title block the opening circle must keep clear of

// Timeline (from the Figma prototype): the cards hold in a circle, then the circle tips back into a 3D orbit.
const HOLD_MS = 800
const MORPH_MS = 3200
const APPEAR_MS = 450 // each card fades in as the page appears...
const APPEAR_STAGGER_MS = 70 // ...one after another

// The orbit: Figma stretches the guide circle to 1.91 x 0.71 of its size (680px -> 1300 x 483).
const ORBIT = { rx: 650, ry: 241 }
// Back of the orbit (top) vs front (bottom).
const DEPTH = { backScale: 0.6, frontScale: 1.1, backOpacity: 0.48, backBlur: 3 }
const SPIN_SECONDS = 40 // one lap while nobody is touching it
const IDLE_RESUME_MS = 4000 // after an arrow press or a hover, wait this long before spinning again
const DIMMED = 0.12 // opacity of cards that don't match the search

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const lerp = (a, b, t) => a + (b - a) * t
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)) // to (-pi, pi]

function overlaps(n, start, rx, ry, k) {
  const w = CARD.w * k + GAP
  const h = CARD.h * k + GAP
  const pts = Array.from({ length: n }, (_, i) => {
    const a = start + (i * 2 * Math.PI) / n
    return [rx * Math.sin(a), -ry * Math.cos(a)]
  })
  for (const [x, y] of pts) if (Math.abs(x) < (w + TITLE.w) / 2 && Math.abs(y) < (h + TITLE.h) / 2) return true
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      if (Math.abs(pts[i][0] - pts[j][0]) < w - 0.5 && Math.abs(pts[i][1] - pts[j][1]) < h - 0.5) return true
  return false
}

/**
 * The opening circle: as round as possible with full-size cards that don't overlap.
 * Six cards fit Figma's 340px circle; more cards widen it a little, then shrink the cards.
 * No card may cover the title.
 */
function circleLayout(n) {
  for (let k = 1; k >= 0.55; k -= 0.05) {
    for (let ry = 340; ry <= 360; ry += 10) {
      for (let rx = ry; rx <= ry * 1.35; rx += 10) {
        for (const start of [0, Math.PI / n]) {
          if (!overlaps(n, start, rx, ry, k)) return { start, rx, ry, k }
        }
      }
    }
  }
  return { start: 0, rx: 360, ry: 360, k: 0.55 }
}

function itemsLabel(count) {
  if (count == null) return '-- ITEMS'
  return `${String(count).padStart(2, '0')} ${count === 1 ? 'ITEM' : 'ITEMS'}`
}

function CategoryCard({ category, onOpen, onHover, cardRef, index }) {
  const empty = category.count === 0
  return (
    <button
      type="button"
      ref={cardRef}
      className="cat-card"
      onClick={() => onOpen(category)}
      onPointerEnter={() => onHover(index)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(index)}
      onBlur={() => onHover(null)}
      aria-label={`Open ${category.title}${category.count != null ? `, ${itemsLabel(category.count).toLowerCase()}` : ''}`}
    >
      <span className="cat-card__meta">
        <span className="cat-card__details">
          <span className="cat-card__code">{category.code}</span>
          <span>{itemsLabel(category.count)}</span>
        </span>
        <span>{category.tag}</span>
      </span>
      <span className="cat-card__info">
        <span className="cat-card__title">{category.title}</span>
        <span className="cat-card__desc">{category.description}</span>
      </span>
      <span className="cat-card__action">
        <span>Open container</span>
        <span className={`cat-card__status${empty ? ' is-empty' : ''}`}>
          <i aria-hidden="true" />
          {empty ? 'Empty' : 'Ready'}
        </span>
      </span>
    </button>
  )
}

/**
 * The category cards: they appear in a circle around the CATEGORIES title, then the circle tips back
 * into a slowly turning 3D orbit (back cards smaller, fainter and blurred; front cards larger).
 * Hover or focus pauses it; the arrows and the arrow keys bring the next card to the front.
 *
 *   started: begin the intro (pass true once the page is visible)
 *   matches: Set of category ids that match the search, or null when there's no search
 *   list:    phones get a plain list instead of the orbit
 */
export default function CategoryOrbit({ categories, started, matches, list, frozen, onOpen, children }) {
  const n = categories.length
  const layout = useMemo(() => circleLayout(Math.max(n, 1)), [n])
  const cards = useRef([])
  const guide = useRef(null)
  const reduced = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, [])
  const st = useRef({ start: null, offset: 0, target: null, hover: null, lastTouch: -Infinity, frozen: false })

  st.current.frozen = frozen
  useEffect(() => {
    if (started && st.current.start == null) st.current.start = performance.now()
  }, [started])

  const angleOf = (i) => layout.start + (i * 2 * Math.PI) / n

  /** Turns the orbit so card i is at the front (bottom). */
  const bringToFront = (i) => {
    const s = st.current
    const base = s.target ?? s.offset
    s.target = base + wrap(Math.PI - angleOf(i) - base)
    s.lastTouch = performance.now()
  }

  /** Brings the next (dir 1) or previous (dir -1) card to the front. */
  const step = (dir) => {
    const s = st.current
    const base = s.target ?? s.offset
    let front = 0
    let best = -Infinity
    for (let i = 0; i < n; i++) {
      const depth = -Math.cos(angleOf(i) + base)
      if (depth > best) {
        best = depth
        front = i
      }
    }
    bringToFront((front + dir + n) % n)
  }

  // Search: turn the first match to the front.
  const firstMatch = matches ? categories.findIndex((c) => matches.has(c.id)) : -1
  useEffect(() => {
    if (firstMatch >= 0 && !list) bringToFront(firstMatch)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstMatch, list])

  // Arrow keys turn the orbit (unless typing in the search box).
  useEffect(() => {
    if (list) return
    const onKey = (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // The animation loop: writes transforms straight to the cards (no React re-render per frame).
  const matchesRef = useRef(matches)
  matchesRef.current = matches
  useEffect(() => {
    if (list || !n) return
    let raf
    let last = performance.now()
    const tick = (now) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const s = st.current
      const t = s.start == null ? -1 : now - s.start
      const m = t < 0 ? 0 : reduced ? 1 : easeInOut(clamp01((t - HOLD_MS) / MORPH_MS))

      if (s.target != null) {
        const d = s.target - s.offset
        s.offset += d * (1 - Math.exp(-dt * (reduced ? 60 : 6)))
        if (Math.abs(d) < 1e-4) {
          s.offset = s.target
          s.target = null
        }
      } else if (!reduced && !s.frozen && s.hover == null && !matchesRef.current && now - s.lastTouch > IDLE_RESUME_MS) {
        s.offset += m * dt * ((2 * Math.PI) / SPIN_SECONDS)
      }

      const rx = lerp(layout.rx, ORBIT.rx, m)
      const ry = lerp(layout.ry, ORBIT.ry, m)
      if (guide.current) {
        guide.current.style.width = `${rx * 2}px`
        guide.current.style.height = `${ry * 2}px`
        guide.current.style.opacity = t < 0 ? 0 : clamp01(t / 600)
      }

      for (let i = 0; i < n; i++) {
        const el = cards.current[i]
        if (!el) continue
        const phi = angleOf(i) + s.offset
        const x = rx * Math.sin(phi)
        const y = -ry * Math.cos(phi)
        const depth = (1 - Math.cos(phi)) / 2 // 0 at the back (top), 1 at the front (bottom)
        const hovered = s.hover === i
        const appear = reduced ? (t < 0 ? 0 : 1) : easeInOut(clamp01((t - i * APPEAR_STAGGER_MS) / APPEAR_MS))
        const match = !matchesRef.current || matchesRef.current.has(categories[i].id)

        let scale = lerp(layout.k, lerp(DEPTH.backScale, DEPTH.frontScale, depth), m)
        scale *= lerp(0.94, 1, appear) * (hovered ? 1.04 : 1)
        const opacity = (hovered ? 1 : lerp(1, lerp(DEPTH.backOpacity, 1, depth), m)) * appear * (match ? 1 : DIMMED)
        const blur = hovered || !match ? 0 : m * (1 - depth) * DEPTH.backBlur

        el.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
        el.style.opacity = opacity.toFixed(3)
        el.style.filter = blur > 0.15 ? `blur(${blur.toFixed(2)}px)` : ''
        // Back half of the orbit passes behind the title, front half in front of it (title is z 50).
        el.style.zIndex = hovered ? 200 : String(51 + Math.round((depth - 0.5) * m * 100))
        el.style.pointerEvents = match && opacity > 0.3 ? '' : 'none'
        el.tabIndex = match ? 0 : -1
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, n, layout, reduced, categories])

  const onHover = (i) => {
    st.current.hover = i
    if (i == null) st.current.lastTouch = performance.now() - IDLE_RESUME_MS + 1200
  }

  if (list) {
    return (
      <div className="cat-orbit is-list">
        {children}
        <div className="cat-orbit__list">
          {categories.map((c, i) => (
            <div key={c.id} className={matches && !matches.has(c.id) ? 'is-dimmed' : ''}>
              <CategoryCard category={c} index={i} onOpen={onOpen} onHover={() => {}} />
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="cat-orbit" style={{ '--cx': `${CENTER.x}px`, '--cy': `${CENTER.y}px` }}>
      <div className="cat-orbit__guide" ref={guide} aria-hidden="true" />
      {children}
      {categories.map((c, i) => (
        <CategoryCard
          key={c.id}
          category={c}
          index={i}
          onOpen={onOpen}
          onHover={onHover}
          cardRef={(el) => (cards.current[i] = el)}
        />
      ))}
      <button type="button" className="cat-orbit__arrow is-prev" onClick={() => step(-1)} aria-label="Previous category">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4 7 12l8 8" /></svg>
      </button>
      <button type="button" className="cat-orbit__arrow is-next" onClick={() => step(1)} aria-label="Next category">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 4 8 8-8 8" /></svg>
      </button>
    </div>
  )
}
