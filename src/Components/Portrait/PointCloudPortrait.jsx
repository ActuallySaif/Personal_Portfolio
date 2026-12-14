import { Suspense, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, useGLTF } from '@react-three/drei'
import {
  AdditiveBlending,
  Box3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MathUtils,
  Vector2,
  Vector3,
} from 'three'
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js'

// Swap this for your own scan later (any .glb; the biggest mesh in it is used, textures are ignored).
// Placeholder: "Lee Perry-Smith" head scan by Infinite Realities, CC BY 3.0.
export const PORTRAIT_URL = '/models/portrait/placeholder.glb'

// ---- Look -----------------------------------------------------------------------------------
const POINTS = { desktop: 60000, mobile: 30000 }
const POINT_SIZE = 1.5 // dot size; scaled by distance and a random factor per dot
const COLORS = { base: '#C6C9C0', accent: '#FF7348', cool: '#ABC9AF' }
const SCAN_SECONDS = 6 // one sweep of the scan line, top to bottom
// ---- Cursor ---------------------------------------------------------------------------------
const TURN = { y: 0.45, x: 0.22 } // how far (radians) the head turns toward the cursor
const PUSH = { radius: 0.18, strength: 0.07 } // dots near the cursor drift away (screen radius, world units)

// Background grid: a wall behind the head, fading out from the centre.
const GRID = { z: -2.2, cell: 0.2, section: 1, fade: 4.5, color: '#3A3A3A', sectionColor: '#6E3A24' }
// The camera drifts this far with the cursor, so the grid shifts behind the head (parallax).
const PARALLAX = 0.18

// Label anchors, relative to the model's bounding box: -1..1 on each axis (x right, y up, z toward you).
// Each one snaps to the nearest point on the surface, so they still land on the model after a swap.
export const ANCHORS = {
  name: [0.05, 0.95, 0.3], // top of the head
  age: [-0.45, 0.4, 0.0], // ear (viewer's left)
  bio: [0.0, 0.02, 1.0], // mouth
  location: [0.15, 0.55, 1.0], // brow
  skills: [0.45, 0.4, 0.0], // ear (viewer's right)
  socials: [0.55, -0.55, 0.2], // shoulder (viewer's right)
}

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uSize;
uniform float uPixelRatio;
uniform float uScanY;
uniform vec2 uMouse;
uniform float uAspect;
uniform float uPushRadius;
uniform float uPushStrength;
// position, normal, modelViewMatrix etc. are declared by three.js for ShaderMaterial.
attribute float aRand;
varying float vFacing;
varying float vLight;
varying float vScan;
varying float vNear;
varying float vRand;

void main() {
  vec3 p = position;
  // Slow shimmer: every dot breathes in and out along the surface normal at its own pace.
  p += normal * sin(uTime * 1.3 + aRand * 6.2831) * 0.006;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec4 clip = projectionMatrix * mv;

  // Push dots away from the cursor, in screen space.
  vec2 d = clip.xy / clip.w - uMouse;
  d.x *= uAspect;
  float near = smoothstep(uPushRadius, 0.0, length(d));
  mv.xy += normalize(d + 1e-5) * near * uPushStrength;
  gl_Position = projectionMatrix * mv;

  vec3 n = normalize(normalMatrix * normal);
  vFacing = clamp(dot(n, normalize(-mv.xyz)), 0.0, 1.0);
  // Soft key light from the upper left (view space), so the nose, brow and jaw read.
  vLight = clamp(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0, 1.0);
  float sy = (position.y - uScanY) * 24.0;
  vScan = exp(-sy * sy); // (pow() is undefined for negative numbers in GLSL)
  vNear = near;
  vRand = aRand;
  gl_PointSize = uSize * uPixelRatio * (0.55 + aRand * 0.9) * (1.0 + vScan * 0.8) / -mv.z;
}
`

const fragmentShader = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uAccent;
uniform vec3 uCool;
uniform float uOpacity;
varying float vFacing;
varying float vLight;
varying float vScan;
varying float vNear;
varying float vRand;

void main() {
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.1, r);
  // Dots facing you are bright, the far side of the head fades out.
  float light = (0.1 + 0.9 * vLight * vLight) * mix(0.3, 1.0, vFacing);
  vec3 color = mix(uBase, uCool, step(0.85, vRand) * 0.8);
  color = mix(color, uAccent, clamp(vScan + vNear, 0.0, 1.0));
  float alpha = soft * light * (1.5 + vScan * 0.9 + vNear * 0.6) * uOpacity;
  gl_FragColor = vec4(color * alpha, alpha);
}
`

/** Samples the model's surface into a point cloud, normalised to ~2 units tall and centred. */
function usePortraitCloud(url, count) {
  const { scene } = useGLTF(url)
  return useMemo(() => {
    scene.updateMatrixWorld(true)
    let mesh = null
    scene.traverse((o) => {
      if (o.isMesh && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) mesh = o
    })
    if (!mesh) return null

    // World-space copy of the mesh, centred and scaled so any model fits the same frame.
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    const center = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3())
    const scale = 2 / Math.max(size.x, size.y, size.z)
    geometry.translate(-center.x, -center.y, -center.z).scale(scale, scale, scale)
    if (!geometry.attributes.normal) geometry.computeVertexNormals()

    const sampler = new MeshSurfaceSampler({ geometry }).build()
    const positions = new Float32Array(count * 3)
    const normals = new Float32Array(count * 3)
    const rands = new Float32Array(count)
    const p = new Vector3()
    const n = new Vector3()
    for (let i = 0; i < count; i++) {
      sampler.sample(p, n)
      p.toArray(positions, i * 3)
      n.toArray(normals, i * 3)
      rands[i] = Math.random()
    }
    const points = new BufferGeometry()
    points.setAttribute('position', new Float32BufferAttribute(positions, 3))
    points.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    points.setAttribute('aRand', new Float32BufferAttribute(rands, 1))

    const half = new Box3().setFromBufferAttribute(points.attributes.position).getSize(new Vector3()).multiplyScalar(0.5)

    // Snap each label anchor to the closest sampled dot.
    const anchors = {}
    for (const [key, rel] of Object.entries(ANCHORS)) {
      const target = new Vector3(rel[0] * half.x, rel[1] * half.y, rel[2] * half.z)
      let best = 0
      let bestD = Infinity
      for (let i = 0; i < count; i++) {
        const dx = positions[i * 3] - target.x
        const dy = positions[i * 3 + 1] - target.y
        const dz = positions[i * 3 + 2] - target.z
        const dd = dx * dx + dy * dy + dz * dz
        if (dd < bestD) {
          bestD = dd
          best = i
        }
      }
      anchors[key] = new Vector3().fromArray(positions, best * 3)
    }

    return { points, anchors, halfHeight: half.y }
  }, [scene, count])
}

const tmp = new Vector3()

function Portrait({ labelsRef, onReady }) {
  const count = window.innerWidth < 760 ? POINTS.mobile : POINTS.desktop
  const cloud = usePortraitCloud(PORTRAIT_URL, count)
  const group = useRef()
  const material = useRef()
  const { gl, size, camera } = useThree()
  const pointer = useRef(new Vector2())
  const pointerActive = useRef(0)

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSize: { value: POINT_SIZE * 10 },
      uPixelRatio: { value: 1 },
      uScanY: { value: 1 },
      uMouse: { value: new Vector2(10, 10) },
      uAspect: { value: 1 },
      uPushRadius: { value: PUSH.radius },
      uPushStrength: { value: 0 },
      uOpacity: { value: 0 },
      uBase: { value: new Color(COLORS.base) },
      uAccent: { value: new Color(COLORS.accent) },
      uCool: { value: new Color(COLORS.cool) },
    }),
    []
  )

  // The page's labels sit on top of the canvas, so track the cursor on the window.
  useEffect(() => {
    const move = (e) => {
      pointer.current.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1)
      pointerActive.current = 1
    }
    const leave = () => (pointerActive.current = 0)
    window.addEventListener('pointermove', move)
    document.addEventListener('pointerleave', leave)
    return () => {
      window.removeEventListener('pointermove', move)
      document.removeEventListener('pointerleave', leave)
    }
  }, [])

  useEffect(() => {
    if (cloud) onReady?.()
  }, [cloud, onReady])

  useFrame(({ clock }, dt) => {
    if (!cloud || !group.current) return
    const t = clock.elapsedTime
    // Write to the material's own uniforms (R3F may copy the object passed as a prop).
    const u = material.current?.uniforms ?? uniforms
    u.uTime.value = t
    u.uPixelRatio.value = gl.getPixelRatio()
    u.uAspect.value = size.width / size.height
    u.uOpacity.value = MathUtils.damp(u.uOpacity.value, 1, 2, dt) // fade in
    u.uScanY.value = cloud.halfHeight * 1.3 - ((t / SCAN_SECONDS) % 1) * cloud.halfHeight * 2.6
    u.uMouse.value.lerp(pointer.current, 1 - Math.exp(-12 * dt))
    u.uPushStrength.value = MathUtils.damp(u.uPushStrength.value, PUSH.strength * pointerActive.current, 4, dt)

    // Turn toward the cursor, with a slow idle sway so it never looks frozen.
    const g = group.current
    const sway = Math.sin(t * 0.4) * 0.06
    g.rotation.y = MathUtils.damp(g.rotation.y, pointer.current.x * TURN.y * pointerActive.current + sway, 3, dt)
    g.rotation.x = MathUtils.damp(g.rotation.x, -pointer.current.y * TURN.x * pointerActive.current, 3, dt)
    camera.position.x = MathUtils.damp(camera.position.x, -pointer.current.x * PARALLAX * pointerActive.current, 2, dt)
    camera.position.y = MathUtils.damp(camera.position.y, 0.05 - pointer.current.y * PARALLAX * 0.6 * pointerActive.current, 2, dt)
    camera.lookAt(0, 0, 0)

    // Move the DOM labels to their anchors' screen positions.
    const labels = labelsRef?.current
    if (!labels) return
    g.updateMatrixWorld()
    for (const [key, anchor] of Object.entries(cloud.anchors)) {
      const el = labels[key]
      if (!el) continue
      tmp.copy(anchor).applyMatrix4(g.matrixWorld).project(camera)
      el.setAnchor((tmp.x * 0.5 + 0.5) * size.width, (-tmp.y * 0.5 + 0.5) * size.height)
    }
  })

  if (!cloud) return null
  return (
    <group ref={group}>
        <points geometry={cloud.points}>
          <shaderMaterial
            ref={material}
            uniforms={uniforms}
            vertexShader={vertexShader}
            fragmentShader={fragmentShader}
            transparent
            depthWrite={false}
            blending={AdditiveBlending}
          />
        </points>
    </group>
  )
}

/**
 * Point-cloud portrait in a black void. It turns toward the cursor, and dots near the
 * cursor drift away. labelsRef.current[key].setAnchor(x, y) is called every frame with the screen
 * position of each ANCHORS point, so the page can pin its labels to the model.
 */
export default function PointCloudPortrait({ labelsRef, onReady }) {
  return (
    <Canvas className="portrait-canvas" dpr={[1, 2]} camera={{ position: [0, 0.05, 4.4], fov: 35 }}>
      <color attach="background" args={['#000000']} />
      {/* Subtle grid wall behind the portrait */}
      <Grid
        position={[0, 0, GRID.z]}
        rotation-x={Math.PI / 2}
        args={[20, 20]}
        cellSize={GRID.cell}
        cellThickness={0.6}
        cellColor={GRID.color}
        sectionSize={GRID.section}
        sectionThickness={1}
        sectionColor={GRID.sectionColor}
        fadeDistance={GRID.fade}
        fadeStrength={1.5}
        fadeFrom={0}
        infiniteGrid
        // Drawn first so the (additive) dots always sit on top of it.
        renderOrder={-1}
      />
      <Suspense fallback={null}>
        <Portrait labelsRef={labelsRef} onReady={onReady} />
      </Suspense>
    </Canvas>
  )
}

useGLTF.preload(PORTRAIT_URL)
