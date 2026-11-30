import { Box3, CanvasTexture, Matrix4, SRGBColorSpace, Vector3 } from 'three'

// The four roller-door panels in the Blender scene (top to bottom). They slide up separately.
export const DOOR_PANELS = ['Door Panel 1', 'Door Panel 2', 'Door Panel 3', 'Door Panel 4']
// Last Blender frame before the first panel starts moving: the door is clickable up to here.
export const DOOR_CLOSED_UNTIL = 56

const PAINT = { main: '#C6C9C0', accent: '#FF7348', sage: '#ABC9AF' }
const CANVAS_WIDTH = 2048

/**
 * "Prints" the About info onto the door: a canvas texture is projected onto the front of each panel
 * in the door's own coordinates, so the paint follows the corrugation, is lit by the scene, and rides
 * up with each panel as it opens. Returns { materials, redraw(profile), setHover(0..1) }.
 */
export function setupAboutDoor(scene) {
  // Once per loaded scene: React may run this twice (StrictMode) or again after a page change,
  // and the panels must keep the materials whose texture we redraw.
  if (scene.userData.aboutDoor) return scene.userData.aboutDoor
  scene.updateMatrixWorld(true)
  // three.js swaps spaces in glTF names for underscores ("Door Panel 1" -> "Door_Panel_1").
  const panels = DOOR_PANELS.map((name) => scene.getObjectByName(name) ?? scene.getObjectByName(name.replace(/ /g, '_'))).filter(Boolean)
  if (!panels.length) return null

  // Each panel mesh, with the matrix from its own vertices into "door space" (panel space at rest).
  const parts = []
  const doorBox = new Box3()
  for (const panel of panels) {
    const toPanel = new Matrix4().copy(panel.matrixWorld).invert()
    panel.traverse((o) => {
      if (!o.isMesh) return
      const meshToDoor = new Matrix4().multiplyMatrices(toPanel, o.matrixWorld)
      o.geometry.computeBoundingBox()
      doorBox.union(o.geometry.boundingBox.clone().applyMatrix4(meshToDoor))
      parts.push({ mesh: o, meshToDoor })
    })
  }
  const doorMin = doorBox.min.clone()
  const doorSize = doorBox.getSize(new Vector3())

  // Canvas in the door's real-world proportions (the parent node is scaled unevenly).
  const worldScale = panels[0].getWorldScale(new Vector3())
  const aspect = (doorSize.y * worldScale.y) / (doorSize.x * worldScale.x)
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_WIDTH
  canvas.height = Math.round(CANVAS_WIDTH * aspect)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace

  const hover = { value: 0 }
  const materials = []
  for (const part of parts) {
    const m = part.mesh.material.clone()
    m.userData = {}
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uPrint = { value: texture }
      shader.uniforms.uMeshToDoor = { value: part.meshToDoor }
      shader.uniforms.uDoorMin = { value: doorMin }
      shader.uniforms.uDoorSize = { value: doorSize }
      shader.uniforms.uPrintHover = hover
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uMeshToDoor;\nuniform vec3 uDoorMin;\nuniform vec3 uDoorSize;\nvarying vec2 vPrintUv;\nvarying float vPrintFront;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vec3 doorPos = (uMeshToDoor * vec4(position, 1.0)).xyz;
vPrintUv = (doorPos.xy - uDoorMin.xy) / uDoorSize.xy;
// Only the outside face gets paint (not the back or the edges of each slat).
vPrintFront = smoothstep(0.2, 0.6, normalize(mat3(uMeshToDoor) * normal).z);`
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uPrint;\nuniform float uPrintHover;\nvarying vec2 vPrintUv;\nvarying float vPrintFront;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
vec4 print = texture2D(uPrint, vPrintUv);
float printMask = print.a * vPrintFront;
diffuseColor.rgb = mix(diffuseColor.rgb, print.rgb, printMask);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.55, printMask); // paint is a little glossier than the steel`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
totalEmissiveRadiance += print.rgb * printMask * uPrintHover * 0.35;`
        )
    }
    m.customProgramCacheKey = () => 'about-door-print'
    part.mesh.material = m
    part.mesh.userData.aboutDoor = true
    materials.push(m)
  }

  return (scene.userData.aboutDoor = {
    materials,
    redraw(profile) {
      drawDoorPrint(canvas, profile)
      texture.needsUpdate = true
    },
    setHover(v) {
      hover.value = v
    },
  })
}

/** Splits text into lines that fit maxWidth with the current ctx font. */
function wrap(ctx, text, maxWidth) {
  const lines = []
  let line = ''
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

function spaced(ctx, text, x, y, spacing, align = 'left') {
  ctx.letterSpacing = `${spacing}px`
  ctx.textAlign = align
  ctx.fillText(text, x, y)
  ctx.letterSpacing = '0px'
  ctx.textAlign = 'left'
}

/** The print layout, after the reference: name block left, data grid right, hazard footer. */
export function drawDoorPrint(canvas, profile = {}) {
  const ctx = canvas.getContext('2d')
  const W = canvas.width
  const H = canvas.height
  const u = W / 1000 // layout units: the door is 1000 wide
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'

  const left = 80 * u
  const right = W - 80 * u
  const top = 120 * u
  const colX = 620 * u // right column

  // Header row
  ctx.fillStyle = PAINT.sage
  ctx.font = `500 ${15 * u}px Secondary, monospace`
  spaced(ctx, 'OPERATOR PROFILE // 01', left, top, 6 * u)
  spaced(ctx, 'CLICK DOOR TO OPEN FILE', right, top, 6 * u, 'right')

  // Name, in the stencil face
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ').toUpperCase() || 'YOUR NAME'
  ctx.fillStyle = PAINT.main
  let size = 118
  ctx.font = `800 ${size * u}px Primary, sans-serif`
  while (ctx.measureText(name).width > colX - left - 40 * u && size > 50) {
    size -= 4
    ctx.font = `800 ${size * u}px Primary, sans-serif`
  }
  const nameY = top + 40 * u + size * 0.82 * u
  ctx.fillText(name, left, nameY)

  // Role line (optional `role` column on profile)
  let y = nameY + 48 * u
  if (profile.role) {
    ctx.fillStyle = PAINT.accent
    ctx.fillRect(left, y - 12 * u, 36 * u, 4 * u)
    ctx.fillStyle = PAINT.main
    ctx.font = `600 ${24 * u}px Secondary, monospace`
    ctx.fillText(profile.role, left + 50 * u, y)
    y += 52 * u
  } else {
    ctx.fillStyle = PAINT.accent
    ctx.fillRect(left, y - 24 * u, 90 * u, 5 * u)
    y += 20 * u
  }

  // Bio
  ctx.fillStyle = PAINT.main
  ctx.font = `400 ${19 * u}px Secondary, monospace`
  const bio = profile.bio || 'Bio coming soon.'
  for (const line of wrap(ctx, bio, colX - left - 60 * u).slice(0, 6)) {
    ctx.fillText(line, left, y)
    y += 30 * u
  }

  // Right column: data grid
  const cell = (label, value, x, yy) => {
    ctx.fillStyle = 'rgba(198, 201, 192, 0.45)'
    ctx.fillRect(x, yy - 34 * u, 140 * u, 1.5 * u)
    ctx.fillStyle = PAINT.sage
    ctx.font = `500 ${13 * u}px Secondary, monospace`
    spaced(ctx, label, x, yy - 12 * u, 4 * u)
    ctx.fillStyle = PAINT.main
    ctx.font = `600 ${26 * u}px Secondary, monospace`
    ctx.fillText(String(value), x, yy + 22 * u)
  }
  let gy = top + 110 * u
  cell('AGE', profile.age ?? '--', colX, gy)
  if (profile.location) cell('BASE', profile.location, colX + 160 * u, gy)
  gy += 95 * u

  // Skills as stencilled tags
  ctx.fillStyle = PAINT.sage
  ctx.font = `500 ${13 * u}px Secondary, monospace`
  spaced(ctx, 'TECH STACK', colX, gy, 4 * u)
  gy += 18 * u
  ctx.font = `500 ${15 * u}px Secondary, monospace`
  let tx = colX
  const skills = (profile.skills?.length ? profile.skills.map((s) => s.name) : ['Skills coming soon']).slice(0, 10)
  for (const s of skills) {
    const w = ctx.measureText(s).width + 22 * u
    if (tx + w > right) {
      tx = colX
      gy += 38 * u
    }
    ctx.strokeStyle = 'rgba(198, 201, 192, 0.6)'
    ctx.lineWidth = 1.5 * u
    ctx.strokeRect(tx, gy, w, 30 * u)
    ctx.fillStyle = PAINT.main
    ctx.fillText(s, tx + 11 * u, gy + 20 * u)
    tx += w + 8 * u
  }

  // Footer
  const fy = H - 78 * u
  ctx.fillStyle = PAINT.sage
  ctx.font = `500 ${13 * u}px Secondary, monospace`
  spaced(ctx, 'KEEP CLEAR — DOOR OPERATES AUTOMATICALLY', left, fy, 4 * u)
  ctx.fillStyle = PAINT.accent
  ctx.font = `600 ${15 * u}px Secondary, monospace`
  spaced(ctx, 'OPEN PROFILE →', right, fy, 5 * u, 'right')

  // Hazard stripes along the bottom edge
  const band = 26 * u
  const by = H - band - 14 * u
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, by, W, band)
  ctx.clip()
  ctx.fillStyle = PAINT.accent
  for (let x = -band; x < W + band; x += band * 1.6) {
    ctx.beginPath()
    ctx.moveTo(x, by + band)
    ctx.lineTo(x + band * 0.8, by + band)
    ctx.lineTo(x + band * 1.6, by)
    ctx.lineTo(x + band * 0.8, by)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()

  weather(ctx, W, H, u)
}

/** Wears the paint: speckles, scuffs and streaks erased from the print so it doesn't look like a decal. */
function weather(ctx, W, H, u) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.25 + rand() * 0.75})`
    const r = (0.4 + rand() * 1.6) * u
    ctx.fillRect(rand() * W, rand() * H, r, r)
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.15 + rand() * 0.4})`
    ctx.fillRect(rand() * W, rand() * H, (10 + rand() * 70) * u, (0.6 + rand()) * u)
  }
  ctx.restore()
  // Overall paint opacity so the steel shows through a little
  ctx.save()
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = 'rgba(0,0,0,0.9)'
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
}
