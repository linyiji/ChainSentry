"""Verify the real V1 service on a private fork. Never signs or sends to upstream."""
import json
import os
import re
import subprocess
import sys
from quote import NETWORKS, DEPLOYMENTS

owner, height = sys.argv[1:]
network = NETWORKS['reactiveLasna']
upstream = os.getenv(network['rpcEnv']) or 'https://lasna-rpc.rnk.dev'
system = network['systemContract']
payer = DEPLOYMENTS['reactiveLasna']['strategyGuardian']
process = subprocess.Popen(['anvil','--hardfork','cancun','--host','127.0.0.1','--port','0',
                            '--fork-url',upstream,'--fork-block-number',str(int(height))],
                           stdout=subprocess.PIPE, text=True)
try:
    for line in process.stdout:
        match = re.search(r'Listening on (127\.0\.0\.1:\d+)',line)
        if match:
            endpoint='http://'+match[1]
            break
    else:
        raise RuntimeError('Private fork did not start')

    def cast(*args):
        return subprocess.check_output(['cast',*args,'--rpc-url',endpoint],text=True,timeout=60).strip()

    def credit(field):
        return int(cast('call',system,field+'(address)(uint256)',payer).split()[0])

    assert int(cast('chain-id')) == network['chainId']
    assert int(cast('block-number')) == int(height)
    cast('rpc','evm_mine')  # Supply Cancun header fields omitted by Lasna historical RPC.
    before, reserves = credit('debt'), credit('reserves')
    amount = 2*10**16
    if before > amount:
        raise ValueError('Debt exceeds deposit')
    if before:
        cast('rpc','anvil_impersonateAccount',owner)
        data = subprocess.check_output(['cast','calldata','depositTo(address)',payer],text=True).strip()
        tx = {'from':owner,'to':system,'data':data,'value':hex(amount),'gas':hex(200000),
              'gasPrice':hex(int(cast('gas-price')))}
        tx_hash = json.loads(cast('rpc','eth_sendTransaction',json.dumps(tx)))
        receipt = json.loads(cast('receipt',tx_hash,'--json'))
        assert int(receipt['status'],16)==1
        assert credit('debt')==0 and credit('reserves')==reserves+amount-before
        print(json.dumps(dict(dataSource='SIMULATED',forkBlock=int(height),debtBefore=before,
                              debtAfter=0,reservesAfter=credit('reserves'),gas=int(receipt['gasUsed'],16))))
    else:
        print('Already settled at fork block')
finally:
    process.terminate()
    process.wait(timeout=10)
