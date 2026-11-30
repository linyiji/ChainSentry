"""Use only eth_call / eth_estimateGas with ephemeral Guardian state on Lasna."""
import json
import os
import subprocess
import sys
from quote import NETWORKS
fixture = json.load(open(sys.argv[1]))
block = int(sys.argv[2])
net = NETWORKS['reactiveLasna']
url = os.getenv(net['rpcEnv']) or 'https://lasna-rpc.rnk.dev'
result = {'block':block,'dataSource':'SIMULATED','chainId':net['chainId'],'cases':{}}
for label in ['freeSystem','realSystem']:
    overrides=dict(fixture['overrides'])
    if label=='realSystem':
        overrides.pop(net['systemContract'])
    cases={}
    for name,method,gas in [('cap','eth_call',fixture['transaction']['gas']),('margin25','eth_call',hex(int(fixture['transaction']['gas'],16)-225000)),('relaxed','eth_call',hex(2000000)),('estimate','eth_estimateGas',hex(2000000))]:
        request={'jsonrpc':'2.0','id':1,'method':method,'params':[dict(fixture['transaction'],gas=gas),hex(block),overrides]}
        data=subprocess.check_output(['curl','--fail','--silent','--show-error','--max-time','30',
            '-H','Content-Type: application/json','--data-binary','@-',url],input=json.dumps(request),text=True)
        value=json.loads(data)
        cases[name]={'gasLimit':int(gas,16),'result':value.get('result'),'error':value.get('error')}
    result['cases'][label]=cases
print(json.dumps(result,indent=2))
