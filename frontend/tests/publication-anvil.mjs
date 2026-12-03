// Loaded by the local-only Foundry rehearsal after deploying isolated Anvil nodes.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { getAddress } from "viem";
const require = createRequire(import.meta.url);

export async function rehearsePublication({
  chain,
  base,
  lasna,
  vault,
  router,
  shard,
  pair,
  dex,
  cash,
  asset,
  yieldPool,
}) {
  for (const chain of [base, lasna])
    assert.equal(new URL(chain.endpoint).hostname, "127.0.0.1");
  const { assemble, json } = require("../.test-build/src/lib/product-compiler");
  const { initialDraft } = require("../.test-build/src/lib/product-session");
  const {
    liveOperation,
    checkSentinelAttachment,
  } = require("../.test-build/src/lib/workstation-live");
  const {
    DEPLOYED_CONTRACTS,
  } = require("../.test-build/src/lib/workstation-deployment");
  Object.assign(DEPLOYED_CONTRACTS, {
    ready: true,
    strategyVaultV2: getAddress(vault.address),
    sentinelSignalRouter: getAddress(router.address),
    lasnaCrossChainGuardian: getAddress(shard.address),
  });
  globalThis.window = {
    ethereum: {
      request: ({ method, params = [] }) => base.rpc(method, ...params),
    },
  };
  require("../.test-build/src/core/adapters/rpc").client = () => lasna.client;
  if (process.argv.includes("--workspace-anvil")) {
    const { serveWorkspace } = await import("./workspace-anvil.mjs");
    return serveWorkspace({chain,base,lasna,vault,router,shard,pair,dex,cash,asset,yieldPool, liveOperation,checkSentinelAttachment});
  }
  const soft = await base.deploy(
    "RehearsalVesting",
    [],
    "TriggerL1ShockRehearsal.s",
  );
  const terms = assemble(
    {
      ...initialDraft,
      pair: pair.address,
      amount: "60",
      external: false,
      skip: true,
      baseBlock: String(await base.client.getBlockNumber()),
    },
    {
      pair: pair.address,
      cash: cash.address,
      asset: asset.address,
      dex: dex.address,
      yieldPool: yieldPool.address,
      external: soft.address,
      softSource: soft.address,
      vault: vault.address,
    },
  );
  assert.equal(terms.issue, "");
  await cash.write("approve", vault.address, 0n);
  const account = getAddress(base.owner);
  const payload = [
    json(terms.compiled),
    String(terms.compiled.rules.maxTotalSpend),
    json(terms.binding),
  ];
  const approval = await liveOperation(account, "approve", "", ...payload);
  const created = await liveOperation(account, "create", "", ...payload);
  const binding = await liveOperation(account, "bind", created.id, ...payload);
  await base.rpc("anvil_mine", "0x60");
  await lasna.rpc("anvil_mine", "0x60");
  const inspect = () =>
    checkSentinelAttachment(account, BigInt(created.id), terms.binding);
  assert.equal((await inspect()).active, false);
  await shard.write(
    "attach",
    BigInt(created.id),
    1,
    terms.draft.policyHash,
    terms.binding,
  );
  await lasna.rpc("anvil_mine", "0x60");
  assert.equal((await inspect()).active, true);
  return {
    dataSource: "SIMULATED",
    approval: approval.hash,
    creation: created.hash,
    id: created.id,
    binding: binding.hash,
    attachment: "confirmed",
  };
}
