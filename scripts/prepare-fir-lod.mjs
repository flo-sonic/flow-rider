// Derive a compact, genuinely three-dimensional near tree from the same CC0
// source as the distant views. All reduction happens offline, never in a ride.
import { readFile, writeFile } from 'node:fs/promises'
import { MeshoptSimplifier } from 'meshoptimizer'
const bytes = await readFile('scripts/.cache/fir-tree/fir-source.glb')
const jsonSize = bytes.readUInt32LE(12)
const source = JSON.parse(bytes.toString('utf8', 20, 20 + jsonSize))
const binary = bytes.subarray(28 + jsonSize)
await MeshoptSimplifier.ready
function attribute(index) {
  const a = source.accessors[index], view = source.bufferViews[a.bufferView]
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]
  const Type = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0)
  const packed = binary.slice(start, start + a.count * size * Type.BYTES_PER_ELEMENT)
  return { data: new Type(packed.buffer, packed.byteOffset, a.count * size), size, a }
}
const primitives = [], ranges = source.meshes[0].primitives.map(p => source.accessors[p.attributes.POSITION])
const min = [0, 1, 2].map(k => Math.min(...ranges.map(a => a.min[k])))
const max = [0, 1, 2].map(k => Math.max(...ranges.map(a => a.max[k])))
const dimensions = JSON.parse(await readFile('src/world/assets/fir-views.json', 'utf8'))
const scale = 11 / dimensions.dimensions[1]
const centre = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2]
for (const [part, p] of source.meshes[0].primitives.entries()) {
  if (part === 2) continue // canopy coverage comes from the full-source atlas
  const pos = attribute(p.attributes.POSITION), original = attribute(p.indices)
  const indices = Uint32Array.from(original.data)
  const target = [450, 700, 2700, 150][part]
  const [reduced, error] = MeshoptSimplifier.simplify(indices, pos.data, 3, target * 3, 0.02)
  const [remap, count] = MeshoptSimplifier.compactMesh(reduced)
  const inverse = new Uint32Array(count)
  for (let i = 0; i < remap.length; i++) if (remap[i] < count) inverse[remap[i]] = i
  const attrs = {}
  for (const [name, a] of Object.entries(p.attributes)) {
    const { data, size } = attribute(a), out = new Float32Array(count * size)
    for (let i = 0; i < count; i++) for (let j = 0; j < size; j++) {
      let value = data[inverse[i] * size + j]
      if (name === 'COLOR_0') value /= 255
      if (name === 'POSITION') value = (value - centre[j]) * scale
      out[i * size + j] = value
    }
    attrs[name] = { data: out, size }
  }
  primitives.push({ attributes: attrs, indices: reduced, material: p.material })
  console.log('part', part, 'triangles', indices.length / 3, '→', reduced.length / 3, 'relative error', error)
}
const out = { asset: { version: '2.0', generator: 'Switchback offline fir LOD' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [] }],
  materials: source.materials.filter((_, i) => i !== 1), textures: source.textures.slice(0, 1), images: [], samplers: source.samplers,
  extensionsUsed: source.extensionsUsed, bufferViews: [], accessors: [] }
const chunks = []
let length = 0
function view(data) {
  const pad = (4 - length % 4) % 4
  if (pad) { chunks.push(Buffer.alloc(pad)); length += pad }
  const index = out.bufferViews.length
  out.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.byteLength })
  chunks.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength)); length += data.byteLength
  return index
}
function accessor(data, size) {
  const index = out.accessors.length
  const a = { bufferView: view(data), componentType: data instanceof Float32Array ? 5126 : 5125,
    count: data.length / size, type: ['','SCALAR','VEC2','VEC3','VEC4'][size] }
  out.accessors.push(a)
  return index
}
for (const p of primitives) {
  const attributes = Object.fromEntries(Object.entries(p.attributes).map(([name, a]) => [name, accessor(a.data, a.size)]))
  const position = out.accessors[attributes.POSITION], data = p.attributes.POSITION.data
  position.min = [0,1,2].map(k => { let n = Infinity; for (let i = k; i < data.length; i += 3) n = Math.min(n, data[i]); return n })
  position.max = [0,1,2].map(k => { let n = -Infinity; for (let i = k; i < data.length; i += 3) n = Math.max(n, data[i]); return n })
  out.meshes[0].primitives.push({ attributes, indices: accessor(p.indices, 1), material: p.material > 1 ? p.material - 1 : p.material })
}
for (const image of source.images.slice(0, 1)) {
  const original = source.bufferViews[image.bufferView]
  out.images.push({ mimeType: image.mimeType, bufferView: view(binary.subarray(original.byteOffset, original.byteOffset + original.byteLength)) })
}
out.buffers = [{ byteLength: length }]
let header = Buffer.from(JSON.stringify(out))
header = Buffer.concat([header, Buffer.alloc((4 - header.length % 4) % 4, 32)])
let payload = Buffer.concat(chunks)
payload = Buffer.concat([payload, Buffer.alloc((4 - payload.length % 4) % 4)])
const h = Buffer.alloc(20), b = Buffer.alloc(8)
h.writeUInt32LE(0x46546c67); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + header.length + payload.length, 8)
h.writeUInt32LE(header.length, 12); h.writeUInt32LE(0x4e4f534a, 16)
b.writeUInt32LE(payload.length); b.writeUInt32LE(0x004e4942, 4)
await writeFile('src/world/assets/fir-near.glb', Buffer.concat([h, header, b, payload]))
console.log('Near tree bytes', 28 + header.length + payload.length)
