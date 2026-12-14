import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Matrix3, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three'

// The billboard's screen: the Blender material on its face (kept out of the optimizer's palette merge
// by scripts/prepare-model.mjs, so its UVs still span the whole board).
export const BILLBOARD_MATERIAL = 'Sign'

// ---- Slideshow ------------------------------------------------------------------------------
const SLIDE_SECONDS = 4 // how long each project stays up
// The board is 8 sheets (4 across, 2 down). On a change each sheet flips to the next slide in turn.
const SHEETS = { cols: 4, rows: 2 }
const FLIP = { each: 0.42, stagger: 0.07 } // seconds per sheet, delay between sheets
const GLOW = { base: 0.55, hover: 0.85 } // how much the screen lights itself (it's a lit sign)

// Canvas in the board's proportions (628 x 230 in Blender units).
const W = 2048
const H = 750
const PAINT = { bg: '#161616', main: '#F2F2EE', dim: '#C6C9C0', accent: '#FF7348', sage: '#ABC9AF' }

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const ease = (t) => 1 - Math.pow(1 - t, 3)

/** Loads a project thumbnail for drawing on a canvas (null if missing, broken or not CORS-readable). */
function loadImage(url) {
  if (!url) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

function makeCanvas() {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  return c
}

function fitText(ctx, text, maxWidth, size, font) {
  let s = size
  do {
    ctx.font = `${s}px ${font}`
    if (ctx.measureText(text).width <= maxWidth) break
    s -= 6
  } while (s > 40)
  return s
}

function spaced(ctx, text, x, y, spacing) {
  let cx = x
  for (const ch of text) {
    ctx.fillText(ch, cx, y)
    cx += ctx.measureText(ch).width + spacing
  }
  return cx
}

/** One slide: the project's thumbnail across the board, with its title and category over it. */
function drawSlide(canvas, project, image, index, total) {
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = PAINT.bg
  ctx.fillRect(0, 0, W, H)

  if (image) {
    // Cover the board, keeping the image's proportions.
    const k = Math.max(W / image.width, H / image.height)
    const w = image.width * k
    const h = image.height * k
    ctx.drawImage(image, (W - w) / 2, (H - h) / 2, w, h)
  } else {
    // No thumbnail yet: hazard-style stripes and a note.
    ctx.save()
    ctx.fillStyle = '#202020'
    for (let x = -H; x < W; x += 90) {
      ctx.beginPath()
      ctx.moveTo(x, H)
      ctx.lineTo(x + 45, H)
      ctx.lineTo(x + 45 + H, 0)
      ctx.lineTo(x + H, 0)
      ctx.fill()
    }
    ctx.restore()
    ctx.fillStyle = 'rgba(171, 201, 175, 0.55)'
    ctx.font = '34px Secondary, monospace'
    ctx.textAlign = 'right'
    ctx.fillText('NO THUMBNAIL YET', W - 70, H / 2 + 12)
    ctx.textAlign = 'left'
  }

  // Shade the left side so the text reads over any image.
  const shade = ctx.createLinearGradient(0, 0, W * 0.72, 0)
  shade.addColorStop(0, 'rgba(10, 10, 10, 0.92)')
  shade.addColorStop(0.55, 'rgba(10, 10, 10, 0.6)')
  shade.addColorStop(1, 'rgba(10, 10, 10, 0)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, W, H)
  const foot = ctx.createLinearGradient(0, H * 0.55, 0, H)
  foot.addColorStop(0, 'rgba(10, 10, 10, 0)')
  foot.addColorStop(1, 'rgba(10, 10, 10, 0.75)')
  ctx.fillStyle = foot
  ctx.fillRect(0, 0, W, H)

  const left = 90
  ctx.textBaseline = 'alphabetic'

  // Kicker: NOW SHOWING // 03 / 12
  ctx.fillStyle = PAINT.accent
  ctx.fillRect(left, 118, 14, 14)
  ctx.font = '30px Secondary, monospace'
  ctx.fillStyle = PAINT.accent
  const counter = `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`
  spaced(ctx, `NOW SHOWING // ${counter}`, left + 34, 134, 4)

  // Title, as big as fits.
  const title = project.title.toUpperCase()
  const size = fitText(ctx, title, W * 0.62, 190, 'Primary, sans-serif')
  ctx.font = `${size}px Primary, sans-serif`
  ctx.fillStyle = PAINT.main
  ctx.fillText(title, left - 6, 160 + size * 0.95)

  // Category and a call to action.
  const y = 160 + size * 0.95 + 70
  ctx.font = '34px Secondary, monospace'
  ctx.fillStyle = PAINT.sage
  if (project.categoryTitle) spaced(ctx, project.categoryTitle.toUpperCase(), left, y, 5)
  if (!project.placeholder) {
    ctx.fillStyle = PAINT.dim
    ctx.font = '28px Secondary, monospace'
    spaced(ctx, 'CLICK TO VIEW PROJECT  →', left, H - 80, 4)
  }

  // Slide markers, bottom right.
  const n = Math.min(total, 24)
  const size2 = 16
  const gap = 12
  let x = W - 80 - n * (size2 + gap)
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i === index % n ? PAINT.accent : 'rgba(242, 242, 238, 0.35)'
    ctx.fillRect(x, H - 96, size2, size2)
    x += size2 + gap
  }
}

/**
 * The exported screen is 8 sheets of 2 triangles each, but the two triangles of a sheet don't quite
 * meet (a hairline gap along the diagonal shows the board behind). Rebuilds each sheet as a clean
 * quad: fits position = P0 + Pu*u + Pv*v to the sheet's vertices, then spans the sheet's UV range.
 * Gaps between sheets are kept. Returns null if the mesh doesn't look like that.
 */
function cleanSheets(geometry) {
  const pos = geometry.attributes.position
  const uv = geometry.attributes.uv
  const index = geometry.index
  if (!pos || !uv) return null
  const tri = index ? index.count / 3 : pos.count / 3
  if (tri % 2) return null
  const vertex = (t, k) => (index ? index.getX(t * 3 + k) : t * 3 + k)
  const positions = []
  const uvs = []
  const normals = []
  for (let sheet = 0; sheet < tri / 2; sheet++) {
    const ids = [...new Set([0, 1, 2].flatMap((k) => [vertex(sheet * 2, k), vertex(sheet * 2 + 1, k)]))]
    // Least squares on [1 u v] -> x, y, z.
    const A = new Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0)
    const e = A.elements
    const bx = new Vector3()
    const by = new Vector3()
    const bz = new Vector3()
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity
    for (const i of ids) {
      const r = [1, uv.getX(i), uv.getY(i)]
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) e[a + b * 3] += r[a] * r[b]
      bx.x += r[0] * pos.getX(i); bx.y += r[1] * pos.getX(i); bx.z += r[2] * pos.getX(i)
      by.x += r[0] * pos.getY(i); by.y += r[1] * pos.getY(i); by.z += r[2] * pos.getY(i)
      bz.x += r[0] * pos.getZ(i); bz.y += r[1] * pos.getZ(i); bz.z += r[2] * pos.getZ(i)
      umin = Math.min(umin, r[1]); umax = Math.max(umax, r[1]); vmin = Math.min(vmin, r[2]); vmax = Math.max(vmax, r[2])
    }
    if (Math.abs(A.determinant()) < 1e-12) return null
    A.invert()
    const cx = bx.applyMatrix3(A)
    const cy = by.applyMatrix3(A)
    const cz = bz.applyMatrix3(A)
    const at = (u, v) => [cx.x + cx.y * u + cx.z * v, cy.x + cy.y * u + cy.z * v, cz.x + cz.y * u + cz.z * v]
    const corners = [[umin, vmin], [umax, vmin], [umax, vmax], [umin, vmax]]
    const n = new Vector3(geometry.attributes.normal?.getX(ids[0]) ?? 0, geometry.attributes.normal?.getY(ids[0]) ?? 0, geometry.attributes.normal?.getZ(ids[0]) ?? 1)
    // Two triangles, wound to face the same way as the original normal.
    const p = corners.map(([u, v]) => new Vector3(...at(u, v)))
    const flip = new Vector3().crossVectors(p[1].clone().sub(p[0]), p[2].clone().sub(p[0])).dot(n) < 0
    const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]
    for (const k of order) {
      positions.push(p[k].x, p[k].y, p[k].z)
      uvs.push(corners[k][0], corners[k][1])
      normals.push(n.x, n.y, n.z)
    }
  }
  const clean = new BufferGeometry()
  clean.setAttribute('position', new Float32BufferAttribute(positions, 3))
  clean.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  clean.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  clean.computeBoundingBox()
  clean.computeBoundingSphere()
  return clean
}

/**
 * Turns the billboard's screen into a project slideshow. Returns
 * { mesh, setProjects(list), update(seconds), current(), setHover(0..1) } or null if the scene has no screen.
 */
export function setupBillboard(scene) {
  if (scene.userData.billboard !== undefined) return scene.userData.billboard
  let screen = null
  scene.traverse((o) => {
    if (!screen && o.isMesh && o.material?.name === BILLBOARD_MATERIAL) screen = o
  })
  if (!screen) {
    console.warn(`[billboard] No mesh with the "${BILLBOARD_MATERIAL}" material; the slideshow is off.`)
    scene.userData.billboard = null
    return null
  }

  const canvas = makeCanvas()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.flipY = false // glTF UVs
  texture.anisotropy = 8
  const material = new MeshStandardMaterial({
    name: BILLBOARD_MATERIAL,
    map: texture,
    emissiveMap: texture,
    emissive: 0xffffff,
    emissiveIntensity: GLOW.base,
    roughness: 0.55,
    metalness: 0,
    // The screen sits flush with the board's bolted face: pull it forward in the depth test so bolts
    // don't poke through, and skip shadows on it (self-shadow acne shows up as lines across the sheets).
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  })
  screen.material = material
  screen.receiveShadow = false
  const clean = cleanSheets(screen.geometry)
  if (clean) screen.geometry = clean
  screen.userData.billboard = true

  const ctx = canvas.getContext('2d')
  const from = makeCanvas() // the slide being replaced
  const to = makeCanvas() // the slide coming in
  const state = { projects: [], index: -1, images: new Map(), shownAt: 0, flipAt: null, loading: false, now: 0 }

  const imageFor = async (project) => {
    if (!state.images.has(project.id)) state.images.set(project.id, loadImage(project.thumbnail))
    return state.images.get(project.id)
  }

  /** Prepares slide i in `to` and starts the flip (or shows it at once if nothing is up yet). */
  const show = async (i) => {
    const list = state.projects
    if (!list.length || state.loading) return
    state.loading = true
    const project = list[i]
    const image = await imageFor(project)
    state.loading = false
    from.getContext('2d').drawImage(canvas, 0, 0)
    drawSlide(to, project, image, i, list.length)
    state.index = i
    if (state.flipAt == null && state.shownAt === 0) {
      ctx.drawImage(to, 0, 0)
      texture.needsUpdate = true
      state.shownAt = state.now
    } else {
      state.flipAt = state.now
    }
    // Warm up the next thumbnail.
    if (list.length > 1) imageFor(list[(i + 1) % list.length])
  }

  /** Draws the board mid-flip: each sheet wipes from top to bottom, one after another, with an orange edge. */
  const drawFlip = (t) => {
    const sw = W / SHEETS.cols
    const sh = H / SHEETS.rows
    let done = true
    for (let r = 0; r < SHEETS.rows; r++) {
      for (let c = 0; c < SHEETS.cols; c++) {
        const order = c * SHEETS.rows + r
        const k = ease(clamp01((t - order * FLIP.stagger) / FLIP.each))
        if (k < 1) done = false
        const x = c * sw
        const y = r * sh
        const cut = k * sh
        ctx.drawImage(from, x, y + cut, sw, sh - cut, x, y + cut, sw, sh - cut)
        if (cut > 0) ctx.drawImage(to, x, y, sw, cut, x, y, sw, cut)
        if (k > 0 && k < 1) {
          ctx.fillStyle = PAINT.accent
          ctx.fillRect(x, y + cut - 4, sw, 8)
        }
      }
    }
    return done
  }

  const api = {
    mesh: screen,
    setProjects(list) {
      state.projects = list ?? []
      state.index = -1
      state.shownAt = 0
      state.flipAt = null
      if (state.projects.length) show(0)
    },
    /** Call every frame with the clock time in seconds. */
    update(now) {
      state.now = now
      if (state.flipAt != null) {
        const done = drawFlip(now - state.flipAt)
        texture.needsUpdate = true
        if (done) {
          state.flipAt = null
          state.shownAt = now
        }
        return
      }
      const list = state.projects
      if (list.length > 1 && state.shownAt && now - state.shownAt > SLIDE_SECONDS && !document.hidden) {
        show((state.index + 1) % list.length)
      }
    },
    /** The project on the board right now (null before the first one is up). */
    current() {
      return state.projects[state.index] ?? null
    },
    setHover(k) {
      material.emissiveIntensity = GLOW.base + (GLOW.hover - GLOW.base) * k
    },
  }
  scene.userData.billboard = api
  return api
}
