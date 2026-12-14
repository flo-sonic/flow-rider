import * as THREE from 'three'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import type { RouteMeta } from '../route/RouteStore'
import type { Precipitation as PrecipitationKind } from '../weather/weather'
import { BikeLights, bikeLightLevel } from './BikeLights'
import { Animals, placeHerds } from './Animals'
import { Birds } from './Birds'
import { buildBuildings, disposeBuildings } from './BuildingMesh'
import { type BuildingFile, decodeBuildings, regionAt } from './buildings'
import { Confetti } from './Confetti'
import { buildFinishLine } from './FinishLine'
import { GroundDetail } from './GroundDetail'
import { findBarriers, findHairpins, placePaint, placeSigns, signLanguage } from './roadside'
import { buildRoadside, disposeRoadside } from './RoadsideMesh'
import type { SkylineGrid } from './skyline'
import { buildSkylineMesh, hazeUniforms } from './SkylineMesh'
import type { Lighting } from './lighting'
import { Precipitation } from './Precipitation'
import { RiderAvatar } from './RiderAvatar'
import { buildRoadMesh } from './RoadMesh'
import { Cornering } from './cornering'
import { RoutePath, smoothRoutePoints } from './RoutePath'
import { ScenerySpawner } from './ScenerySpawner'
import { HORIZON_COLOR, SUN_DIRECTION, buildSkyDome } from './SkyDome'
import { Wind } from './sway'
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
const CAMERA_TAU_S = 0.35 // chase camera lags the rider's turns with this time constant
const CAMERA_ROLL = 0.2 // share of the rider's lean the camera banks with
// Share of the road's rise and fall the chase camera follows. Following all of it tilts the view by
// the road's own angle, so a 10 % ramp looked as flat on screen as the valley road; at this share
// the camera stays nearer level and the road ahead visibly climbs (or drops away) in front of it.
const CAMERA_SLOPE_FOLLOW = 0.35
const GHOST_LANE_OFFSET = 0.5 // the ghost rides just left of the rider, so passing it never clips
const GHOST_OPACITY = 0.38
const GHOST_CADENCE = 85
const LIGHTING_TAU_S = 2.5 // sky and light ease to a new time of day / weather over a few seconds
// The far skyline is drawn first, in its own pass with a far clipping plane, then the depth
// buffer is cleared and the near world drawn over it with the usual planes, so depth precision
// near the rider is unchanged.
const SKY_LAYER = 1
const SKY_NEAR = 20
const SKY_FAR = 120_000
const NEAR = 0.1
const FAR = 5000
const BASE_FOG = 0.0021
const FOG_WITH_SKYLINE = 0.65 // with real mountains behind, the near haze can thin out
const HAZE_PER_FOG = 0.006 // far haze per metre, per unit of the near fog's density
// Flyover video: a drone behind and above the rider, facing along where the road heads over
// the next few hundred metres rather than every bend, so it glides through hairpins.
const DRONE_BACK = 55
const DRONE_UP = 42
const DRONE_LOOK_AHEAD = 20
const DRONE_SPAN = 150 // the drone faces from 150 m behind the rider to 150 m ahead
const DRONE_CLEARANCE = 8 // stays at least this far above the ground under it
const DRONE_TAU_S = 0.7
// Sun shadows: the shadow box is centred ahead of the rider, where the camera looks, so the
// shade of trees on the road is there long before the rider reaches it.
const SHADOW_HALF_M = 80
const SHADOW_AHEAD_M = 45
const SHADOW_MAP = 4096
const SUN_DISTANCE = 150
const BIRDS_SUN_ELEVATION = -0.05 // sin of the sun's elevation below which no birds fly (dusk)

export interface WorldFrame {
  distanceM: number
  speedMs: number
  cadence: number
  ghostDistanceM?: number | null // position on the route (within the lap); null/undefined: no ghost
  standing?: boolean // the rider is out of the saddle (from their power and cadence)
  effort?: number // power / FTP: how hard the rider is working
}

/** `size`: render at this fixed size (the flyover video) instead of filling the canvas's parent. */
export interface WorldSceneOptions {
  size?: { width: number; height: number }
}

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
  private lights = new BikeLights()
  private points: RoutePoint[] = []
  private path: RoutePath | null = null
  private cornering: Cornering | null = null
  private camOffset = new THREE.Vector3() // camera position relative to the rider (smoothed)
  private camTarget = new THREE.Vector3() // look-at point relative to the rider (smoothed)
  private camReady = false
  private lastDistanceM = 0
  private pos = new THREE.Vector3()
  private tan = new THREE.Vector3()
  private terrain: TerrainMesh | null = null
  private scenery: ScenerySpawner | null = null
  private road: THREE.Group | null = null
  private roadside: THREE.Group | null = null
  private buildings: THREE.Group | null = null
  private animals: Animals | null = null
  private routePoints: RoutePoint[] = [] // as given: the frame buildings are projected into
  private ground: GroundDetail | null = null
  private resizeObserver: ResizeObserver | null = null
  private frameTimes: number[] = []
  private ambient = new THREE.AmbientLight(0xffffff, 0.2)
  private hemi = new THREE.HemisphereLight(0xcfe3ff, 0x4a5a32, 1.1)
  private sun = new THREE.DirectionalLight(0xfff1dc, 2.6)
  private fog = new THREE.FogExp2(HORIZON_COLOR.getHex(), 0.0021)
  private background = HORIZON_COLOR.clone()
  private lighting: Lighting | null = null // what the scene shows now
  private lightingTarget: Lighting | null = null // what it eases towards
  private precipitation = new Precipitation()
  private confetti = new Confetti()
  private celebrate = false // burst the confetti on the next frame
  private velocity = new THREE.Vector3()
  private skyline: THREE.Mesh | null = null
  private haze = hazeUniforms()
  private ghost: RiderAvatar | null = null
  private ghostLastM: number | null = null
  private ghostCornering: Cornering | null = null
  private wind = new Wind()
  private birds = new Birds()

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: WorldSceneOptions = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(options.size ? 1 : Math.min(window.devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    // No scene.background: a colour background clears the frame on every render call, which
    // would wipe the skyline pass. The frame is cleared to the horizon colour by hand instead.
    this.renderer.autoClear = false
    this.scene.fog = this.fog
    this.sky.layers.set(SKY_LAYER)
    // Sky fill from the hemisphere light; a low ambient keeps shadowed sides from going black.
    this.scene.add(this.ambient, this.hemi)
    // The rider stays at the origin, so a sun aimed at the origin with a small shadow
    // frustum always covers the rider and the scenery around them.
    const sun = this.sun
    sun.position.copy(SUN_DIRECTION).multiplyScalar(SUN_DISTANCE)
    sun.castShadow = true
    sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP)
    const h = SHADOW_HALF_M
    Object.assign(sun.shadow.camera, { left: -h, right: h, top: h, bottom: -h, near: 10, far: 400 })
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.04
    this.rider.group.traverse((o) => (o.castShadow = o.receiveShadow = o instanceof THREE.Mesh))
    this.rider.attach(this.lights.group) // after the shadow flags: the lamps cast none
    for (const light of [this.ambient, this.hemi, sun]) light.layers.enable(SKY_LAYER)
    this.scene.add(sun, sun.target, this.sky, this.world, this.rider.group, this.precipitation.group, this.confetti.group)

    if (!options.size) {
      this.resizeObserver = new ResizeObserver(() => this.resize())
      this.resizeObserver.observe(canvas.parentElement ?? canvas)
    }
    this.resize()
  }

  setRoute(points: RoutePoint[], info: { name?: string } & RouteMeta = {}) {
    this.disposeRoute()
    this.routePoints = points
    // The whole world (road, terrain, scenery, rider line) uses the same rounded geometry.
    this.points = smoothRoutePoints(points)
    this.path = new RoutePath(this.points)
    this.camReady = false
    this.lastDistanceM = 0
    this.cornering = new Cornering(this.path)
    this.cornering.reset(0)
    this.ghostCornering = null
    // Terrain follows the smooth path itself (not the 10 m chords), so it stays under the road.
    const field = new TerrainField(this.path.densify(TERRAIN_STEP_M, ROAD_EXTEND_M))
    this.terrain = new TerrainMesh(field)
    this.scenery = new ScenerySpawner(this.points, field, this.wind)
    this.road = buildRoadMesh(this.path.densify(ROAD_STEP_M, ROAD_EXTEND_M), info.surfaces)
    // Roadside furniture from the route as given (the smoothing keeps distances, so it lines up).
    const lang = signLanguage(points[0].lat, points[0].lon)
    const hairpins = findHairpins(points, info.hairpins)
    this.roadside = buildRoadside(
      this.path,
      findBarriers(points, hairpins, (x, z) => field.heightAt(x, -z)),
      placeSigns(points, hairpins, info.name ?? '', info.subtitle ?? '', lang),
      placePaint(points, lang, Math.round(this.path.length)),
    )
    // Shown and hidden with the roadside chunks near it, and disposed with them.
    this.roadside.add(buildFinishLine(this.path, this.path.length, lang))
    this.ground = new GroundDetail(this.points, field, this.wind)
    this.birds.reset()
    this.world.add(this.terrain.group, this.road, this.scenery.group, this.roadside, this.ground.group, this.birds.group)
    this.placeAnimals(null)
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
  private lanePoint(d: number, lift = 0, lane = RIDER_LANE_OFFSET): THREE.Vector3 {
    this.path!.sample(d, this.pos, this.tan)
    const len = Math.hypot(this.tan.x, this.tan.z) || 1
    // Right of the direction of travel is (-tz, tx).
    return new THREE.Vector3(
      this.pos.x - (this.tan.z / len) * lane,
      this.pos.y + lift,
      this.pos.z + (this.tan.x / len) * lane,
    )
  }

  /**
   * `flyover`: the drone camera of the flyover video, and every frame complete (all the terrain
   * in range built before drawing) however long that takes, instead of a few ms per frame.
   */
  tick(dtMs: number, frame: WorldFrame, mode: 'live' | 'flyover' = 'live') {
    this.frameTimes.push(performance.now())
    while (this.frameTimes.length > 60) this.frameTimes.shift()
    if (!this.points.length) return

    const d = frame.distanceM
    const dt = Math.min(dtMs / 1000, 0.1)
    const riderPos = this.lanePoint(d)
    // Back at the bottom for the next lap: build the terrain there up front, as at the start.
    if (d < this.lastDistanceM - 100) {
      this.terrain?.update(riderPos.x, riderPos.z, 400)
      this.cornering!.reset(d)
    }
    this.lastDistanceM = d
    this.world.position.copy(riderPos).negate()

    // Turn and lean into the corner, eased so a sharp bend at speed never whips the bike round.
    const cornering = this.cornering!
    cornering.step(dt, d, frame.speedMs)
    this.rider.group.position.set(0, 0, 0)
    // Nose up on a climb, down on a descent (-x pitches the bike's +z nose up), wheels on the road.
    this.rider.group.rotation.set(-cornering.pitchAt(d), cornering.heading, 0, 'YXZ')
    // The unclamped step (the engine caps it at 250 ms): clamping would turn the cranks slower than
    // the ridden cadence whenever the frame rate drops below 10 fps.
    this.rider.update(dtMs / 1000, frame.speedMs, frame.cadence, sampleRoute(this.points, d).gradientPercent, cornering.lean, frame.standing, frame.effort)

    if (mode === 'flyover') {
      this.droneCamera(d, riderPos, dt)
    } else {
      // Chase camera: behind the rider on the road, its offset eased so it swings round corners
      // instead of snapping, and banking a little with the rider. Both follow only part of the
      // road's height change (relative to the rider), so the slope shows instead of being levelled out.
      const wantOffset = this.lanePoint(d - CAMERA_BACK).sub(riderPos)
      wantOffset.y = wantOffset.y * CAMERA_SLOPE_FOLLOW + CAMERA_UP
      const wantTarget = this.lanePoint(d + LOOK_AHEAD).sub(riderPos)
      wantTarget.y = wantTarget.y * CAMERA_SLOPE_FOLLOW + 0.9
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
      this.camera.rotateZ(cornering.lean * CAMERA_ROLL)
    }
    this.sky.position.copy(this.camera.position)
    this.sun.target.position.copy(this.heading(d)).multiplyScalar(SHADOW_AHEAD_M)
    this.sun.position.copy(this.lighting?.lightDir ?? SUN_DIRECTION).multiplyScalar(SUN_DISTANCE).add(this.sun.target.position)

    this.updateGhost(dt, frame.ghostDistanceM ?? null, riderPos)
    this.easeLighting(dt)
    this.precipitation.update(dt, this.velocity.copy(this.heading(d)).multiplyScalar(frame.speedMs))
    // Aimed along the road where the rider is now: past the end of the route, that's the next lap's start.
    if (this.celebrate) this.confetti.burst(this.heading(d))
    this.celebrate = false
    this.confetti.update(dt, this.velocity)
    this.wind.update(dt)
    const field = this.terrain?.field
    if (field) this.birds.update(dt, riderPos, this.heading(d), frame.speedMs, (x, z) => field.heightAt(x, z))
    this.animals?.update(dt, riderPos)

    this.terrain?.update(riderPos.x, riderPos.z, mode === 'flyover' ? Infinity : undefined)
    this.scenery?.update(d)
    this.ground?.update(d)
    for (const chunk of [...(this.road?.children ?? []), ...(this.roadside?.children ?? []), ...(this.buildings?.children ?? [])]) {
      const c = chunk.userData.center as THREE.Vector3
      chunk.visible = Math.hypot(c.x - riderPos.x, c.z - riderPos.z) < ROAD_VISIBLE_RADIUS
    }
    this.render()
  }

  private droneCamera(d: number, riderPos: THREE.Vector3, dt: number) {
    const along = this.lanePoint(d + DRONE_SPAN).sub(this.lanePoint(d - DRONE_SPAN)).setY(0)
    if (along.lengthSq() < 1) this.heading(d, along)
    along.normalize()
    const wantOffset = along.clone().multiplyScalar(-DRONE_BACK).setY(DRONE_UP)
    const wantTarget = along.clone().multiplyScalar(DRONE_LOOK_AHEAD)
    // A new lap starts at the bottom again: cut there instead of flying across.
    if (!this.camReady || this.camOffset.distanceTo(wantOffset) > 2 * DRONE_BACK) {
      this.camOffset.copy(wantOffset)
      this.camTarget.copy(wantTarget)
      this.camReady = true
    } else {
      const k = 1 - Math.exp(-dt / DRONE_TAU_S)
      this.camOffset.lerp(wantOffset, k)
      this.camTarget.lerp(wantTarget, k)
    }
    // Rise over a slope instead of flying into it (offsets are relative to the rider).
    const ground = this.terrain?.field.heightAt(riderPos.x + this.camOffset.x, riderPos.z + this.camOffset.z)
    if (ground !== undefined) this.camOffset.y = Math.max(this.camOffset.y, ground + DRONE_CLEARANCE - riderPos.y)
    this.camera.position.copy(this.camOffset)
    this.camera.lookAt(this.camTarget)
  }

  private render() {
    const r = this.renderer
    const cam = this.camera
    r.setClearColor(this.background)
    r.clear()
    cam.layers.set(SKY_LAYER)
    cam.near = SKY_NEAR
    cam.far = SKY_FAR
    cam.updateProjectionMatrix()
    r.shadowMap.autoUpdate = false
    r.render(this.scene, cam)
    r.clearDepth()
    cam.layers.set(0)
    cam.near = NEAR
    cam.far = FAR
    cam.updateProjectionMatrix()
    r.shadowMap.needsUpdate = true
    r.render(this.scene, cam)
  }

  /** The real buildings along the route (preset routes), once they have loaded. */
  setBuildings(file: BuildingFile) {
    const field = this.terrain?.field
    if (!field || !this.routePoints.length) return
    this.removeBuildings()
    const mid = this.routePoints[Math.floor(this.routePoints.length / 2)]
    const built = buildBuildings(decodeBuildings(file, this.routePoints), field, regionAt(mid.lat, mid.lon))
    this.buildings = built.group
    this.world.add(built.group)
    const blocked = (x: number, z: number, margin: number) => built.index.blocked(x, z, margin)
    this.scenery?.setBuildings(blocked)
    this.ground?.setBuildings(blocked)
    this.placeAnimals(blocked)
  }

  /** Herds in the meadows along the route, clear of the buildings once they're known. */
  private placeAnimals(blocked: ((x: number, z: number, margin: number) => boolean) | null) {
    this.removeAnimals()
    const field = this.terrain?.field
    if (!field || !this.path) return
    const mid = this.routePoints[Math.floor(this.routePoints.length / 2)]
    const seed = Math.round(this.path.length)
    this.animals = new Animals(placeHerds(this.points, field, regionAt(mid.lat, mid.lon), blocked, seed), field, seed)
    this.world.add(this.animals.group)
  }

  private removeAnimals() {
    if (!this.animals) return
    this.world.remove(this.animals.group)
    this.animals.dispose()
    this.animals = null
  }

  private removeBuildings() {
    if (!this.buildings) return
    this.world.remove(this.buildings)
    disposeBuildings(this.buildings)
    this.buildings = null
  }

  /** Real far terrain (35 km past the route), once it has loaded. */
  setSkyline(grid: SkylineGrid, route: RoutePoint[]) {
    this.removeSkyline()
    this.skyline = buildSkylineMesh(grid, route, this.haze)
    this.skyline.layers.set(SKY_LAYER)
    this.world.add(this.skyline)
    this.applyFog()
  }

  private removeSkyline() {
    if (!this.skyline) return
    this.world.remove(this.skyline)
    this.skyline.geometry.dispose()
    ;(this.skyline.material as THREE.Material).dispose()
    this.skyline = null
    this.applyFog()
  }

  private applyFog() {
    const density = (this.lighting?.fogDensity ?? BASE_FOG) * (this.skyline ? FOG_WITH_SKYLINE : 1)
    this.fog.density = density
    this.haze.hazeDensity.value = density * HAZE_PER_FOG
    this.haze.hazeColor.value.copy(this.fog.color)
  }

  /** Shows or removes the translucent ghost rider. */
  setGhost(on: boolean) {
    if (on === !!this.ghost) return
    if (!on) {
      this.scene.remove(this.ghost!.group)
      this.ghost!.dispose()
      this.ghost = null
      return
    }
    const ghost = new RiderAvatar()
    ghost.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Line)) return
      o.castShadow = o.receiveShadow = false
      o.renderOrder = 1 // after the opaque world, so it blends over the road
      for (const m of [o.material].flat() as THREE.Material[]) {
        m.transparent = true
        m.opacity = GHOST_OPACITY
        m.depthWrite = false
        if (m instanceof THREE.MeshStandardMaterial) m.emissive.set(0x3d7cff).multiplyScalar(0.35)
      }
    })
    ghost.group.visible = false
    this.ghost = ghost
    this.ghostLastM = null
    this.scene.add(ghost.group)
  }

  private updateGhost(dt: number, d: number | null, riderPos: THREE.Vector3) {
    const ghost = this.ghost
    if (!ghost) return
    ghost.group.visible = d !== null
    if (d === null) return
    const speed = this.ghostLastM !== null && dt > 0 && d >= this.ghostLastM ? (d - this.ghostLastM) / dt : 0
    // Turns, leans and pitches like the rider; put straight on the road when it appears or starts a new lap.
    if (!this.ghostCornering || this.ghostLastM === null || Math.abs(d - this.ghostLastM) > 100) {
      this.ghostCornering = new Cornering(this.path!)
      this.ghostCornering.reset(d)
    }
    this.ghostLastM = d
    const cornering = this.ghostCornering
    cornering.step(dt, d, speed)
    ghost.group.position.copy(this.lanePoint(d, 0, GHOST_LANE_OFFSET)).sub(riderPos)
    ghost.group.rotation.set(-cornering.pitchAt(d), cornering.heading, 0, 'YXZ')
    ghost.update(dt, speed, speed > 0.5 ? GHOST_CADENCE : 0, sampleRoute(this.points, d).gradientPercent, cornering.lean)
  }

  /** Sky, sun and fog for the time of day and weather; eased in over a few seconds. */
  setLighting(target: Lighting) {
    this.lightingTarget = target
    if (!this.lighting) {
      this.lighting = {
        ...target,
        skyTop: target.skyTop.clone(), skyHorizon: target.skyHorizon.clone(), skyBottom: target.skyBottom.clone(),
        skyDir: target.skyDir.clone(), lightDir: target.lightDir.clone(), lightColor: target.lightColor.clone(),
        hemiSky: target.hemiSky.clone(), hemiGround: target.hemiGround.clone(),
      }
      this.applyLighting()
    }
  }

  /** Confetti for crossing the finish line. */
  celebrateFinish() {
    this.celebrate = true
  }

  setPrecipitation(kind: PrecipitationKind, mmH: number) {
    this.precipitation.set(kind, mmH)
  }

  /** The wind the trees and grass bend in; null: a light breeze. */
  setWind(wind: { windSpeedMs: number; windFromDeg: number } | null) {
    if (wind) this.wind.set(wind.windSpeedMs, wind.windFromDeg)
    else this.wind.clear()
  }

  private easeLighting(dt: number) {
    const cur = this.lighting
    const to = this.lightingTarget
    if (!cur || !to) return
    const k = 1 - Math.exp(-dt / LIGHTING_TAU_S)
    for (const key of ['skyTop', 'skyHorizon', 'skyBottom', 'lightColor', 'hemiSky', 'hemiGround'] as const) cur[key].lerp(to[key], k)
    for (const key of ['skyDir', 'lightDir'] as const) cur[key].lerp(to[key], k).normalize()
    for (const key of ['sunGlow', 'lightIntensity', 'hemiIntensity', 'ambient', 'fogDensity', 'exposure'] as const) cur[key] += (to[key] - cur[key]) * k
    this.applyLighting()
  }

  private applyLighting() {
    const l = this.lighting!
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms
    ;(u.top.value as THREE.Color).copy(l.skyTop)
    ;(u.horizon.value as THREE.Color).copy(l.skyHorizon)
    ;(u.bottom.value as THREE.Color).copy(l.skyBottom)
    ;(u.sunDir.value as THREE.Vector3).copy(l.skyDir)
    u.glow.value = l.sunGlow
    this.background.copy(l.skyHorizon)
    this.fog.color.copy(l.skyHorizon)
    this.applyFog()
    this.sun.position.copy(l.lightDir).multiplyScalar(SUN_DISTANCE).add(this.sun.target.position)
    this.sun.color.copy(l.lightColor)
    this.sun.intensity = l.lightIntensity
    this.hemi.color.copy(l.hemiSky)
    this.hemi.groundColor.copy(l.hemiGround)
    this.hemi.intensity = l.hemiIntensity
    this.ambient.intensity = l.ambient
    this.renderer.toneMappingExposure = l.exposure
    this.lights.setLevel(bikeLightLevel(THREE.MathUtils.radToDeg(Math.asin(l.skyDir.y))))
    this.birds.setDaylight(l.skyDir.y > BIRDS_SUN_ELEVATION)
  }

  get fps(): number {
    const t = this.frameTimes
    return t.length > 1 ? ((t.length - 1) * 1000) / (t[t.length - 1] - t[0]) : 0
  }

  resize() {
    const el = this.canvas.parentElement ?? this.canvas
    const w = this.options.size?.width ?? (el.clientWidth || 1)
    const h = this.options.size?.height ?? (el.clientHeight || 1)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private disposeRoute() {
    this.removeSkyline()
    this.removeBuildings()
    this.removeAnimals()
    this.path = null
    this.terrain?.dispose()
    this.scenery?.dispose()
    this.ground?.dispose()
    this.ground = null
    if (this.roadside) disposeRoadside(this.roadside)
    this.roadside = null
    this.road?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) { // the road has one per surface
          m.map?.dispose()
          m.bumpMap?.dispose()
          m.dispose()
        }
      }
    })
    this.world.clear()
  }

  dispose() {
    this.resizeObserver?.disconnect()
    this.disposeRoute()
    this.setGhost(false)
    this.precipitation.dispose()
    this.confetti.dispose()
    this.birds.dispose()
    this.lights.dispose()
    this.rider.dispose()
    this.sky.geometry.dispose()
    ;(this.sky.material as THREE.Material).dispose()
    this.renderer.dispose()
  }
}
