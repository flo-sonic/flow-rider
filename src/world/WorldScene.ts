import * as THREE from 'three'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import { RiderAvatar } from './RiderAvatar'
import { buildRoadMesh } from './RoadMesh'
import { ScenerySpawner } from './ScenerySpawner'
import { HORIZON_COLOR, SUN_DIRECTION, buildSkyDome } from './SkyDome'
import { TerrainField, TerrainMesh } from './TerrainMesh'

// Third-person follow camera, in metres relative to the rider.
const CAMERA_BACK = 4.5
const CAMERA_UP = 2.0
const LOOK_AHEAD = 10
const RIDER_LANE_OFFSET = 1.4 // keep right
const ROAD_VISIBLE_RADIUS = 600 // road chunk centres; terrain streams to 700 m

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

    this.scene.background = HORIZON_COLOR
    this.scene.fog = new THREE.FogExp2(HORIZON_COLOR, 0.0021)
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.4))
    this.scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x55683a, 0.5))
    const sun = new THREE.DirectionalLight(0xfff1dc, 1.0 * Math.PI * 0.6)
    sun.position.copy(SUN_DIRECTION).multiplyScalar(100)
    this.scene.add(sun, this.sky, this.world, this.rider.group)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas.parentElement ?? canvas)
    this.resize()
  }

  setRoute(points: RoutePoint[]) {
    this.disposeRoute()
    this.points = points
    const field = new TerrainField(points)
    this.terrain = new TerrainMesh(field)
    this.scenery = new ScenerySpawner(points, field)
    this.road = buildRoadMesh(points)
    this.world.add(this.terrain.group, this.road, this.scenery.group)
    // Build the tiles around the start up front so the first frame is complete.
    const start = points[0]
    this.terrain.update(start.x, -start.z, 400) // ms budget
  }

  /** Position (three.js coords) on the route at distance d, shifted into the rider's lane. */
  private lanePoint(d: number, lift = 0): THREE.Vector3 {
    const before = Math.min(0, d) // before the start line (camera at d=0): extend the first segment
    const s = sampleRoute(this.points, d)
    const a = sampleRoute(this.points, Math.max(0, d - 3))
    const b = sampleRoute(this.points, Math.max(0, d) + 3)
    const fx = b.x - a.x
    const fz = -(b.z - a.z)
    const len = Math.hypot(fx, fz) || 1
    return new THREE.Vector3(
      s.x + (-fz / len) * RIDER_LANE_OFFSET + (fx / len) * before,
      s.elevationM + lift,
      -s.z + (fx / len) * RIDER_LANE_OFFSET + (fz / len) * before,
    )
  }

  tick(dtMs: number, frame: WorldFrame) {
    this.frameTimes.push(performance.now())
    while (this.frameTimes.length > 60) this.frameTimes.shift()
    if (!this.points.length) return

    const d = frame.distanceM
    const riderPos = this.lanePoint(d)
    this.world.position.copy(riderPos).negate()

    this.rider.group.position.set(0, 0, 0)
    this.rider.group.lookAt(this.lanePoint(d + 3).sub(riderPos).setY(0))
    this.rider.update(dtMs / 1000, frame.speedMs, frame.cadence)

    this.camera.position.copy(this.lanePoint(d - CAMERA_BACK, CAMERA_UP)).sub(riderPos)
    this.camera.lookAt(this.lanePoint(d + LOOK_AHEAD, 0.9).sub(riderPos))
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
