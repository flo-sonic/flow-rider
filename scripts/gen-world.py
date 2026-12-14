"""Bake selected worlds into staging. Explicit --publish installs a tested package."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path
from world_inputs import ROOT, PRESETS, CONFIG

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--route', nargs='+', choices=CONFIG['routes'])
p.add_argument('--all', action='store_true')
p.add_argument('--output-dir', type=Path, default=ROOT / '.cache/worlds')
p.add_argument('--dry-run', action='store_true')
p.add_argument('--force', action='store_true')
p.add_argument('--publish', action='store_true')
a = p.parse_args()
if not a.route and not a.all:
    p.error('Choose --route or --all')
for route in CONFIG['routes'] if a.all else a.route:
    inputs = [PRESETS / f'{route}.json', ROOT.parent / 'src/world/environment/profiles.json',
              *[ROOT / name for name in ('gen-landscape.py', 'gen-relief.py', 'gen-world.py', 'world_inputs.py')]]
    checksum = hashlib.sha256(b''.join(path.read_bytes() for path in inputs)).hexdigest()
    manifest = a.output_dir / f'{route}.manifest.json'
    outputs = [a.output_dir / f'{route}.{ext}' for ext in ('json', 'jpg')]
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
        for script in ('gen-landscape.py', 'gen-relief.py'):
            subprocess.run([sys.executable, str(ROOT / script), *common], check=True)
        manifest.write_text(json.dumps(dict(route=route, inputs=checksum, outputs={path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in outputs}), indent=2) + '\n')
    else:
        print(route, 'unchanged, reused staged outputs')
    if a.publish:
        destination = PRESETS / 'landscape'
        destination.mkdir(exist_ok=True)
        for source in outputs:
            temporary = destination / (source.name + '.part')
            shutil.copyfile(source, temporary)
            temporary.replace(destination / source.name)
        print(route, 'published; runtime enablement remains in environment/profiles.json')
