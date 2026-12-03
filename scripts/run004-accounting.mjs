// Read-only RPC collector for a new, independently funded Run 004B.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chains, client, networks, viem, json } from "./run004-rpc.mjs";
import { ABI, artifact, B, L, U, eq } from "./run004-operator.mjs";
import { runId, sameRun } from "./run004-paths.mjs";
import { readPayer } from "./sentinel-ops.mjs";
import { assertIdentities } from "./run004-release.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const roles = ["vault", "router", "sentinel", "primaryGuardian"];
const must = (ok, message) => {
  if (!ok) throw Error(message);
};
const read = (p) => JSON.parse(fs.readFileSync(p));
const save = (p, value) => {
  fs.writeFileSync(p + ".tmp", json(value) + "\n");
  fs.renameSync(p + ".tmp", p);
};
const plus = (rows, field) =>
  rows.reduce((sum, r) => sum + BigInt(r[field]), 0n);
const stages = [
  "deploy",
  "funding",
  "branchA",
  "branchB",
  "branchC",
  "cleanup",
];
function header(cfg) {
  return {
    runId: runId(cfg),
    dataSource: cfg.dataSource,
    ...Object.fromEntries(roles.map((k) => [k, cfg[k]])),
  };
}
async function heads(clients) {
  const rows = await Promise.all(
    chains.map(async ([{ chainId: id }]) => {
      must((await clients[id].getChainId()) === id, "wrong chain");
      const { number, hash, timestamp } = await clients[id].getBlock({
        blockTag: "finalized",
      });
      return [id, { number, hash, timestamp }];
    }),
  );
  return Object.fromEntries(rows);
}
export async function walletSnapshots(cfg, clients, blocks) {
  must(
    viem.isAddress(cfg.operator) &&
      viem.isAddress(cfg.strategyOwner) &&
      !eq(cfg.operator, cfg.strategyOwner),
    "independent owner required",
  );
  return Promise.all(
    [
      [U, cfg.operator],
      [B, cfg.operator],
      [L, cfg.operator],
      [B, cfg.strategyOwner],
    ].map(async ([chainId, address]) => {
      const blockNumber = BigInt(blocks[chainId].number),
        query = { address, blockNumber };
      return {
        chainId,
        address,
        blockNumber,
        nonce: await clients[chainId].getTransactionCount(query),
        balanceWei: await clients[chainId].getBalance(query),
      };
    }),
  );
}
async function payerBalances(cfg, clients, blocks) {
  return Promise.all(
    [
      [B, cfg.router, networks.baseSepolia.callbackProxy],
      [L, cfg.sentinel, networks.reactiveLasna.systemContract],
      [L, cfg.primaryGuardian, networks.reactiveLasna.systemContract],
    ].map(async ([id, payer, provider]) => {
      const row = await readPayer(
        clients[id],
        id,
        payer,
        provider,
        BigInt(blocks[id].number),
        0n,
      );
      return {
        ...row,
        netCreditWei: row.nativeBalance + row.reserves - row.debt,
      };
    }),
  );
}
// Compare every runtime byte except compiler-declared immutables. Resolve link slots to the
// actual on-chain address and verify each linked library against its own compiled artifact.
export async function verifyCode(
  c,
  address,
  blockNumber,
  name,
  file = name,
  library = false,
) {
  const expected = artifact(name, file).deployedBytecode;
  const code = await c.getCode({ address, blockNumber });
  must(
    code && code.length > 2 && expected.object.length === code.length,
    "runtime length mismatch " + name,
  );
  let object = expected.object.slice(2);
  const replace = (at, len, value) => {
    object = object.slice(0, at * 2) + value + object.slice((at + len) * 2);
  };
  for (const [source, libs] of Object.entries(expected.linkReferences ?? {})) {
    for (const [lib, refs] of Object.entries(libs)) {
      const bound = code.slice(
        2 + refs[0].start * 2,
        2 + (refs[0].start + 20) * 2,
      );
      await verifyCode(
        c,
        "0x" + bound,
        blockNumber,
        lib,
        path.basename(source, ".sol"),
        true,
      );
      for (const ref of refs) replace(ref.start, ref.length, bound);
    }
  }
  for (const group of Object.values(expected.immutableReferences ?? {}))
    for (const { start, length } of group)
      replace(
        start,
        length,
        code.slice(2 + start * 2, 2 + (start + length) * 2),
      );
  if (library && object.startsWith("73" + "00".repeat(20)))
    replace(1, 20, address.toLowerCase().slice(2));
  must(eq("0x" + object, code), "compiled runtime mismatch " + name);
  return { codeHash: viem.keccak256(code), byteSize: (code.length - 2) / 2 };
}
export async function manifest(cfg, clients, blocks) {
  const runtime = [];
  const executionTargets = {
    pair: cfg.policy.pair, cash: cfg.policy.tokenIn, asset: cfg.policy.tokenOut,
    dex: cfg.policy.adapter, yieldPool: cfg.rounds.find(r => r.branch === "B")?.source,
    softSource: cfg.rounds.find(r => r.branch === "C")?.softSource,
  };
  for (const [chainId, label, name, file] of [
    [B, "vault", "SentinelVault", "SentinelSignalRouter"],
    [B, "router", "SentinelSignalRouter"],
    [L, "sentinel", "CrossChainSentinelReactive"],
    [L, "primaryGuardian", "PoolGuardianReactiveV2"],
    [B, "cash", "MockERC20"], [B, "asset", "MockERC20"],
    [B, "pair", "TestAMMPair"], [B, "dex", "UniswapV2Adapter"],
    [B, "yieldPool", "MockERC4626YieldVault"],
    [B, "softSource", "RehearsalVesting", "TriggerL1ShockRehearsal.s"],
    [U, "originPool", "RehearsalPool", "TriggerL1ShockRehearsal.s"],
    [U, "originVesting", "RehearsalVesting", "TriggerL1ShockRehearsal.s"],
  ]) {
    const address = executionTargets[label] ?? cfg[label],
      block = blocks[chainId];
    runtime.push({
      chainId,
      label,
      address,
      block: block.number,
      blockHash: block.hash,
      ...(await verifyCode(
        clients[chainId],
        address,
        block.number,
        name,
        file,
      )),
    });
  }
  const bindings = [];
  for (const [chainId, target, method, expected] of [
    [B, "vault", "registry", cfg.router],
    [B, "router", "vault", cfg.vault],
    [B, "router", "_CALLBACK_SENDER", cfg.primaryGuardian],
    [B, "router", "_SERVICE_PROVIDER", networks.baseSepolia.callbackProxy],
    [B, "router", "sentinel", cfg.sentinel],
    [L, "primaryGuardian", "vault", cfg.vault],
    [L, "primaryGuardian", "registry", cfg.router],
    [L, "sentinel", "router", cfg.router],
    [L, "sentinel", "vault", cfg.vault],
    [
      L,
      "sentinel",
      "callbackGas",
      networks.baseSepolia.defaultCallbackGasLimit,
    ],
    [
      L,
      "primaryGuardian",
      "callbackGas",
      networks.baseSepolia.primaryGuardianCallbackGasLimit,
    ],
  ]) {
    const address = cfg[target],
      abi = viem.parseAbi([
        "function " +
          method +
          "() view returns (" +
          (method === "callbackGas" ? "uint64" : "address") +
          ")",
      ]);
    const observed = await clients[chainId].readContract({
      abi,
      address,
      functionName: method,
      blockNumber: blocks[chainId].number,
    });
    must(eq(observed, expected), "binding mismatch " + method);
    bindings.push({ address, method, observed });
  }
  return { ...header(cfg), runtime, bindings };
}
export function reconcile(open, close, transactions) {
  return open.map((o) => {
    const w = close.find(
      (w) => w.chainId === o.chainId && eq(w.address, o.address),
    );
    must(w, "missing closing wallet");
    const rows = transactions.filter((t) => t.chainId === w.chainId);
    const sent = rows
      .filter((t) => eq(t.sender, w.address))
      .sort((a, b) => a.nonce - b.nonce);
    must(
      sent.length === w.nonce - o.nonce &&
        sent.every((t, i) => t.nonce === o.nonce + i),
      "incomplete wallet nonce interval",
    );
    const fees = plus(sent, "nativeFeeWei"),
      out = plus(
        sent.filter((t) => t.status === 1),
        "valueWei",
      );
    const incoming = plus(
      rows.filter((t) => t.status === 1 && eq(t.to, w.address)),
      "valueWei",
    );
    return {
      chainId: o.chainId,
      address: o.address,
      openingBlock: o.blockNumber,
      closingBlock: w.blockNumber,
      openingNonce: o.nonce,
      closingNonce: w.nonce,
      openingWei: o.balanceWei,
      closingWei: w.balanceWei,
      transactionFeesWei: fees,
      outgoingValueWei: out,
      receivedWei: incoming,
      unattributedDeltaWei:
        BigInt(w.balanceWei) - BigInt(o.balanceWei) + fees + out - incoming,
    };
  });
}
export async function buildLedger(
  cfg,
  clients,
  opening,
  blocks,
  raw,
  end,
  inventory,
) {
  const refs = new Map(),
    add = (id, hash, stage) => {
      must(
        stages.includes(stage) && clients[id] && /^0x[\da-f]{64}$/i.test(hash),
        "bad transaction inventory",
      );
      const key = id + ":" + hash.toLowerCase();
      if (!refs.has(key)) refs.set(key, { id, hash, stage });
    };
  for (const t of inventory.transactions) add(t.chainId, t.txHash, t.stage);
  for (const r of raw.rounds)
    for (const x of r.receipts)
      add(x.chain, x.receipt.transactionHash, "branch" + r.branch);
  const cap = BigInt(cfg.logChunkBlocks ?? 500);
  must(cap > 0n && cap <= 5000n, "log chunk size");
  for (const [idx, [{ chainId: id }]] of chains.entries()) {
    const addresses =
      id === U
        ? [cfg.originPool, cfg.originVesting]
        : id === L
          ? [cfg.sentinel, cfg.primaryGuardian]
          : [
              cfg.router,
              cfg.vault,
              cfg.policy.pair,
              ...cfg.rounds
                .map((r) => r.source)
                .filter((a) => cfg.allowedSources[B]?.some((v) => eq(a, v))),
            ];
    for (
      let fromBlock = BigInt(opening.heads[id].number) + 1n;
      fromBlock <= blocks[id].number;
      fromBlock += cap
    ) {
      const toBlock =
        fromBlock + cap - 1n > blocks[id].number
          ? blocks[id].number
          : fromBlock + cap - 1n;
      for (const l of await clients[id].getLogs({
        address: [...new Set(addresses)],
        fromBlock,
        toBlock,
      })) {
        const round = raw.rounds.find(
          (r) =>
            r.startBlocks &&
            r.endBlocks &&
            l.blockNumber >= BigInt(r.startBlocks[idx]) &&
            l.blockNumber <= BigInt(r.endBlocks[idx]),
        );
        if (round) add(id, l.transactionHash, "branch" + round.branch);
        else
          must(
            refs.has(id + ":" + l.transactionHash.toLowerCase()),
            "classify extra receipt in run inventory: " + l.transactionHash,
          );
      }
    }
  }
  const transactions = [],
    claims = [],
    fills = [];
  const deposits = await payerBalances(cfg, clients, opening.heads);
  for (const { id, hash, stage } of refs.values()) {
    const c = clients[id],
      receipt = await c.request({
        method: "eth_getTransactionReceipt",
        params: [hash],
      }),
      tx = await c.request({
        method: "eth_getTransactionByHash",
        params: [hash],
      });
    must(receipt && tx, "missing receipt or transaction");
    const n = BigInt(receipt.blockNumber);
    must(
      n > BigInt(opening.heads[id].number) && n <= blocks[id].number,
      "foreign receipt window",
    );
    const block = await c.getBlock({ blockNumber: n });
    must(
      eq(block.hash, receipt.blockHash) && eq(tx.blockHash, block.hash),
      "orphaned receipt",
    );
    const price =
      receipt.effectiveGasPrice ??
      tx.gasPrice ??
      (tx.maxFeePerGas != null && block.baseFeePerGas != null
        ? BigInt(tx.maxFeePerGas) <
          block.baseFeePerGas + BigInt(tx.maxPriorityFeePerGas)
          ? BigInt(tx.maxFeePerGas)
          : block.baseFeePerGas + BigInt(tx.maxPriorityFeePerGas)
        : null);
    must(price != null, "missing effective inclusion gas price");
    const status = Number(receipt.status),
      value = BigInt(tx.value);
    const t = {
      chainId: id,
      txHash: hash,
      stage,
      blockNumber: n,
      blockHash: block.hash,
      sender: tx.from,
      to: tx.to,
      nonce: Number(tx.nonce),
      status,
      gasUsed: BigInt(receipt.gasUsed),
      effectiveGasPrice: BigInt(price),
      l1Fee: receipt.l1Fee == null ? null : BigInt(receipt.l1Fee),
      valueWei: value,
      nativeFeeWei:
        BigInt(receipt.gasUsed) * BigInt(price) + BigInt(receipt.l1Fee ?? 0),
    };
    if (status === 1 && value > 0n)
      for (const p of deposits.filter((p) => p.chainId === id)) {
        const call = viem.encodeFunctionData({
          abi: viem.parseAbi(["function depositTo(address)"]),
          functionName: "depositTo",
          args: [p.payer],
        });
        if (eq(tx.to, p.payer) || (eq(tx.to, p.provider) && eq(tx.input, call)))
          t.depositPayer = p.payer;
      }
    if (id === B && status === 1)
      for (const log of receipt.logs.filter((l) => eq(l.address, cfg.vault))) {
        let d;
        try {
          d = viem.decodeEventLog({ abi: ABI.vault, ...log });
        } catch {
          continue;
        }
        if (d.eventName === "FundsClaimed")
          claims.push({
            id: String(d.args.id),
            owner: d.args.owner,
            inputToken: cfg.policy.tokenIn,
            outputToken: cfg.policy.tokenOut,
            principalAndYieldRaw: d.args.principalAndYield,
            outputRaw: d.args.output,
            txHash: hash,
            logIndex: Number(log.logIndex),
          });
        if (d.eventName === "DcaExecuted")
          fills.push({
            id: String(d.args.meta.strategyId),
            grossRaw: d.args.meta.grossRaw,
            netRaw: d.args.meta.netRaw,
            feeRaw: d.args.meta.feeRaw,
            outputRaw: d.args.meta.assetOutRaw,
            txHash: hash,
            logIndex: Number(log.logIndex),
          });
      }
    transactions.push(t);
  }
  const wallets = reconcile(
    opening.wallets,
    await walletSnapshots(cfg, clients, blocks),
    transactions,
  );
  const closing = await payerBalances(cfg, clients, blocks);
  const payers = closing.map((p, i) => {
    const depositPrincipalWei = plus(
      transactions.filter(
        (t) => eq(t.depositPayer, p.payer) && t.chainId === p.chainId,
      ),
      "valueWei",
    );
    return {
      chainId: p.chainId,
      payer: p.payer,
      provider: p.provider,
      opening: deposits[i],
      closing: p,
      depositPrincipalWei,
      netServiceConsumedWei:
        deposits[i].netCreditWei + depositPrincipalWei - p.netCreditWei,
    };
  });
  const oneTimeDeployFeesWei = Object.fromEntries(
    chains.map(([{ chainId: id }]) => [
      id,
      plus(
        transactions.filter((t) => t.stage === "deploy" && t.chainId === id),
        "nativeFeeWei",
      ),
    ]),
  );
  const attemptedRoundUnitEconomics = [];
  for (const r of raw.rounds) {
    if (!r.startBlocks || !r.endBlocks) {
      attemptedRoundUnitEconomics.push({
        label: r.label,
        branch: r.branch,
        complete: r.complete,
        costsByChain: {},
        reason: "missing observation boundary",
      });
      continue;
    }
    const bounds = (side) =>
      Object.fromEntries(
        chains.map(([{ chainId: id }], i) => [
          id,
          { number: BigInt(r[side][i]) },
        ]),
      );
    const left = bounds("startBlocks"),
      right = bounds("endBlocks");
    const start = await payerBalances(cfg, clients, left),
      stop = await payerBalances(cfg, clients, right);
    const costsByChain = {};
    for (const [{ chainId: id }] of chains) {
      const period = transactions.filter(
        (t) =>
          t.chainId === id &&
          t.blockNumber > left[id].number &&
          t.blockNumber <= right[id].number,
      );
      const direct = period.filter((t) =>
        wallets.some((w) => w.chainId === id && eq(w.address, t.sender)),
      );
      const serviceWei = start.reduce(
        (sum, p, i) =>
          p.chainId !== id
            ? sum
            : sum +
              p.netCreditWei -
              stop[i].netCreditWei +
              plus(
                period.filter((t) => eq(t.depositPayer, p.payer)),
                "valueWei",
              ),
        0n,
      );
      const directFeesWei = plus(direct, "nativeFeeWei");
      costsByChain[id] = {
        startExclusive: left[id].number,
        endInclusive: right[id].number,
        directFeesWei,
        serviceWei,
        totalWei: directFeesWei + serviceWei,
      };
    }
    attemptedRoundUnitEconomics.push({
      branch: r.branch,
      label: r.label,
      complete: r.complete,
      costsByChain,
    });
  }
  const settled =
    end.strategies.every((s) => claims.some((c) => eq(c.id, s.id))) &&
    wallets.every((w) => w.unattributedDeltaWei === 0n) &&
    payers.every((p) => p.closing.debt === 0n && p.netServiceConsumedWei >= 0n);
  return {
    ...header(cfg),
    status: settled ? "FINAL" : "UNRECONCILED",
    transactions,
    wallets,
    payers,
    claims,
    fills,
    finalPositions: end.strategies,
    attemptedRoundUnitEconomics,
    oneTimeDeployFeesWei,
    currencyByChain: { [B]: "ETH", [L]: "lREACT", [U]: "ETH" },
  };
}
async function main() {
  const [cmd, file] = process.argv.slice(2),
    cfg = read(file);
  must(
    runId(cfg) === "run-004b" && cfg.dataSource === "ONCHAIN_LIVE",
    "explicit live Run 004B config required",
  );
  const dir = path.join(root, "evidence", runId(cfg));
  fs.mkdirSync(dir, { recursive: true });
  const load = (name) => {
    const item = read(path.join(dir, name + ".json"));
    sameRun(cfg, item);
    must(item.dataSource === "ONCHAIN_LIVE", "live inputs required");
    return item;
  };
  const clients = Object.fromEntries(
    chains.map((entry) => [
      entry[0].chainId,
      client(entry, cfg.rpcEnv?.[entry[0].chainId]),
    ]),
  );
  const blocks = await heads(clients),
    output = (name) => path.join(dir, name + ".json");
  if (cmd === "open") {
    const value = {
      runId: cfg.runId,
      dataSource: "ONCHAIN_LIVE",
      heads: blocks,
      wallets: await walletSnapshots(cfg, clients, blocks),
    };
    fs.writeFileSync(output("opening"), json(value) + "\n", { flag: "wx" });
    return;
  }
  if (cmd === "verify") {
    save(output("verified-deployment"), await manifest(cfg, clients, blocks));
    return;
  }
  must(
    cmd === "close",
    "usage: run004-accounting.mjs open|verify|close config",
  );
  const raw = load("benchmark-raw"),
    end = load("terminal"),
    inventory = load("transaction-inventory"),
    opening = load("opening");
  const journal = path.join(dir, "operator-receipts.jsonl");
  if (fs.existsSync(journal))
    for (const line of fs
      .readFileSync(journal, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)) {
      const entry = JSON.parse(line);
      assertIdentities(cfg, entry);
      must(entry.dataSource === "ONCHAIN_LIVE", "foreign journal");
      inventory.transactions.push(entry);
    }
  for (const record of [raw, end, inventory, load("verified-deployment")])
    assertIdentities(cfg, record);
  for (const [{ chainId: id }] of chains)
    must(
      eq(
        (
          await clients[id].getBlock({
            blockNumber: BigInt(opening.heads[id].number),
          })
        ).hash,
        opening.heads[id].hash,
      ),
      "opening reorg",
    );
  must(
    end.payers.every(
      (p) => BigInt(p.blockNumber) <= blocks[p.chainId].number,
    ) && BigInt(end.filterBlock) <= blocks[L].number,
    "terminal observations await finality",
  );
  const ledger = await buildLedger(
    cfg,
    clients,
    opening,
    blocks,
    raw,
    end,
    inventory,
  );
  save(output("cost-ledger"), ledger);
  must(
    ledger.status === "FINAL",
    "accounting incomplete; inspect cost-ledger.json",
  );
  save(output("finalized-close"), {
    ...end,
    heads: blocks,
    blockTag: "finalized",
  });
  const report = path.join(root, "docs", cfg.runId, "BENCHMARK.md"),
    marker = "\n## On-chain cost and settlement\n";
  const summary = chains
    .map(
      ([{ chainId: id }]) =>
        "| " +
        [
          id,
          ledger.oneTimeDeployFeesWei[id],
          plus(
            ledger.payers.filter((p) => p.chainId === id),
            "netServiceConsumedWei",
          ),
        ].join(" | ") +
        " |",
    )
    .join("\n");
  saveReport(report, marker, summary, ledger);
}
function saveReport(file, marker, rows, ledger) {
  const body =
    fs.readFileSync(file, "utf8").split(marker)[0] +
    marker +
    "\n| Chain | Deployment fee (wei) | Service consumption (wei) |\n|---|---:|---:|\n" +
    rows +
    "\n\n" +
    ledger.transactions.length +
    " receipts reconciled. See [per-token claims and realized fills](../../evidence/run-004b/cost-ledger.json).\n";
  fs.writeFileSync(file + ".tmp", body);
  fs.renameSync(file + ".tmp", file);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await main();
