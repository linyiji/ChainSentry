"""Read-only price, balance and service tariff observation. All amounts are wei."""
import concurrent.futures
import datetime
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[3]
NETWORKS = json.loads((ROOT / 'config/networks.json').read_text())
DEPLOYMENTS = json.loads((ROOT / 'evidence/deployments.json').read_text())


def observe(name, provider, payer, owner):
    network = NETWORKS[name]
    url = os.getenv(network['rpcEnv']) or {
        'baseSepolia': 'https://sepolia.base.org', 'reactiveLasna': 'https://lasna-rpc.rnk.dev'
    }[name]

    def cast(*args):
        result = subprocess.check_output(['cast', *args, '--rpc-url', url], text=True, timeout=30)
        return result.strip()

    if int(cast('chain-id')) != network['chainId']:
        raise ValueError('RPC chain mismatch')
    header = json.loads(cast('rpc', 'eth_getBlockByNumber', 'latest', 'false'))
    height = int(header['number'], 16)
    block = ['--block', str(height)]

    def number(*args):
        return int(cast(*args).split()[0], 0)

    def field(sig, *args):
        return number('call', provider, sig, *args, *block)

    queries = {
        'gasPrice': lambda: number('gas-price'),
        'wallet': lambda: number('balance', owner, *block),
        'debt': lambda: field('debt(address)(uint256)', payer),
        'reserves': lambda: field('reserves(address)(uint256)', payer),
        'coefficientPer1000': lambda: field('_gasPriceCoeffPer1000()(uint256)'),
        'extraGas': lambda: field('_extraGas()(uint256)'),
        'maxChargeGas': lambda: field('_maxChargeGas()(uint256)'),
    }
    with concurrent.futures.ThreadPoolExecutor() as pool:
        pending = {k: pool.submit(v) for k, v in queries.items()}
        values = {k: f.result() for k, f in pending.items()}
    return dict(chainId=network['chainId'], block=height, timestamp=int(header['timestamp'],16),
                baseFee=int(header.get('baseFeePerGas') or '0x0',16),provider=provider,payer=payer,**values)


if __name__ == '__main__':
    owner = sys.argv[1]
    with concurrent.futures.ThreadPoolExecutor() as pool:
        base = pool.submit(observe,'baseSepolia',NETWORKS['baseSepolia']['callbackProxy'],DEPLOYMENTS['baseSepolia']['strategyVault'],owner)
        lasna = pool.submit(observe,'reactiveLasna',NETWORKS['reactiveLasna']['systemContract'],DEPLOYMENTS['reactiveLasna']['strategyGuardian'],owner)
        print(json.dumps({'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'owner':owner,'base':base.result(),'lasna':lasna.result()},indent=2))
