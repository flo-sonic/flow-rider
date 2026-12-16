// A 360-triangle CC0 scanned boulder with its original 1k albedo and normal.
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { MeshoptSimplifier } from 'meshoptimizer'
const root = 'scripts/.cache/boulder/'
await mkdir(root, { recursive: true })
const inputs = [
  ['source.gltf', 'gltf/1k/boulder_01/boulder_01_1k.gltf', '26e2eef4a1f68c9557c65cd375b21d6c'],
  ['boulder_01.bin', 'gltf/8k/boulder_01/boulder_01.bin', '27a19fa031d8b4c3a09261f19c444dc5'],
  ['textures/boulder_01_diff_1k.jpg', 'jpg/1k/boulder_01/boulder_01_diff_1k.jpg', '25f8a843f13369d56d37f49db05ea8c3'],
  ['textures/boulder_01_nor_gl_1k.jpg', 'jpg/1k/boulder_01/boulder_01_nor_gl_1k.jpg', '0c4da644d901144b53e4fe2446f3c389'],
]
for (const [file, path, digest] of inputs) {
  let bytes
  try { bytes = await readFile(root + file) } catch {
    const response = await fetch('https://dl.polyhaven.org/file/ph-assets/Models/' + path)
    if (!response.ok) throw Error('Asset download failed: ' + path)
    bytes = Buffer.from(await response.arrayBuffer())
    await mkdir(root + 'textures', { recursive: true }); await writeFile(root + file, bytes)
  }
  if (createHash('md5').update(bytes).digest('hex') !== digest) throw Error('Asset checksum mismatch: ' + file)
}
const source = JSON.parse(await readFile(root + 'source.gltf', 'utf8'))
const bytes = await readFile(root + 'boulder_01.bin')
function attr(index) {
  const a = source.accessors[index], v = source.bufferViews[a.bufferView]
  const Type = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType]
  const size = { VEC3: 3, VEC2: 2, SCALAR: 1 }[a.type]
  const offset = (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
  return new Type(bytes.buffer, bytes.byteOffset + offset, a.count * size)
}
await MeshoptSimplifier.ready
const p = source.meshes[0].primitives[0], pos = attr(p.attributes.POSITION)
const unique = new Map(), first = [], welded = new Uint32Array(pos.length / 3)
for (let i = 0; i < welded.length; i++) {
  const key = Math.round(pos[i * 3] * 4096) + 16384
    + (Math.round(pos[i * 3 + 1] * 4096) + 16384) * 65536
    + (Math.round(pos[i * 3 + 2] * 4096) + 16384) * 4294967296
  let k = unique.get(key)
  if (k === undefined) { k = first.length; unique.set(key, k); first.push(i) }
  welded[i] = k
}
const positions = new Float32Array(first.length * 3)
first.forEach((v, i) => positions.set(pos.subarray(v * 3, v * 3 + 3), i * 3))
const original = Uint32Array.from(attr(p.indices), i => welded[i])
const [indices, error] = MeshoptSimplifier.simplify(original, positions, 3, 1080, 0.03)
const [remap, count] = MeshoptSimplifier.compactMesh(indices), inverse = new Uint32Array(count)
for (let i = 0; i < remap.length; i++) if (remap[i] < count) inverse[remap[i]] = i
const bounds = source.accessors[p.attributes.POSITION], size = 1.8 / Math.max(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2])
const centre = [(bounds.max[0] + bounds.min[0]) / 2, bounds.min[1] + 0.12 / size, (bounds.max[2] + bounds.min[2]) / 2]
const out = { source: 'Poly Haven Boulder 01', triangles: indices.length / 3, error, index: [...indices] }
for (const [name, id] of Object.entries(p.attributes)) {
  if (!['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(name)) continue
  const data = attr(id), n = name === 'TEXCOORD_0' ? 2 : 3, packed = []
  for (let i = 0; i < count; i++) for (let j = 0; j < n; j++) {
    let value = data[first[inverse[i]] * n + j]
    if (name === 'POSITION') value = (value - centre[j]) * size
    packed.push(Math.round(value * 1e6) / 1e6)
  }
  out[name] = packed
}
await writeFile('src/world/assets/scanned-rock.json', JSON.stringify(out))
await copyFile(root + 'textures/boulder_01_diff_1k.jpg', 'src/world/assets/rock-albedo.jpg')
await copyFile(root + 'textures/boulder_01_nor_gl_1k.jpg', 'src/world/assets/rock-normal.jpg')
console.log('Scanned rock triangles', out.triangles, 'relative error', error)
