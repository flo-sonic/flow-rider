import * as THREE from 'three'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import { RiderAvatar } from './RiderAvatar'
import { buildRoadMesh } from './RoadMesh'
import { RoutePath, smoothRoutePoints } from './RoutePath'
import { ScenerySpawner } from './ScenerySpawner'
import { HORIZON_COLOR, SUN_DIRECTION, buildSkyDome } from './SkyDome'
import { TerrainField, TerrainMesh } from './TerrainMesh'

// Third-person follow camera, in metres relative to the rider.
const CAMERA_BACK = 4.5
const CAMERA_UP = 2.0
const LOOK_AHEAD = 10
const RIDER_LANE_OFFSET = 1.4 // keep right
const ROAD_VISIBLE_RADIUS = 600 // road chunk centres; terrain streams to 700 m
const ROAD_STEP_M = 2.5 // road mesh resolution along the smooth path
const TERRAIN_STEP_M = 5 // resolution of the path the terrain is shaped around
const ROAD_EXTEND_M = 100 // road continues this far before the start and past the finish
const CURVATURE_WINDOW_M = 3 // heading difference over ±3 m gives the curvature for the lean
const MAX_LEAN = 0.6 // rad (~35°)
const LEAN_TAU_S = 0.3 // lean follows the corner with this time constant
const CAMERA_TAU_S = 0.35 // chase camera lags the rider's turns with this time constant
const CAMERA_ROLL = 0.2 // share of the rider's lean the camera banks with
const G = 9.81

export interface WorldFrame { distanceM: number; speedMs: number; cadence: number }

/**
 * Three.js scene. The rider stays at the origin and the world group is translated
 * backwards each tick, which keeps float32 precision high on long routes.
 */
export class WorldScene {
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000)
  private world = new THREE.Group()
  private sky = buildSkyDome()
  private rider = new RiderAvatar()
  private points: RoutePoint[] = []
  private path: RoutePath | null = null
  private lean = 0
  private camOffset = new THREE.Vector3() // camera position relative to the rider (smoothed)
  private camTarget = new THREE.Vector3() // look-at point relative to the rider (smoothed)
  private camReady = false
  private lastDistanceM = 0
  private pos = new THREE.Vector3()
  private tan = new THREE.Vector3()
  private terrain: TerrainMesh | null = null
  private scenery: ScenerySpawner | null = null
  private road: THREE.Group | null = null
  private resizeObserver: ResizeObserver
  private frameTimes: number[] = []

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.scene.background = HORIZON_COLOR
    this.scene.fog = new THREE.FogExp2(HORIZON_COLOR, 0.0021)
    // Sky fill from the hemisphere light; a low ambient keeps shadowed sides from going black.
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.2))
    this.scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x4a5a32, 1.1))
    // The rider stays at the origin, so a fixed sun aimed at the origin with a small shadow
    // frustum always covers the rider and the scenery around them.
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.6)
    sun.position.copy(SUN_DIRECTION).multiplyScalar(150)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 400 })
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.04
    this.rider.group.traverse((o) => (o.castShadow = o.receiveShadow = o instanceof THREE.Mesh))
    this.scene.add(sun, this.sky, this.world, this.rider.group)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas.parentElement ?? canvas)
    this.resize()
  }

  setRoute(points: RoutePoint[]) {
    this.disposeRoute()
    // The whole world (road, terrain, scenery, rider line) uses the same rounded geometry.
    this.points = smoothRoutePoints(points)
    this.path = new RoutePath(this.points)
    this.camReady = false
    this.lastDistanceM = 0
    this.lean = 0
    // Terrain follows the smooth path itself (not the 10 m chords), so it stays under the road.
    const field = new TerrainField(this.path.densify(TERRAIN_STEP_M, ROAD_EXTEND_M))
    this.terrain = new TerrainMesh(field)
    this.scenery = new ScenerySpawner(this.points, field)
    this.road = buildRoadMesh(this.path.densify(ROAD_STEP_M, ROAD_EXTEND_M))
    this.world.add(this.terrain.group, this.road, this.scenery.group)
    // Build the tiles around the start up front so the first frame is complete.
    const start = this.points[0]
    this.terrain.update(start.x, -start.z, 400) // ms budget
  }

  /** Horizontal unit heading (three.js coords) of the smooth path at distance d. */
  private heading(d: number, out = new THREE.Vector3()): THREE.Vector3 {
    this.path!.sample(d, this.pos, out)
    return out.setY(0).normalize()
  }

  /** Position (three.js coords) on the smooth path at distance d, shifted into the rider's lane. */
  private lanePoint(d: number, lift = 0): THREE.Vector3 {
    this.path!.sample(d, this.pos, this.tan)
    const len = Math.hypot(this.tan.x, this.tan.z) || 1
    // Right of the direction of travel is (-tz, tx).
    return new THREE.Vector3(
      this.pos.x - (this.tan.z / len) * RIDER_LANE_OFFSET,
      this.pos.y + lift,
      this.pos.z + (this.tan.x / len) * RIDER_LANE_OFFSET,
    )
  }

  /** Signed curvature (1/m) of the path at d; positive when it turns to the rider's left. */
  private curvature(d: number): number {
    const h = CURVATURE_WINDOW_M
    const a = this.heading(d - h)
    const b = this.heading(d + h)
    const f = this.heading(d)
    // Left of the direction of travel is up × forward = (fz, 0, -fx).
    return ((b.x - a.x) * f.z - (b.z - a.z) * f.x) / (2 * h)
  }

  tick(dtMs: number, frame: WorldFrame) {
    this.frameTimes.push(performance.now())
    while (this.frameTimes.length > 60) this.frameTimes.shift()
    if (!this.points.length) return

    const d = frame.distanceM
    const dt = Math.min(dtMs / 1000, 0.1)
    const riderPos = this.lanePoint(d)
    // Back at the bottom for the next lap: build the terrain there up front, as at the start.
    if (d < this.lastDistanceM - 100) this.terrain?.update(riderPos.x, riderPos.z, 400)
    this.lastDistanceM = d
    this.world.position.copy(riderPos).negate()

    // Face along the smooth path and lean into the corner: tan(lean) = v² · curvature / g.
    this.rider.group.position.set(0, 0, 0)
    this.rider.group.lookAt(this.heading(d))
    const targetLean = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, Math.atan((frame.speedMs ** 2 * this.curvature(d)) / G)))
    this.lean += (targetLean - this.lean) * (1 - Math.exp(-dt / LEAN_TAU_S))
    this.rider.update(dt, frame.speedMs, frame.cadence, sampleRoute(this.points, d).gradientPercent, this.lean)

    // Chase camera: behind the rider on the road, its offset eased so it swings round corners
    // instead of snapping, and banking a little with the rider.
    const wantOffset = this.lanePoint(d - CAMERA_BACK, CAMERA_UP).sub(riderPos)
    const wantTarget = this.lanePoint(d + LOOK_AHEAD, 0.9).sub(riderPos)
    if (!this.camReady || this.camOffset.distanceTo(wantOffset) > 10) {
      this.camOffset.copy(wantOffset)
      this.camTarget.copy(wantTarget)
      this.camReady = true
    } else {
      const k = 1 - Math.exp(-dt / CAMERA_TAU_S)
      this.camOffset.lerp(wantOffset, k)
      this.camTarget.lerp(wantTarget, k)
    }
    this.camera.position.copy(this.camOffset)
    this.camera.lookAt(this.camTarget)
    this.camera.rotateZ(this.lean * CAMERA_ROLL)
    this.sky.position.copy(this.camera.position)

    this.terrain?.update(riderPos.x, riderPos.z)
    this.scenery?.update(d)
    for (const chunk of this.road?.children ?? []) {
      const c = chunk.userData.center as THREE.Vector3
      chunk.visible = Math.hypot(c.x - riderPos.x, c.z - riderPos.z) < ROAD_VISIBLE_RADIUS
    }
    this.renderer.render(this.scene, this.camera)
  }

  get fps(): number {
    const t = this.frameTimes
    return t.length > 1 ? ((t.length - 1) * 1000) / (t[t.length - 1] - t[0]) : 0
  }

  resize() {
    const el = this.canvas.parentElement ?? this.canvas
    const w = el.clientWidth || 1
    const h = el.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private disposeRoute() {
    this.path = null
    this.terrain?.dispose()
    this.scenery?.dispose()
    this.road?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        const m = o.material as THREE.MeshStandardMaterial
        m.map?.dispose()
        m.dispose()
      }
    })
    this.world.clear()
  }

  dispose() {
    this.resizeObserver.disconnect()
    this.disposeRoute()
    this.rider.dispose()
    this.sky.geometry.dispose()
    ;(this.sky.material as THREE.Material).dispose()
    this.renderer.dispose()
  }
}
