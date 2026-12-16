"""Pack two CC0 photographic albedo scans into the terrain's existing lookup.
Sources are cached, checksummed, and documented in src/world/assets/CREDITS.md.
"""
from pathlib import Path
import hashlib
import subprocess
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parent
cache = root / '.cache/materials'
cache.mkdir(parents=True, exist_ok=True)
sources = [
    ('grass', 'aerial_grass_rock', 'e920ce36afd0abff000b8366d3d768d3'),
    ('rock', 'aerial_rocks_02', 'b5795e9b9e43d718ace73448c97d57ab'),
]
channels = []
for name, asset, md5 in sources:
    file = cache / f'{name}.jpg'
    if not file.exists():
        url = f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/{asset}/{asset}_diff_1k.jpg'
        subprocess.run(['curl', '-fsSL', '--retry', '2', url, '-o', str(file)], check=True)
    if hashlib.md5(file.read_bytes()).hexdigest() != md5:
        raise ValueError(f'Unexpected source bytes for {asset}')
    rgb = np.asarray(Image.open(file).convert('RGB').resize((512, 512), Image.Resampling.LANCZOS), dtype=float) / 255
    linear = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
    y = linear @ np.array([.2126, .7152, .0722])
    y = np.clip(y / max(float(y.mean()), .01), .38, 1.7)
    channels.append(np.clip(.57 * y, .21, .94))
# R turf, G stone. The regional vertex colour supplies the geological albedo.
data = np.stack([channels[0], channels[1], channels[1]], axis=2)
out = root.parent / 'src/world/assets/terrain-detail.png'
Image.fromarray(np.rint(data * 255).astype('u1')).save(out)
print(out, out.stat().st_size)

# Preserve the scan's small-scale colour changes as well as its luminance.
# Normalising each channel keeps the route's regional palette in control.
rgb = np.asarray(Image.open(cache / 'grass.jpg').convert('RGB').resize((512, 512), Image.Resampling.LANCZOS), dtype=float) / 255
linear = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
chroma = linear / np.maximum(linear.mean(axis=(0, 1)), .01)
chroma /= np.maximum((chroma @ np.array([.2126, .7152, .0722]))[..., None], .01)
chroma = np.clip(chroma * .5, .04, .95)
srgb = np.where(chroma <= .0031308, chroma * 12.92, 1.055 * chroma ** (1 / 2.4) - .055)
out = root.parent / 'src/world/assets/terrain-chroma.png'
Image.fromarray(np.rint(srgb * 255).astype('u1')).save(out)
print(out, out.stat().st_size)
