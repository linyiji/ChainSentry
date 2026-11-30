"""Hash sealed sources, exported vectors, archive trees and Foundry ABI/link objects.
Run from the repository root after an offline build and compare with frozen-digests.txt.
"""
from pathlib import Path
import hashlib,json
for name, paths in [('history',[Path('evidence/run-004'),Path('docs/run-004'),Path('frontend/src/frozen/evidence/run-004')]),('sealed',[Path('contracts/src/v2'),Path('contracts/src/v22'),Path('contracts/artifacts-v2'),Path('contracts/test/fixtures/sentinel-vectors.json')])]:
 h=hashlib.sha256()
 for p in sorted(f for d in paths for f in (d.rglob('*') if d.is_dir() else [d]) if f.is_file() and f.name!='.DS_Store'):
  h.update(str(p).encode()+b'\0'+hashlib.sha256(p.read_bytes()).digest())
 print(name,h.hexdigest())
for contract,file in [('StrategyVaultV2','StrategyVaultV2'),('SentinelVault','SentinelSignalRouter')]:
 a=json.loads(Path(f'contracts/out/{file}.sol/{contract}.json').read_text())
 for k in ['bytecode','deployedBytecode','abi']:
  print(contract,k,hashlib.sha256(json.dumps(a[k],sort_keys=True).encode()).hexdigest())
