#!/usr/bin/env bash
# Default: simulate, never sign. --broadcast requires a separate D2 decision.
set -euo pipefail
cd "$(dirname "$0")/../../.."
rpc=${LASNA_RPC_URL:-https://lasna-rpc.rnk.dev}
net=$(jq -r .reactiveLasna.chainId config/networks.json)
sys=$(jq -r .reactiveLasna.systemContract config/networks.json)
payer=$(jq -r .reactiveLasna.strategyGuardian evidence/deployments.json)
owner=${DEPLOYER_ADDR:?Set DEPLOYER_ADDR to the public signer address}
amount=20000000000000000
mode=${1:---dry-run}
[[ "$mode" == --dry-run || "$mode" == --broadcast ]] || exit 2
[[ $(cast chain-id --rpc-url "$rpc") == "$net" ]]
block=$(cast block-number --rpc-url "$rpc")
read_credit() { cast call "$sys" "$1(address)(uint256)" "$payer" --block "$2" --rpc-url "$rpc" | awk '{print $1}'; }
debt=$(read_credit debt "$block")
reserves=$(read_credit reserves "$block")
echo "Lasna block=$block payer=$payer debt=$debt reserves=$reserves"
if [[ "$debt" == 0 ]]; then echo "Already settled"; exit 0; fi
python3 -c 'import sys;sys.exit(int(sys.argv[1])>int(sys.argv[2]))' "$debt" "$amount" || { echo "Debt exceeds this deposit" >&2; exit 1; }
args=("$sys" 'depositTo(address)' "$payer" --value "$amount" --from "$owner" --rpc-url "$rpc")
if [[ "$mode" == --dry-run ]]; then
  cast call "${args[@]}" --block "$block"
  cast estimate "${args[@]}" --block "$block"
  exit 0
fi
receipt=$(cast send "${args[@]}" --chain "$net" --account "${DEPLOYER_ACCOUNT:?Foundry keystore required}" --json)
jq -e '.status=="0x1" or .status==1' <<<"$receipt" >/dev/null
at=$(cast to-dec "$(jq -r .blockNumber <<<"$receipt")")
echo "receipt=$(jq -r .transactionHash <<<"$receipt") block=$at debt=$(read_credit debt "$at") reserves=$(read_credit reserves "$at")"
[[ $(read_credit debt "$at") == 0 ]]
