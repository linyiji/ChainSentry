#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sizes=$(mktemp)
trap 'rm -f "$sizes"' EXIT
(cd contracts && NO_COLOR=1 forge build --sizes) >"$sizes"
python3 - "$sizes" <<'PY'
import json,pathlib,re,subprocess,sys
P=pathlib.Path
errors=[]
rows=re.findall(r'^\|\s*(\w+)\s*\|\s*([\d,]+)\s*\|',P(sys.argv[1]).read_text(),re.M)
sizes={k:int(n.replace(',','')) for k,n in rows}
for k,n in rows:
    if int(n.replace(',',''))>=24576: errors.append('EIP-170: '+k)
for k,expected in [('SentinelVault',24534),('StrategyVaultV2',24419)]:
    if sizes.get(k)!=expected: errors.append('sealed size mismatch: '+k)
# Linked libraries can be absent from the textual sizes table. Link slots occupy
# exactly 20 bytes in the compiler object even before address substitution.
for name in ("StrategyVaultV3","SentinelRouterV3","BindingSentinelV3","ExecutionLibV3","YieldRecoveryLibV3","PolicyLibV3","SharedFeePoolV3"):
    obj=json.loads(P(f'contracts/out/{name}.sol/{name}.json').read_text())['deployedBytecode']['object']
    size=(len(obj)-2)//2
    if not 0 < size < (18000 if name=="StrategyVaultV3" else 24576): errors.append("V3 runtime size: "+name+" "+str(size))
# Exhaustively inventory direct Base block-height reads. Only these coordinate uses are approved.
for file in P('contracts/src').rglob('*.sol'):
    if 'guardian' in file.parts or 'reactive' in file.parts or 'Reactive' in file.name: continue
    code=re.sub(r'//[^\n]*|/\*[\s\S]*?\*/','',file.read_text())
    if file.name=='StrategyVaultV2.sol':
        code=re.sub(r'\b(h\.atBlock|a\.startBlock)\s*=\s*block\.number\s*;', '',code)
    if file.name=='SentinelSignalRouter.sol':
        code=code.replace('Reading(bytes32(uint256(s.source.sourceKind)), s.observedValue, block.number)','')
    if re.search(r'\bblock\s*\.\s*number\b|\bnumber\s*\(\s*\)',code):errors.append('unreviewed Base height use: '+str(file))
for f in ['config/networks.json','frontend/src/frozen/config/networks.json']:
    if any(n.get('chainId')==421614 and n.get('liveOrigin',True) for n in json.loads(P(f).read_text()).values()):errors.append('unsupported live origin: '+f)
for f in [P('scripts/sentinel-ops.mjs'),*P('scripts').glob('run004-*.mjs')]:
    if '.test.' not in f.name and re.search(r'\b421_?614\b',f.read_text()):errors.append('unexpected chain literal in '+str(f))
def git(*args):return subprocess.check_output(['git',*args])
# Build the quoted JSON field names at runtime so the scanner can scan its own source.
wallet_fields = [b'"' + key + b'"' for key in (b'ciphertext', b'kdfparams')]
# Scan the index content rather than the (possibly different) working copy.
for raw in git('diff','--cached','--name-only','--diff-filter=ACMR','-z').split(b'\0'):
    if not raw:continue
    f=raw.decode();name=P(f).name.lower()
    if ((name=='.env' or name.startswith('.env.')) and name not in ('.env.example','.env.sample')) or re.search(r'(^|/)(keystores?|operator[-_]keys?)(/|$)|\.(pem|p12|key)$',f,re.I):
        errors.append('staged credential path: '+f);continue
    content=git('show',':'+f)
    if re.search(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:private[ _-]?key|secret[ _-]?key)[\x22\x27\s:=]+(?:0x)?[0-9a-f]{64}\b',content,re.I) or all(field in content for field in wallet_fields):
        errors.append('credential pattern in staged file: '+f)
if errors:sys.exit('\n'.join(errors))
print(f'PASS: Base height inventory, live origin list, staged credential checks, {len(rows)} runtime sizes; SentinelVault={sizes["SentinelVault"]} B.')
PY
