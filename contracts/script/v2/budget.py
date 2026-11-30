"""Reprice one local rehearsal at the recorded RPC blocks; no writes to either chain."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import json
import subprocess
import sys

from quote import ROOT, NETWORKS, DEPLOYMENTS
import os

q, run = [json.load(open(path)) for path in sys.argv[1:]]
fees = defaultdict(int)
def read(chain, *args):
    net = NETWORKS['baseSepolia' if chain=='base' else 'reactiveLasna']
    url = os.getenv(net['rpcEnv']) or ('https://sepolia.base.org' if chain=='base' else 'https://lasna-rpc.rnk.dev')
    return subprocess.check_output(['cast',args[0],'--rpc-url',url,*map(str,args[1:])],text=True,timeout=60).strip().split()[0]

def cost(chain, g):
    return g*q[chain]['gasPrice']

def service(chain, g):
    n=q[chain]
    return (g+n['extraGas'])*max(n['gasPrice'],n['baseFee'])*n['coefficientPer1000']//1000

archive=ROOT/'evidence/runs/run-003-full-mvp'
history=json.loads((archive/'deployment-receipts.json').read_text())
history_base=sum(int(r['receipt']['gasUsed'],16)*int(r['receipt']['effectiveGasPrice'],16)+int(r['receipt'].get('l1Fee','0x0'),16) for r in history if r['chain']==84532)
for t in run['transactions']:
    chain,group,gas=t['chain'],t['group'],int(t['gas'])
    fees[chain+'/'+group]+=service(chain,gas) if group in ('react','callback') else cost(chain,gas)
# Quote the real Guardian creation initcode independently of Anvil's gas schedule.
abi_args=subprocess.check_output(['cast','abi-encode','constructor(uint256,address,uint256,uint64)',str(q['base']['chainId']),NETWORKS['reactiveLasna']['cronEmitter'],NETWORKS['reactiveLasna']['cron100Topic0'],'1000000'],text=True).strip()
init=json.loads((ROOT/'contracts/out/PoolGuardianReactiveV2.sol/PoolGuardianReactiveV2.json').read_text())['bytecode']['object']+abi_args[2:]
deploy_gas=int(read('lasna','estimate','--from',q['owner'],'--block',q['lasna']['block'],'--create',init))
fees['lasna/deploy']=cost('lasna',deploy_gas)
# Empty recipient approximates a freshly deployed V2 payer before any credit.
empty='0x0000000000000000000000000000000000001234'
estimates={}
for chain,payer,value,label in [('base',empty,10**14,'v2Deposit'),('lasna',empty,4*10**17,'v2Deposit'),('lasna',q['lasna']['payer'],2*10**16,'v1Deposit')]:
    n=q[chain]
    g=int(read(chain,'estimate',n['provider'],'depositTo(address)',payer,'--from',q['owner'],'--value',value,'--block',n['block']))
    fees[chain+'/'+label]=cost(chain,g)
    estimates[chain+'/'+label]=g
# Bound Base data fees using GasPriceOracle at the pinned block; allow 128 B for signed envelope.
sizes=[t['bytes']+128 for t in run['transactions'] if t['chain']=='base' and t['group'] in ('owner','deploy')]+[36+128]
def l1(size):
    return int(read('base','call','0x420000000000000000000000000000000000000F','getL1FeeUpperBound(uint256)(uint256)',size,'--block',q['base']['block']))
unique=sorted(set(sizes))
with ThreadPoolExecutor(max_workers=4) as pool:
    l1bounds=dict(zip(unique,pool.map(l1,unique)))
fees['base/L1Bound']=sum(l1bounds[size] for size in sizes)
op_total=int(read('base','call','0x420000000000000000000000000000000000000F','getOperatorFee(uint256)(uint256)',0,'--block',q['base']['block']))
op_max=int(read('base','call','0x420000000000000000000000000000000000000F','getOperatorFee(uint256)(uint256)',16000000,'--block',q['base']['block']))
assert op_total==op_max==0,'Operator fee now nonzero; reprice per transaction'
# 6 x 1M requested callback gas: conservatively count the full limit PLUS K per delivery.
n_callbacks=sum(t['group']=='callback' for t in run['transactions'])
proxy_reserve=n_callbacks*service('base',1000000)
base_wallet=sum(fees[k] for k in ('base/deploy','base/owner','base/L1Bound','base/v2Deposit'))+proxy_reserve
lasna_wallet=sum(v for k,v in fees.items() if k.startswith('lasna/'))+2*10**16
eth=lambda v: str(Decimal(v)/10**18)
print(json.dumps(dict(unit='native token per chain',source='ESTIMATED',archivedBaseDeployment=eth(history_base),deployGasEstimate=deploy_gas,depositGasEstimates=estimates,fees={k:eth(v) for k,v in fees.items()},proxyConditionalReserve=eth(proxy_reserve),baseWallet=eth(base_wallet),lasnaWalletHypothetical=eth(lasna_wallet),firstStartCap=run['firstStartCap']),indent=2))
