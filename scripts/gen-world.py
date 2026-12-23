"""Bake selected worlds into staging. Explicit --publish installs a tested package.

--relief-only keeps the published landscape package (heights and land cover) and bakes only
the colour image, with staged parcels where the route has them (plan step 13)."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path
from world_inputs import ROOT, PRESETS, CONFIG, PARCELS

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--route', nargs='+', choices=CONFIG['routes'])
p.add_argument('--all', action='store_true')
p.add_argument('--output-dir', type=Path, default=ROOT / '.cache/worlds')
p.add_argument('--dry-run', action='store_true')
p.add_argument('--force', action='store_true')
p.add_argument('--publish', action='store_true')
p.add_argument('--relief-only', action='store_true')
a = p.parse_args()
if not a.route and not a.all:
    p.error('Choose --route or --all')
for route in CONFIG['routes'] if a.all else a.route:
    published = PRESETS / 'landscape' / f'{route}.json'
    inputs = [PRESETS / f'{route}.json', ROOT.parent / 'src/world/environment/profiles.json',
              *[ROOT / name for name in ('gen-landscape.py', 'gen-relief.py', 'gen-parcels.py', 'gen-world.py', 'world_inputs.py')],
              *([published] if a.relief_only else [])]
    checksum = hashlib.sha256(b''.join(path.read_bytes() for path in inputs)).hexdigest()
    manifest = a.output_dir / f'{route}.manifest.json'
    outputs = [a.output_dir / f'{route}.{ext}' for ext in ('json', 'jpg', *(['parcels.json', 'parcels.jpg'] if route in PARCELS else []))]
    valid = False
    if manifest.exists() and all(path.exists() for path in outputs):
        previous = json.loads(manifest.read_text())
        valid = previous.get('inputs') == checksum and previous.get('outputs') == {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in outputs}
    common = ['--route', route, '--output-dir', str(a.output_dir)]
    if a.dry_run:
        subprocess.run([sys.executable, str(ROOT / 'gen-landscape.py'), *common, '--dry-run'], check=True)
        continue
    if a.force or not valid:
        a.output_dir.mkdir(parents=True, exist_ok=True)
        if a.relief_only:
            shutil.copyfile(published, a.output_dir / published.name)
        scripts = ('gen-relief.py',) if a.relief_only else ('gen-landscape.py', 'gen-relief.py')
        if route in PARCELS:
            scripts = (*scripts[:-1], 'gen-parcels.py', scripts[-1])
        for script in scripts:
            subprocess.run([sys.executable, str(ROOT / script), *common], check=True)
        manifest.write_text(json.dumps(dict(route=route, inputs=checksum, outputs={path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in outputs}), indent=2) + '\n')
    else:
        print(route, 'unchanged, reused staged outputs')
    if a.publish:
        destination = PRESETS / 'landscape'
        destination.mkdir(exist_ok=True)
        for source in outputs:
            # Parcels live beside the landscape packages, in their own folder.
            parcels = source.name.startswith(f'{route}.parcels.')
            target = PRESETS / 'parcels' / source.name.replace('.parcels', '') if parcels else destination / source.name
            target.parent.mkdir(exist_ok=True)
            temporary = target.with_name(target.name + '.part')
            shutil.copyfile(source, temporary)
            temporary.replace(target)
        print(route, 'published; runtime enablement remains in environment/profiles.json')
