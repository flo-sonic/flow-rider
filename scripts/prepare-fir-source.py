"""Prepare the fuller-canopy CC0 fir variant for offline impostor baking.
Input files stay in the ignored cache. The full model is never shipped.
"""
from pathlib import Path
import copy
import io
import json
import struct
import subprocess
import hashlib
from PIL import Image

root = Path(__file__).resolve().parent
folder = root / '.cache/fir-tree'
folder.mkdir(parents=True, exist_ok=True)
def fetch(name, url, digest, algorithm='md5', byte_range=None):
    path = folder / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix('.part')
        command = ['curl', '-fsSL', '--retry', '2', '--max-time', '180']
        if byte_range: command += ['--range', byte_range, '--max-filesize', '180000000']
        subprocess.run(command + [url, '-o', str(temporary)], check=True)
        temporary.replace(path)
    if hashlib.new(algorithm, path.read_bytes()).hexdigest() != digest:
        raise ValueError(f'Source checksum mismatch for {name}')
    return path
base = 'https://dl.polyhaven.org/file/ph-assets/Models'
fetch('source.gltf', base + '/gltf/1k/fir_tree_01/fir_tree_01_1k.gltf', '0a184431efdba9e4bf76900d8d56504d')
fetch('tree-b.bin', base + '/gltf/8k/fir_tree_01/fir_tree_01.bin',
      'b2f9cf071053244c6b3d9f1cb80453797fdfc2680f4e68917b9c634496595a36', 'sha256', '288300420-445212267')
for name, digest in [('bark_diff', '93265c0d9fbd3cf17deabdb68aa8b5e9'), ('twig_diff', 'd267b1117a5d6dbbbd620bd997fb498e'), ('twig_alpha', '9a681881886a9889f662bcfc2db42a97')]:
    fetch('textures/' + name + '.jpg', base + '/jpg/1k/fir_tree_01/fir_tree_01_' + name + '_1k.jpg', digest)
source = json.loads((folder / 'source.gltf').read_text())
raw = (folder / 'tree-b.bin').read_bytes()
start = 288300420
binary = bytearray()
out = dict(asset=dict(version='2.0', generator='Switchback offline fir preparation'),
           scene=0, scenes=[dict(nodes=[0])], nodes=[dict(mesh=0)], meshes=[dict(primitives=[])],
           bufferViews=[], accessors=[], materials=[], textures=[], images=[], samplers=[dict(wrapS=10497,wrapT=10497)], extensionsUsed=['KHR_texture_transform'])
def append(data):
    while len(binary) % 4: binary.append(0)
    i = len(out['bufferViews'])
    out['bufferViews'].append(dict(buffer=0,byteOffset=len(binary),byteLength=len(data)))
    binary.extend(data)
    return i

def image(data,mime):
    v=append(data); i=len(out['images']);out['images'].append(dict(bufferView=v,mimeType=mime));out['textures'].append(dict(sampler=0,source=i));return i

bark=image((folder/'textures/bark_diff.jpg').read_bytes(),'image/jpeg')
twig=Image.open(folder/'textures/twig_diff.jpg').convert('RGBA')
twig.putalpha(Image.open(folder/'textures/twig_alpha.jpg').convert('L'))
f=io.BytesIO();twig.save(f,format='PNG');leaves=image(f.getvalue(),'image/png')
output = root.parent / 'src/world/assets'
output.mkdir(parents=True, exist_ok=True)
twig.resize((512,512), Image.Resampling.LANCZOS).save(output / 'fir-twig.png')
for index in [0,2,3,4]:
    old=source['materials'][index]
    tex=copy.deepcopy(old['pbrMetallicRoughness']['baseColorTexture'])
    tex['index']=leaves if index==2 else bark
    mat=dict(name=old['name'],pbrMetallicRoughness=dict(baseColorTexture=tex,metallicFactor=0,roughnessFactor=0.9),doubleSided=True)
    if index==2:mat.update(alphaMode='MASK',alphaCutoff=.15)
    out['materials'].append(mat)
accessors={}
def accessor(i):
    if i in accessors:return accessors[i]
    a=copy.deepcopy(source['accessors'][i]);v=source['bufferViews'][a['bufferView']];offset=v['byteOffset']-start
    a['bufferView']=append(raw[offset:offset+v['byteLength']]);accessors[i]=len(out['accessors']);out['accessors'].append(a);return accessors[i]
for p in source['meshes'][1]['primitives']:
    out['meshes'][0]['primitives'].append(dict(attributes={k:accessor(v) for k,v in p['attributes'].items() if k in ['POSITION','NORMAL','TEXCOORD_0','COLOR_0']},indices=accessor(p['indices']),material=[0,2,3,4].index(p['material'])))
while len(binary)%4:binary.append(0)
out['buffers']=[dict(byteLength=len(binary))]
header=json.dumps(out,separators=(',',':')).encode();header+=b' '*((-len(header))%4)
glb=struct.pack('<III',0x46546c67,2,12+8+len(header)+8+len(binary))+struct.pack('<II',len(header),0x4e4f534a)+header+struct.pack('<II',len(binary),0x004e4942)+binary
(folder/'fir-source.glb').write_bytes(glb)
print('Offline source',len(glb),'bytes')
