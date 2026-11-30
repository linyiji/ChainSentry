"""Hash sealed sources, exported vectors, archive trees and Foundry ABI/link objects.
Default mode reproduces the original build-session digest. --portable compares
bytecode, links, immutable patch positions and ABI across compiler invocations.
"""
from pathlib import Path
import argparse, hashlib, json

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--portable", action="store_true")
portable = parser.parse_args().portable
for name, paths in [('history',[Path('evidence/run-004'),Path('docs/run-004'),Path('frontend/src/frozen/evidence/run-004')]),('sealed',[Path('contracts/src/v2'),Path('contracts/src/v22'),Path('contracts/artifacts-v2'),Path('contracts/test/fixtures/sentinel-vectors.json')])]:
 h=hashlib.sha256()
 for p in sorted(f for d in paths for f in (d.rglob('*') if d.is_dir() else [d]) if f.is_file() and f.name!='.DS_Store'):
  h.update(str(p).encode()+b'\0'+hashlib.sha256(p.read_bytes()).digest())
 print(name,h.hexdigest())
for contract,file in [('StrategyVaultV2','StrategyVaultV2'),('SentinelVault','SentinelSignalRouter')]:
 a=json.loads(Path(f'contracts/out/{file}.sol/{contract}.json').read_text())
 for k in ['bytecode','deployedBytecode','abi']:
  value = a[k]
  if portable and k != 'abi':
   # Source-map file numbers and immutable AST IDs depend on the compilation unit.
   # Keep exact bytecode and linked library names/offsets, and preserve the complete
   # patch group of each immutable while comparing the groups independently of ID.
   value = {
    'object': value['object'],
    'linkReferences': value['linkReferences'],
    'immutableSlots': sorted(sorted((p['start'], p['length']) for p in patches)
                             for patches in value.get('immutableReferences', {}).values()),
   }
  print(contract,k,hashlib.sha256(json.dumps(value,sort_keys=True).encode()).hexdigest())
