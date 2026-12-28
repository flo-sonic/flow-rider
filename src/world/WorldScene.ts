import { fitVenueHeight, banking, trackEntry } from './venues/layout'
import { Venue } from './venues/structure'
import { buildCrossing, buildTurbines } from './venues/crossing'
import { buildVelodrome } from './venues/velodrome'
import { RouteFurniture } from './RouteFurniture'
import { RideResolution } from './environment/Resolution'
import { riderEnvironment } from './riderEnvironment'
import * as THREE from 'three'
import { type RoutePoint, routeProjection, sampleRoute } from '../route/RouteBuilder'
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
import { Vineyards } from './Vineyards'
import { findBarriers, findHairpins, placePaint, placeSigns, signLanguage } from './roadside'
import { buildRoadside, disposeRoadside } from './RoadsideMesh'
import type { SkylineGrid } from './skyline'
import { buildSkylineMesh, hazeUniforms } from './SkylineMesh'
import type { Lighting } from './lighting'
import { Precipitation } from './Precipitation'
import { RiderAvatar } from './RiderAvatar'
import { buildRoadMesh, ROAD_HALF_WIDTH } from './RoadMesh'
import { Cornering, keepInView, swingToward } from './cornering'
import { LanePacing } from './lanePacing'
import { ROAD_STEP_M, roundRoadBends } from './roadBends'
import { RoutePath, smoothRoutePoints } from './RoutePath'
import { DAYLIGHT_EXPOSURE, FOREST_HALF_M, FOREST_AHEAD_M, RIDE_HALF_M, RIDE_AHEAD_M, RIDE_SHADOW_SIZE } from './forestLighting'
import { Forest } from './Forest'
import { ScenerySpawner } from './ScenerySpawner'
import { HORIZON_COLOR, SUN_DIRECTION, buildSkyDome, setClouds } from './SkyDome'
import { Wind } from './sway'
import { filterShadows } from './alpineMaterials'
import type { Landscape } from './Landscape'
import { TerrainField, TerrainMesh } from './TerrainMesh'

// Third-person follow camera, in metres relative to the rider.
const CAMERA_BACK = 4.5
const CAMERA_UP = 2.0
const LOOK_AHEAD = 10
const RIDER_LANE_OFFSET = 1.4 // keep right
const ROAD_VISIBLE_RADIUS = 600 // road chunk centres; terrain streams to 700 m
const RESTART_APPROACH_M = 1000
const RESTART_SEPARATION_M = RESTART_APPROACH_M + 2300 // two terrain load radii
const TERRAIN_STEP_M = 5 // resolution of the path the terrain is shaped around
const ROAD_EXTEND_M = 100 // road continues this far before the start and past the finish
const CAMERA_TAU_S = 0.35 // chase camera lags the rider's turns with this time constant
const CAMERA_ROLL = 0.2 // share of the rider's lean the camera banks with
const CAMERA_MAX_OFF_AXIS = THREE.MathUtils.degToRad(20) // the rider stays this close to the centre of the view
// Share of the road's rise and fall the chase camera follows. Following all of it tilts the view by
// the road's own angle, so a 10 % ramp looked as flat on screen as the valley road; at this share
// the camera stays nearer level and the road ahead visibly climbs (or drops away) in front of it.
const CAMERA_SLOPE_FOLLOW = 0.35
const GHOST_LANE_OFFSET = 0.5 // the ghost rides just left of the rider, so passing it never clips
const GHOST_OPACITY = 0.38
const GHOST_CADENCE = 85
const LIGHTING_TAU_S = 2.5 // sky and light ease to a new time of day / weather over a few seconds
// For routes without a mapped landscape, the far skyline is drawn first, in its own pass with a far clipping plane, then the depth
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
const MAPPED_FOG = 0.27 // clear air near the rider on mapped routes; distance comes from the haze
const MAPPED_HAZE_PER_FOG = 0.29 // about 6 km per e-fold of the remaining haze in clear weather
const MAPPED_TILE_EDGE_M = 700 // where the skyline takes over from local terrain tiles
// Ground fog on the flagship routes: about 300 m to a blank wall, where rain keeps over a kilometre.
const MAPPED_MIST = 0.0045
// Night on the flagship routes: the moon lights the road, not the whole valley, so the fill light
// that keeps day shadows open drops with the sky and the painted crowns take the moon's colour.
const NIGHT_AMBIENT = 0.25
const NIGHT_HEMI = 0.65
const NIGHT_MOON = 0.8
const NIGHT_CANOPY = new THREE.Color(0.62, 0.72, 1)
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

/** What WorldScene.prepare is doing, for a loading screen. */
export type PrepareStep = 'mountains' | 'villages' | 'terrain' | 'forest' | 'shaders'

/** `size`: render at this fixed size (the flyover video) instead of filling the canvas's parent. */
export interface WorldSceneOptions {
  /** Fixed live resolution for comparisons. Exports always use their exact size. */
  scale?: number | 'native'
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
  private weatherField = false
  private canopyTint = new THREE.Color()
  private rider = new RiderAvatar()
  private riderProbe?: THREE.WebGLRenderTarget
  private lights = new BikeLights()
  private points: RoutePoint[] = []
  private path: RoutePath | null = null
  private cornering: Cornering | null = null
  private pacing: LanePacing | null = null // where on the path to draw a rider at a route distance
  private camOffset = new THREE.Vector3() // camera position relative to the rider (smoothed)
  private lookAt = new THREE.Vector3() // where the chase camera looks this frame, the rider kept in view
  private camTarget = new THREE.Vector3() // look-at point relative to the rider (smoothed)
  private camReady = false
  private lastDistanceM = 0
  private pos = new THREE.Vector3()
  private tan = new THREE.Vector3()
  private terrain: TerrainMesh | null = null
  private restartStart?: THREE.Vector3
  private scenery: ScenerySpawner | Forest | null = null
  private road: THREE.Group | null = null
  private furniture?: RouteFurniture
  private venue?: Venue
  private roadside: THREE.Group | null = null
  private buildings: THREE.Group | null = null
  private structureDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  private animals: Animals | null = null
  private routePoints: RoutePoint[] = [] // as given: the frame buildings are projected into
  private ground: GroundDetail | null = null
  private vines: Vineyards | null = null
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
  private skyline: THREE.Mesh | THREE.Group | null = null
  private haze = hazeUniforms()
  private ghost: RiderAvatar | null = null
  private ghostLastM: number | null = null
  private ghostCornering: Cornering | null = null
  private shadowAhead = SHADOW_AHEAD_M
  private adaptive = false
  private resolution?: RideResolution
  private resizingUntil = 0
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
    sun.shadow.mapSize.setScalar(SHADOW_MAP)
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

  setRoute(points: RoutePoint[], info: { name?: string } & RouteMeta = {}, landscape?: Landscape, startM = 0) {
    this.disposeRoute()
    const mapped = landscape?.environment.features.vegetation
    this.adaptive = !!landscape?.scenery?.features.resolution && !this.options.size && this.options.scale == null
    this.resize()
    const compact = mapped && landscape.scenery?.features.streaming
    const h = compact ? RIDE_HALF_M : mapped ? FOREST_HALF_M : SHADOW_HALF_M
    this.shadowAhead = compact ? RIDE_AHEAD_M : mapped ? FOREST_AHEAD_M : SHADOW_AHEAD_M
    const size = compact ? RIDE_SHADOW_SIZE : SHADOW_MAP
    const shadow = this.sun.shadow
    if (size !== shadow.mapSize.x) {
      // Three creates the target only on the next render with a null map.
      shadow.map?.dispose()
      shadow.map = null
      shadow.mapSize.setScalar(size)
    }
    const camera = this.sun.shadow.camera
    Object.assign(camera, { left: -h, right: h, top: h, bottom: -h, near: 10, far: 400 })
    camera.updateProjectionMatrix()
    this.renderer.toneMappingExposure = 1.05 * (mapped ? DAYLIGHT_EXPOSURE : 1)
    this.weatherField = !!landscape?.enhancedLighting
    setClouds(this.sky, !!landscape?.environment.features.atmosphere, this.weatherField, landscape?.detailed)
    if (!this.lighting) {
      this.hemi.intensity = landscape?.environment.features.atmosphere ? 1.52 : 1.1
      this.ambient.intensity = landscape?.environment.features.atmosphere ? 0.32 : 0.2
      this.sun.intensity = landscape?.environment.features.atmosphere ? 3.2 : 2.6
      if (this.weatherField) {
        this.hemi.intensity = 1.72
        this.sun.intensity = 2.95
      }
      this.sun.color.setHex(landscape?.environment.features.atmosphere ? 0xffebcc : 0xfff1dc)
    }
    this.routePoints = points
    // The whole world (road, terrain, scenery, rider line) uses the same rounded geometry.
    this.points = roundRoadBends(new RoutePath(smoothRoutePoints(points)))
    const features = landscape?.scenery?.features
    fitVenueHeight(this.points, features)
    this.path = new RoutePath(this.points)
    this.camReady = false
    this.lastDistanceM = startM
    // Terrain follows the smooth path itself (not the 10 m chords), so it stays under the road.
    const field = new TerrainField(this.path.densify(TERRAIN_STEP_M, ROAD_EXTEND_M), landscape)
    if (features?.crossing || features?.turbines || features?.velodrome) {
      this.venue = new Venue()
      if (features.crossing) buildCrossing(this.venue, this.path)
      if (features.turbines) buildTurbines(this.venue, points, field)
      if (features.velodrome) buildVelodrome(this.venue, this.path, field)
    }
    this.terrain = new TerrainMesh(field)
    // After the terrain: the rider's lane narrows with the landscape's road.
    this.pacing = new LanePacing((p, out) => out.copy(this.lanePoint(p)), this.path.length)
    if (landscape?.scenery?.features.streaming) {
      const start = this.lanePoint(this.pacing.at(0))
      const end = this.lanePoint(this.pacing.at(this.path.length))
      if (Math.hypot(start.x - end.x, start.z - end.z) > RESTART_SEPARATION_M) this.restartStart = start
    }
    this.cornering = new Cornering(this.path)
    this.cornering.reset(this.pacing.at(startM))
    this.ghostCornering = null
    this.scenery = landscape?.environment.features.vegetation ? new Forest(this.points, field, landscape, this.wind) : new ScenerySpawner(this.points, field, this.wind)
    if (this.scenery instanceof Forest) this.scenery.applyTextures()
    const road = this.path.densify(ROAD_STEP_M, ROAD_EXTEND_M)
    this.road = buildRoadMesh(features?.velodrome ? road.filter(p => p.distanceFromStartM <= trackEntry) : road, info.surfaces, 1, landscape?.environment.features.road ? field : undefined)
    // Roadside furniture from the route as given (the smoothing keeps distances, so it lines up).
    const lang = signLanguage(points[0].lat, points[0].lon)
    const hairpins = findHairpins(points, info.hairpins)
    const barriers = findBarriers(points, hairpins, (x, z) => field.heightAt(x, -z))
    const signs = placeSigns(points, landscape && !info.hairpins ? hairpins.map(h => ({ ...h, number: 0 })) : hairpins,
      info.name ?? '', info.subtitle ?? '', lang, landscape?.hairpinLabel)
    if (landscape?.scenery?.features.furniture || landscape?.scenery?.features.circuit) {
      this.furniture = new RouteFurniture(this.path, field, points, signs, barriers)
      this.world.add(this.furniture.group)
    }
    this.roadside = buildRoadside(
      this.path, barriers, signs,
      placePaint(points, lang, Math.round(this.path.length)),
      landscape?.environment.features.road ? field : undefined, this.furniture?.reserved,
    )
    // Shown and hidden with the roadside chunks near it, and disposed with them.
    if (this.venue) this.roadside.add(...this.venue.chunks)
    this.roadside.add(buildFinishLine(this.path, this.path.length, lang, features?.velodrome))
    this.ground = new GroundDetail(this.points, field, this.wind)
    const parcels = landscape?.parcels
    if (parcels?.list.some(p => p.kind === 'vineyard')) {
      this.vines = new Vineyards(this.points, field, parcels)
      this.world.add(this.vines.group)
    }
    this.birds.reset()
    this.world.add(this.terrain.group, this.road, this.scenery.group, this.roadside, this.ground.group, this.birds.group)
    if (landscape) {
      this.useStructureDepth(this.roadside)
      // Draw the horizon after opaque terrain so early depth testing rejects hidden
      // mountain and sky fragments. Transparent weather/ghosts still render last.
      this.sky.layers.set(0)
      this.sky.renderOrder = 20
      const seen = new Set<THREE.Material>()
      this.world.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return
        for (const mat of [o.material].flat()) {
          if (!seen.has(mat) && o.receiveShadow) {
            filterShadows(mat)
            seen.add(mat)
          }
        }
      })
      // Rails and painted messages may first appear kilometres into a ride.
      // Compile those variants with the ride lights before starting the clock.
      this.renderer.compile(this.roadside, this.camera, this.scene)
    } else {
      this.sky.layers.set(SKY_LAYER)
      this.sky.renderOrder = -1
    }
    if (!this.riderProbe) {
      this.riderProbe = riderEnvironment(this.renderer)
      this.rider.setEnvironment(this.riderProbe.texture)
    }
    if (this.lighting) this.applyLighting()
    else this.applyFog()
    if (this.venue) {
      this.scenery.setBuildings(this.venue.blocked, [])
      this.ground.setBuildings(this.venue.blocked)
      this.vines?.setBuildings(this.venue.blocked)
    }
    this.placeAnimals(this.venue?.blocked ?? null)
    // Build the tiles around the start up front so the first frame is complete.
    const start = this.lanePoint(this.pacing!.at(startM))
    this.terrain.update(start.x, start.z, 400) // ms budget
  }

  /**
   * Everything the first view needs, built before the ride starts so nothing appears after it:
   * the far mountains and the villages (once loaded), every terrain tile in reach of the start,
   * the forest and ground detail around it, and the shaders. Work runs in short slices between
   * frames so a loading screen stays live; `progress` gets a step name and a fraction (0–1).
   */
  private disposed = false
  private compilation?: Promise<unknown>

  async prepare(startM: number, loads: { skyline?: Promise<SkylineGrid | null>; buildings?: Promise<BuildingFile | null> },
    progress: (step: PrepareStep, done: number) => void = () => {}) {
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const alive = () => !this.disposed && this.points.length > 0
    progress('mountains', 0)
    const grid = await loads.skyline?.catch(() => null)
    await frame()
    if (!alive()) return
    if (grid) this.setSkyline(grid, this.routePoints)
    progress('villages', 0.1)
    const file = await loads.buildings?.catch(() => null)
    await frame()
    if (!alive()) return
    if (file) this.setBuildings(file)
    else if (this.furniture) this.setBuildings({ source: 'empty', buildings: [] })
    // Terrain: all tiles within reach of the start, nearest first, ~40 ms per frame.
    const start = this.lanePoint(this.pacing!.at(startM))
    const total = Math.max(1, this.terrain?.remaining(start.x, start.z) ?? 0)
    for (;;) {
      const left = this.terrain?.remaining(start.x, start.z) ?? 0
      progress('terrain', 0.3 + 0.55 * (1 - left / total))
      if (!left) break
      await frame()
      if (!alive()) return
      this.terrain!.update(start.x, start.z, 40)
    }
    // One frame in place builds the forest, ground detail and herds around the camera;
    // then compile every material it uses, and draw once more so the GPU has it all.
    progress('forest', 0.88)
    await frame()
    if (!alive()) return
    const still: WorldFrame = { distanceM: startM, speedMs: 0, cadence: 0 }
    this.tick(0, still)
    if (this.scenery instanceof Forest) this.scenery.update(startM, this.camera, Infinity)
    this.vines?.update(startM, Infinity)
    progress('shaders', 0.94)
    await frame()
    if (!alive()) return
    const compilation = this.renderer.compileAsync(this.scene, this.camera)
    this.compilation = compilation
    try { await compilation } finally { this.compilation = undefined }
    if (!alive()) return
    if (this.terrain?.field.landscape?.scenery?.features.streaming) {
      this.precipitation.warm(() => this.confetti.warm(() => this.ground!.warm(() => this.render())))
    } else this.tick(0, still)
    progress('shaders', 1)
  }

  /** Horizontal unit heading (three.js coords) of the smooth path at distance d. */
  private heading(d: number, out = new THREE.Vector3()): THREE.Vector3 {
    this.path!.sample(d, this.pos, out)
    return out.setY(0).normalize()
  }

  /** Position (three.js coords) on the smooth path at distance d, shifted into the rider's lane. */
  private lanePoint(d: number, lift = 0, lane = RIDER_LANE_OFFSET): THREE.Vector3 {
    // On a narrow lane the rider (and the ghost beside them) move towards the middle.
    const half = this.terrain?.field.landscape?.roadHalfWidth(d) ?? ROAD_HALF_WIDTH
    lane -= 0.6 * Math.max(0, ROAD_HALF_WIDTH - half)
    this.path!.sample(d, this.pos, this.tan)
    const len = Math.hypot(this.tan.x, this.tan.z) || 1
    // Right of the direction of travel is (-tz, tx).
    return new THREE.Vector3(
      this.pos.x - (this.tan.z / len) * lane,
      this.pos.y + lift + (this.terrain?.field.landscape?.scenery?.features.velodrome ? banking(d)*lane : 0),
      this.pos.z + (this.tan.x / len) * lane,
    )
  }

  /**
   * `flyover`: the drone camera of the flyover video, and every frame complete (all the terrain
   * in range built before drawing) however long that takes, instead of a few ms per frame.
   */
  tick(dtMs: number, frame: WorldFrame, mode: 'live' | 'flyover' = 'live') {
    const now = performance.now()
    const previous = this.frameTimes.at(-1)
    if (this.resolution) {
      if (!previous || mode !== 'live' || !frame.speedMs || document.hidden || now < this.resizingUntil || now - previous > 500) {
        this.resolution.interrupt()
      } else {
        const change = this.resolution.sample(now - previous)
        if (change) {
          this.renderer.setPixelRatio(change.scale)
          console.debug('Ride resolution', change)
        }
      }
    }
    this.frameTimes.push(now)
    while (this.frameTimes.length > 60) this.frameTimes.shift()
    if (!this.points.length) return

    const d = frame.distanceM
    const dt = Math.min(dtMs / 1000, 0.1)
    // Drawn where the rider's lane has covered the distance ridden, so the rider keeps their pace
    // round a hairpin instead of crawling through the corner the path cuts.
    const pacing = this.pacing!
    const p = pacing.at(d)
    const riderPos = this.lanePoint(p)
    const terrain = this.terrain
    const nearFinish = !!this.restartStart && mode === 'live' && d >= this.path!.length - RESTART_APPROACH_M
    // The engine signals real lap crossings through the finish celebration. A seek
    // can also jump backwards, but may land anywhere and requires its own rebuild.
    if (d < this.lastDistanceM - 100) {
      const lapRestart = mode === 'live' && this.celebrate && d < 50 && !!this.restartStart
      if (!lapRestart) terrain?.cancelRestart()
      if (!lapRestart || !terrain?.restartAtStart()) terrain?.update(riderPos.x, riderPos.z, 400)
      this.cornering!.reset(p)
    }
    if (!nearFinish) terrain?.cancelRestart()
    this.lastDistanceM = d
    this.world.position.copy(riderPos).negate()

    // Turn and lean into the corner, eased so a sharp bend at speed never whips the bike round.
    const cornering = this.cornering!
    cornering.step(dt, p, frame.speedMs)
    this.rider.group.position.set(0, 0, 0)
    // Nose up on a climb, down on a descent (-x pitches the bike's +z nose up), wheels on the road.
    this.rider.group.rotation.set(-cornering.pitchAt(p), cornering.heading, 0, 'YXZ')
    // The unclamped step (the engine caps it at 250 ms): clamping would turn the cranks slower than
    // the ridden cadence whenever the frame rate drops below 10 fps.
    this.rider.update(dtMs / 1000, frame.speedMs, frame.cadence, sampleRoute(this.routePoints, d).gradientPercent, cornering.lean, frame.standing, frame.effort)

    if (mode === 'flyover') {
      this.droneCamera(d, riderPos, dt)
    } else {
      // Chase camera: behind the rider on their lane, its offset eased so it swings round corners
      // instead of snapping, and banking a little with the rider. Both follow only part of the
      // road's height change (relative to the rider), so the slope shows instead of being levelled out.
      // Measured along the lane, not in route distance, which a cut corner shortens on screen.
      const wantOffset = this.lanePoint(pacing.along(p, -CAMERA_BACK)).sub(riderPos)
      wantOffset.y = wantOffset.y * CAMERA_SLOPE_FOLLOW + CAMERA_UP
      const wantTarget = this.lanePoint(pacing.along(p, LOOK_AHEAD)).sub(riderPos)
      wantTarget.y = wantTarget.y * CAMERA_SLOPE_FOLLOW + 0.9
      if (!this.camReady || this.camOffset.distanceTo(wantOffset) > 10) {
        this.camOffset.copy(wantOffset)
        this.camTarget.copy(wantTarget)
        this.camReady = true
      } else {
        // Swung round the rider rather than lerped straight across, which cut inside the arc of a
        // hairpin and pulled the camera in onto the rider's back.
        const k = 1 - Math.exp(-dt / CAMERA_TAU_S)
        swingToward(this.camOffset, wantOffset, k)
        swingToward(this.camTarget, wantTarget, k)
      }
      this.camera.position.copy(this.camOffset)
      this.camera.lookAt(keepInView(this.camOffset, this.camTarget, CAMERA_MAX_OFF_AXIS, this.lookAt))
      this.camera.rotateZ(cornering.lean * CAMERA_ROLL)
    }
    this.sky.position.copy(this.camera.position)
    this.sun.target.position.copy(this.heading(d)).multiplyScalar(this.shadowAhead)
    this.sun.position.copy(this.lighting?.lightDir ?? SUN_DIRECTION).multiplyScalar(SUN_DISTANCE).add(this.sun.target.position)

    this.updateGhost(dt, frame.ghostDistanceM ?? null, riderPos)
    this.easeLighting(dt)
    this.precipitation.update(dt, this.velocity.copy(this.heading(d)).multiplyScalar(frame.speedMs))
    // Aimed along the road where the rider is now: past the end of the route, that's the next lap's start.
    if (this.celebrate) this.confetti.burst(this.heading(d))
    this.celebrate = false
    this.confetti.update(dt, this.velocity)
    this.wind.update(dt)
    this.venue?.update?.(dt)
    const field = terrain?.field
    if (field?.landscape) field.landscape.waveTime.value += dt
    if (field) this.birds.update(dt, riderPos, this.heading(d), frame.speedMs, (x, z) => field.heightAt(x, z))
    this.animals?.update(dt, riderPos)

    terrain?.update(riderPos.x, riderPos.z, mode === 'flyover' ? Infinity : undefined)
    if (nearFinish && frame.speedMs > 0) terrain?.preloadRestart(this.restartStart!.x, this.restartStart!.z)
    this.scenery?.update(d, this.camera)
    this.ground?.update(d)
    this.vines?.update(d)
    this.furniture?.update(riderPos.x, riderPos.z, mode === 'flyover' ? Infinity : undefined)
    for (const chunk of [...(this.road?.children ?? []), ...(this.roadside?.children ?? []), ...(this.buildings?.children ?? []), ...(this.furniture?.group.children ?? [])]) {
      const c = chunk.userData.center as THREE.Vector3
      chunk.visible = Math.hypot(c.x - riderPos.x, c.z - riderPos.z) < (chunk.userData.radius ?? ROAD_VISIBLE_RADIUS)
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
    if (this.terrain?.field.landscape) {
      cam.layers.set(0)
      cam.near = NEAR
      cam.far = FAR
      cam.updateProjectionMatrix()
      // Reserve the last 1% of depth for the range. Modify only clip z, never x/y.
      const e = cam.projectionMatrix.elements
      e[10] = e[10] * 0.99 + 0.01
      e[14] *= 0.99
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
      r.shadowMap.autoUpdate = false
      r.shadowMap.needsUpdate = true
      r.render(this.scene, cam)
      return
    }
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

  // Buildings, walls and rails are opaque. Keep their shadow program independent
  // of the current mix of instanced plants and textured surfaces in the frustum.
  private useStructureDepth(group: THREE.Group) {
    const depth = this.structureDepth
    // Three copies the colour map onto the depth material before this callback.
    const omitTexture = () => { depth.map = null }
    group.traverse(o => {
      if (!(o instanceof THREE.Mesh) || !o.castShadow || o.material.side !== THREE.DoubleSide) return
      if (o.material.transparent || o.material.alphaTest || o.customDepthMaterial) return
      o.customDepthMaterial = depth
      o.onBeforeShadow = omitTexture
    })
  }

  /** The real buildings along the route (preset routes), once they have loaded. */
  setBuildings(file: BuildingFile) {
    const field = this.terrain?.field
    if (!field || !this.routePoints.length) return
    this.removeBuildings()
    const mid = this.routePoints[Math.floor(this.routePoints.length / 2)]
    const project = routeProjection(this.routePoints)
    const walks = field.landscape?.scenery?.accessWalks?.map(walk => ({
      width: walk.width,
      points: walk.points.map(([lat, lon]) => {
        const p = project(lat, lon)
        return { x: p.x, z: -p.z }
      }),
    }))
    const footprints = decodeBuildings(file, this.routePoints)
    const venue = this.venue
    const built = buildBuildings(venue ? footprints.filter(fp => !venue.replaces(fp)) : footprints, field,
      field.landscape ? field.landscape.architecture : regionAt(mid.lat, mid.lon), this.furniture?.reserved, walks)
    this.buildings = built.group
    if (field.landscape) this.useStructureDepth(built.group)
    this.world.add(built.group)
    const occupied = (x: number, z: number, margin: number) => built.index.blocked(x, z, margin) ||
      built.yards.blocked(x, z, margin) || !!built.walks?.blocked(x, z, margin)
    this.furniture?.build(occupied)
    const occupiedByBuildings = field.landscape?.scenery?.features.village || this.furniture
      ? (x: number, z: number, margin: number) => occupied(x, z, margin) || !!this.furniture?.blocked(x, z, margin)
      : (x: number, z: number, margin: number) => built.index.blocked(x, z, margin)
    const blocked = venue
      ? (x: number, z: number, margin: number) => venue.blocked(x,z,margin) || occupiedByBuildings(x,z,margin)
      : occupiedByBuildings
    const planting = built.gardens.flatMap((g) => [
      ...g.trees.map((t) => ({ ...t, kind: 'broadleaf' as const })),
      ...g.hedge.map((h) => ({ ...h, kind: 'scrub' as const })),
    ])
    if (this.furniture) planting.push(...this.furniture.hedge)
    const circuit = field.landscape?.scenery?.features.circuit
    this.scenery?.setBuildings(blocked, circuit ? planting.filter(p => !this.furniture?.reserved.blocked(p.x,p.z,2)) :
      venue ? planting.filter(p => !venue.blocked(p.x,p.z,2)) : planting)
    this.ground?.setBuildings(blocked)
    this.vines?.setBuildings(blocked)
    // Herds stay out of the gardens too.
    this.placeAnimals((x, z, margin) => blocked(x, z, margin) || built.yards.blocked(x, z, margin))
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
    this.skyline = buildSkylineMesh(grid, route, this.haze, this.terrain?.field.landscape)
    if (this.terrain?.field.landscape) {
      // Three sorts group order before mesh order. The sky has mesh order 20.
      this.skyline.traverse(o => { if (o instanceof THREE.Mesh) o.renderOrder = 10 })
    } else this.skyline.layers.set(SKY_LAYER)
    this.world.add(this.skyline)
    this.applyFog()
  }

  private removeSkyline() {
    if (!this.skyline) return
    this.world.remove(this.skyline)
    const materials = new Set<THREE.Material>()
    this.skyline.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      o.geometry.dispose()
      materials.add(o.material)
    })
    for (const material of materials) material.dispose()
    this.skyline = null
    this.applyFog()
  }

  private applyFog() {
    const mapped = !!this.terrain?.field.landscape
    const pass = this.terrain?.field.landscape?.mountainPass
    const rawDensity = (this.lighting?.fogDensity ?? BASE_FOG) * (pass ? 0.395 : mapped ? MAPPED_FOG : this.skyline ? FOG_WITH_SKYLINE : 1)
    // Heavy weather previously saturated local hills to the bright horizon
    // colour before the more distant skyline even began to fade.
    const extra = Math.max(0, rawDensity - 0.001)
    const mist = mapped && this.weatherField ? this.lighting?.mist ?? 0 : 0
    const density = (mapped ? Math.min(rawDensity, 0.001) + extra / (1 + extra / 0.00065) : rawDensity) + mist * MAPPED_MIST
    this.fog.density = density
    this.fog.color.copy(this.lighting?.skyHorizon ?? HORIZON_COLOR)
    if (mapped) this.fog.color.lerp(this.lighting?.skyTop ?? (this.sky.material as THREE.ShaderMaterial).uniforms.top.value, 0.35).multiplyScalar(0.78)
    if (this.weatherField) this.fog.color.multiplyScalar(0.92)
    if (pass) this.fog.color.lerp(this.lighting?.skyTop ?? (this.sky.material as THREE.ShaderMaterial).uniforms.top.value, .23)
    // Fog is pale and even, where rain cloud is dark overhead.
    if (mist) this.fog.color.lerp(this.lighting!.skyHorizon, 0.5 * mist)
    // Mapped ranges continue the near fog from the edge of the local tiles,
    // so each ridge behind the next is a step paler.
    this.haze.hazeBase.value = mapped ? 1 - Math.exp(-((density * MAPPED_TILE_EDGE_M) ** 2)) : 0.1
    const ridges = this.terrain?.field.landscape?.scenery?.features.geology
    this.haze.hazeDensity.value = density * (this.weatherField ? (ridges ? 0.39 : 0.33) : ridges ? 0.44 : mapped ? MAPPED_HAZE_PER_FOG : HAZE_PER_FOG)
    this.haze.hazeColor.value.copy(this.fog.color)
    // The ridge haze skips tone mapping like the sky, so in fog it takes the sky's own horizon.
    if (mist) this.haze.hazeColor.value.lerp(this.lighting!.skyHorizon, mist)
    // The ridge shader blends after the renderer's output transfer function.
    if (mapped) this.haze.hazeColor.value.convertLinearToSRGB()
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
      this.ghostCornering.reset(this.pacing!.at(d))
    }
    this.ghostLastM = d
    const cornering = this.ghostCornering
    // Paced along the rider's lane like the rider, so the two stay in step through corners.
    const p = this.pacing!.at(d)
    cornering.step(dt, p, speed)
    ghost.group.position.copy(this.lanePoint(p, 0, GHOST_LANE_OFFSET)).sub(riderPos)
    ghost.group.rotation.set(-cornering.pitchAt(p), cornering.heading, 0, 'YXZ')
    ghost.update(dt, speed, speed > 0.5 ? GHOST_CADENCE : 0, sampleRoute(this.routePoints, d).gradientPercent, cornering.lean)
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
    for (const key of ['cloudCover', 'sunGlow', 'lightIntensity', 'hemiIntensity', 'ambient', 'fogDensity', 'mist', 'exposure'] as const) cur[key] += (to[key] - cur[key]) * k
    this.applyLighting()
  }

  private applyLighting() {
    const l = this.lighting!
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms
    ;(u.top.value as THREE.Color).copy(l.skyTop)
    ;(u.horizon.value as THREE.Color).copy(l.skyHorizon)
    ;(u.bottom.value as THREE.Color).copy(l.skyBottom)
    ;(u.sunDir.value as THREE.Vector3).copy(l.skyDir)
    u.cover.value = l.cloudCover
    // In fog the sky closes in to one pale grey with no sun in it.
    const mist = this.weatherField ? l.mist : 0
    u.veil.value = 0.65 * mist
    u.glow.value = l.sunGlow * (1 - 0.8 * mist)
    this.background.copy(l.skyHorizon)
    this.applyFog()
    this.sun.position.copy(l.lightDir).multiplyScalar(SUN_DISTANCE).add(this.sun.target.position)
    this.sun.color.copy(l.lightColor)
    // Transfer some direct light to sky fill in shadow. Leave moonlight
    // and the lamps alone and soften the contrast as cloud thickens.
    const fill = this.weatherField ? THREE.MathUtils.smoothstep(l.skyDir.y, -0.07, 0.24) : 0
    const elevation = THREE.MathUtils.radToDeg(Math.asin(l.skyDir.y))
    const night = this.weatherField ? 1 - THREE.MathUtils.smoothstep(elevation, -11, -5) : 0
    const light = l.lightIntensity * THREE.MathUtils.lerp(1, NIGHT_MOON, night) * (1 - 0.45 * mist)
    const hemi = l.hemiIntensity * THREE.MathUtils.lerp(1, NIGHT_HEMI, night)
    const ambient = l.ambient * THREE.MathUtils.lerp(1, NIGHT_AMBIENT, night)
    this.sun.intensity = light * (1 - 0.08 * fill)
    if (this.scenery instanceof Forest) {
      const level = Math.min(1.15, 0.25 * light + 0.3 * hemi + 0.4 * ambient)
      this.scenery.setLight(level, night > 0 ? this.canopyTint.setScalar(1).lerp(NIGHT_CANOPY, night) : undefined, l.lightDir)
    }
    this.hemi.color.copy(l.hemiSky)
    this.hemi.groundColor.copy(l.hemiGround)
    this.hemi.intensity = hemi + fill * (0.18 + 0.22 * l.cloudCover)
    this.ambient.intensity = ambient + 0.045 * fill
    this.rider.setEnvironmentIntensity(Math.min(0.7, light * 0.08 + hemi * 0.2 + ambient * 0.2))
    // Keep moonlight and dusk legible as the live sun sets.
    const daylight = this.scenery instanceof Forest ? THREE.MathUtils.smoothstep(l.skyDir.y, 0, 0.35) : 0
    this.renderer.toneMappingExposure = l.exposure * THREE.MathUtils.lerp(1, DAYLIGHT_EXPOSURE, daylight)
    this.lights.setLevel(bikeLightLevel(elevation))
    this.birds.setDaylight(l.skyDir.y > BIRDS_SUN_ELEVATION)
  }

  get venueCounts() {
    if (!this.venue || !this.roadside) return
    const chunks = this.venue.chunks
    return {
      gates: chunks.reduce((n,c) => n + (c.userData.gates ?? 0), 0),
      turbines: chunks.reduce((n,c) => n + (c.userData.turbines ?? 0), 0),
      tracks: chunks.filter(c => c.getObjectByName('Roubaix track')).length,
      finishes: this.roadside.children.filter(c => c.name === 'Finish').length,
    }
  }

  get settChunks(): number | undefined {
    return this.road?.userData.settChunks
  }

  get vineCounts() {
    return this.vines?.counts
  }

  get circuitCounts() {
    if (!this.terrain?.field.landscape?.scenery?.features.circuit) return
    const counts = this.roadside?.userData.circuit
    return counts && { ...counts, ...this.buildings?.userData.facilities }
  }

  get fps(): number {
    const t = this.frameTimes
    return t.length > 1 ? ((t.length - 1) * 1000) / (t[t.length - 1] - t[0]) : 0
  }

  resize() {
    const el = this.canvas.parentElement ?? this.canvas
    const w = this.options.size?.width ?? (el.clientWidth || 1)
    const h = this.options.size?.height ?? (el.clientHeight || 1)
    const native = Math.min(window.devicePixelRatio, 2)
    this.resolution = this.adaptive ? new RideResolution(w * h, native) : undefined
    this.resizingUntil = performance.now() + 1000
    const scale = this.options.scale
    const ratio = this.options.size ? 1 : this.resolution?.scale ?? (typeof scale === 'number' ? scale : native)
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private disposeRoute() {
    this.removeSkyline()
    this.removeBuildings()
    this.removeAnimals()
    this.path = null
    this.pacing = null
    this.restartStart = undefined
    this.terrain?.dispose()
    this.scenery?.dispose()
    this.ground?.dispose()
    this.ground = null
    this.vines?.dispose()
    this.vines = null
    if (this.roadside) disposeRoadside(this.roadside)
    this.roadside = null
    this.venue = undefined
    this.furniture?.dispose()
    this.furniture = undefined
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
    if (this.disposed) return
    this.disposed = true
    this.resizeObserver?.disconnect()
    // Three polls the materials while compiling. Release them once the poll
    // finishes, so an early route exit cannot invalidate its current program.
    if (this.compilation) void this.compilation.then(() => this.releaseResources(), () => this.releaseResources())
    else this.releaseResources()
  }

  private releaseResources() {
    this.disposeRoute()
    this.setGhost(false)
    this.precipitation.dispose()
    this.confetti.dispose()
    this.birds.dispose()
    this.lights.dispose()
    this.rider.dispose()
    this.riderProbe?.dispose()
    setClouds(this.sky, false)
    this.sky.geometry.dispose()
    this.structureDepth.dispose()
    ;(this.sky.material as THREE.Material).dispose()
    this.renderer.dispose()
  }
}
