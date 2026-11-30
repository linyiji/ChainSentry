// Read-only by default. Only an explicit --submit invokes the operator's Foundry keystore.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const require = createRequire(
  new URL("../frontend/package.json", import.meta.url),
);
const {
  createPublicClient,
  http,
  getAddress,
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbi,
  isAddressEqual,
} = require("viem");
const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const networks = json("../config/networks.json");
const artifact = (file, name) =>
  json(`../contracts/out/${file}.sol/${name}.json`).abi;
const routerAbi = artifact("SentinelSignalRouter", "SentinelSignalRouter");
const shardAbi = artifact(
  "CrossChainSentinelReactive",
  "CrossChainSentinelReactive",
);
const vaultAbi = artifact("StrategyVaultV2", "StrategyVaultV2");
const reservesAbi = parseAbi([
  "function getReserves() view returns(uint112,uint112)",
]);
const bankAbi = parseAbi([
  "function reserves(address) view returns(uint256)",
  "function debt(address) view returns(uint256)",
]);
const base = networks.baseSepolia.chainId,
  lasna = networks.reactiveLasna.chainId;
const item = (abi, name) => abi.find((i) => i.name === name);
const sourceType = item(shardAbi, "attach").inputs[3];
const signalType = item(shardAbi, "retry").inputs[0];
const routeType = signalType.components.find((i) => i.name === "source");
const hash = (types, values) => keccak256(encodeAbiParameters(types, values));
const t = (type) => ({ type });
export const commitment = (core, sources) =>
  hash([t("bytes32"), t("bytes32")], [core, hash([sourceType], [sources])]);
export const signalKey = (router, s) =>
  hash(
    [
      t("address"),
      t("uint256"),
      t("uint256"),
      t("uint256"),
      t("uint256"),
      t("uint32"),
      routeType,
    ],
    [
      router,
      s.source.originChainId,
      s.originTx,
      s.originIndex,
      s.strategyId,
      s.version,
      s.source,
    ],
  );
const stringify = (value) =>
  JSON.stringify(
    value,
    (_, v) => (typeof v === "bigint" ? v.toString() : v),
    2,
  );
const eq = isAddressEqual;

const liveOrigins = new Set(Object.values(networks).filter(n => n.liveOrigin).map(n => n.chainId));
function requireLiveOrigin(chainId) {
  if (!liveOrigins.has(Number(chainId))) throw Error("unsupported live origin " + chainId);
}

export async function verifyAnchor(
  source,
  client,
  allowed,
  finality = "finalized",
) {
  requireLiveOrigin(source.originChainId);
  if (!["finalized", "safe"].includes(finality))
    throw Error("invalid origin finality policy");
  if (!allowed.some((a) => eq(a, source.sourceContract)))
    throw Error("origin source not approved by operator");
  const height = BigInt(source.startAfterBlock);
  const finalized = await client.getBlock({ blockTag: finality });
  if (height > finalized.number) throw Error("anchor not finalized");
  const block = await client.getBlock({ blockNumber: height });
  const address = source.sourceContract;
  const code = await client.getCode({ address, blockNumber: height });
  if (!code || code === "0x")
    throw Error("no source code at anchor");
  if (source.sourceKind === 0 || source.sourceKind === 2) {
    const [x, y] = await client.readContract({
      address,
      abi: reservesAbi,
      functionName: "getReserves",
      blockNumber: height,
    });
    if (
      x === 0n ||
      y === 0n ||
      (source.sourceKind === 0
        ? x !== source.reference0 || y !== source.reference1
        : x * source.reference1 !== y * source.reference0)
    )
      throw Error("anchor reserves or peg ratio mismatch");
  }
  if ((await client.getBlock({ blockNumber: height })).hash !== block.hash)
    throw Error("anchor changed");
  return block.hash;
}

export async function readPayer(
  c,
  chainId,
  payer,
  provider,
  blockNumber,
  target,
  rpcEnv = chainId === base ? networks.baseSepolia.rpcEnv : networks.reactiveLasna.rpcEnv,
) {
  if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(rpcEnv)) throw Error("invalid RPC environment variable name");
  if (target < 0n) throw Error("negative reserve target");
  const read = (functionName) =>
    c.readContract({
      address: provider,
      abi: bankAbi,
      functionName,
      args: [payer],
      blockNumber,
    });
  const [nativeBalance, reserves, debt] = await Promise.all([
    c.getBalance({ address: payer, blockNumber }),
    read("reserves"),
    read("debt"),
  ]);
  const value = debt + (target > reserves ? target - reserves : 0n);
  return {
    chainId,
    blockNumber,
    payer,
    provider,
    nativeBalance,
    reserves,
    debt,
    target,
    value,
    command: value
      ? `cast send ${provider} 'depositTo(address)' ${payer} --value ${value} --chain ${chainId} --rpc-url "$${rpcEnv}" --account "$OPERATOR_ACCOUNT"`
      : null,
  };
}

async function logs(client, address, abi, name, from, to) {
  const result = [];
  for (let lo = from; lo <= to; lo += 1000n) {
    const page = await client.getLogs({
      address,
      event: item(abi, name),
      fromBlock: lo,
      toBlock: lo + 999n > to ? to : lo + 999n,
      strict: true,
    });
    result.push(...page);
  }
  return result.sort((a, b) =>
    a.blockNumber === b.blockNumber
      ? a.logIndex - b.logIndex
      : a.blockNumber < b.blockNumber
        ? -1
        : 1,
  );
}
const read = (client, address, abi, functionName, args = [], blockNumber) =>
  client.readContract({ address, abi, functionName, args, blockNumber });

export async function chooseShard(shards, stats, version, expected) {
  let candidate;
  for (const shard of shards) {
    const info = await stats(shard);
    if (info.version === version) {
      if (info.commitment !== expected)
        throw Error("existing shard has different commitment");
      return { shard, existing: true };
    }
    if (info.version > version || info.closed >= version)
      throw Error("retired binding");
    if (!candidate && info.eligible) candidate = shard;
  }
  if (!candidate) throw Error("no authorized shard with sufficient capacity");
  return { shard: candidate, existing: false };
}

function commandRunner(conf, submit, l, lasnaUrl) {
  return async (shard, name, args) => {
    const data = encodeFunctionData({
      abi: shardAbi,
      functionName: name,
      args,
    });
    const account = getAddress(conf.operator);
    await l.call({ account, to: shard, data });
    if (!submit) return { mode: "plan", shard, name, data };
    if (!process.env.OPERATOR_ACCOUNT)
      throw Error("missing OPERATOR_ACCOUNT keystore name");
    const call = spawnSync(
      "cast",
      [
        "send",
        shard,
        data,
        "--from",
        account,
        "--account",
        process.env.OPERATOR_ACCOUNT,
        "--chain",
        String(lasna),
        "--rpc-url",
        lasnaUrl,
        "--json",
      ],
      { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" },
    );
    if (call.error || call.status !== 0) throw Error("cast send failed");
    const receipt = JSON.parse(call.stdout);
    if (BigInt(receipt.status) !== 1n) throw Error("transaction reverted");
    return { mode: "confirmed", shard, name, tx: receipt.transactionHash };
  };
}

export async function operate(cmd, conf, rpc, submitCall) {
  for (const id of Object.keys(conf.allowedSources ?? {})) requireLiveOrigin(id);
  const b = rpc(base),
    l = rpc(lasna);
  const R = getAddress(conf.router),
    V = getAddress(conf.vault),
    G = getAddress(conf.primaryGuardian);
  const [bb, lb] = await Promise.all([
    b.getBlock({ blockTag: "safe" }),
    l.getBlock({ blockTag: "latest" }),
  ]);
  const B = bb.number,
    L = lb.number,
    fromB = BigInt(conf.baseFrom),
    fromL = BigInt(conf.lasnaFrom);
  if (fromB < 0n || fromL < 0n || fromB > B || fromL > L)
    throw Error("invalid scan window");
  const rb = (name, args = [], height = B) =>
    read(b, R, routerAbi, name, args, height);
  const rs = (shard, name, args = [], height = L) =>
    read(l, shard, shardAbi, name, args, height);
  const [bound, primary, proxy, initial, authLogs] = await Promise.all([
    rb("vault"),
    rb("_CALLBACK_SENDER"),
    rb("_SERVICE_PROVIDER"),
    rb("sentinel"),
    logs(b, R, routerAbi, "SentinelAuthorization", fromB, B),
  ]);
  if (
    !eq(bound, V) ||
    !eq(primary, G) ||
    !eq(proxy, networks.baseSepolia.callbackProxy) ||
    !eq(await read(b, V, vaultAbi, "registry", [], B), R)
  )
    throw Error("routing manifest mismatch");
  const all = [
    ...new Set(
      [initial, ...authLogs.map((e) => e.args.shard)].map((a) => getAddress(a)),
    ),
  ].sort();
  const shards = [];
  for (const shard of all) {
    if (!(await rb("authorizedSentinels", [shard]))) continue;
    const [router, vault, dest] = await Promise.all([
      rs(shard, "router"),
      rs(shard, "vault"),
      rs(shard, "destination"),
    ]);
    if (!eq(router, R) || !eq(vault, V) || dest !== BigInt(base))
      throw Error("authorized shard has incompatible wiring");
    shards.push(shard);
  }
  if (cmd === "check-payers") {
    const targets = conf.reserveTargetWei;
    if (targets?.base === undefined || targets?.lasna === undefined)
      throw Error("configure base and lasna reserveTargetWei");
    return Promise.all([
      readPayer(b, base, R, proxy, B, BigInt(targets.base), conf.rpcEnv?.[base]),
      ...[G, ...shards].map((p) =>
        readPayer(
          l,
          lasna,
          p,
          getAddress(networks.reactiveLasna.systemContract),
          L,
          BigInt(targets.lasna),
          conf.rpcEnv?.[lasna],
        ),
      ),
    ]);
  }
  const operator = getAddress(conf.operator);
  const results = [];
  // Fresh member state prevents acting on historical bindings superseded after the safe scan head.
  const current = async (id, version, expected) => {
    const health = await read(b, V, vaultAbi, "getVaultHealthSnapshot", [id]);
    return (
      Number(health.account.status) === 1 &&
      health.account.version === version &&
      (await read(b, R, routerAbi, "commitments", [id, version])) === expected
    );
  };
  const verifiedSend = async (shard, name, args) => {
    if (
      !(await read(b, R, routerAbi, "authorizedSentinels", [shard])) ||
      !eq(await read(l, shard, shardAbi, "owner"), operator)
    )
      throw Error("shard no longer authorized or signer is not its owner");
    return submitCall(shard, name, args);
  };
  if (cmd === "sync-attach") {
    // Reserve places in a dry-run plan for earlier actions from this scan.
    const planned = new Map();
    for (const event of await logs(b, R, routerAbi, "SourcesBound", fromB, B)) {
      const { id, version, core, commitment: expected, sources } = event.args;
      try {
        if (commitment(core, sources) !== expected)
          throw Error("binding event commitment mismatch");
        if (!(await current(id, version, expected))) continue;
        const groups = new Map();
        for (const s of sources) {
          const chain = Number(s.originChainId);
          requireLiveOrigin(chain);
          const c = rpc(chain);
          if ((await c.getChainId()) !== chain)
            throw Error("origin RPC chain mismatch");
          await verifyAnchor(
            s,
            c,
            conf.allowedSources?.[chain] ?? [],
            conf.originFinality?.[chain],
          );
          const topic = await rs(initial, "topic", [s]);
          const k = [chain, s.sourceContract.toLowerCase(), topic].join(":");
          const group = groups.get(k) ?? {
            args: [s.originChainId, s.sourceContract, topic],
            count: 0,
          };
          group.count++;
          groups.set(k, group);
        }
        const chosen = await chooseShard(
          shards,
          async (shard) => {
            const [versionOnShard, closed, owner, registered] =
              await Promise.all([
                read(l, shard, shardAbi, "latestVersion", [id]),
                read(l, shard, shardAbi, "closedVersion", [id]),
                rs(shard, "owner"),
                read(l, shard, shardAbi, "attachedCommitment", [id]),
              ]);
            let eligible = eq(owner, operator);
            for (const [key, group] of groups) {
              const [used, own] = await Promise.all([
                read(l, shard, shardAbi, "refCount", group.args),
                read(l, shard, shardAbi, "ownedRefs", [id, ...group.args]),
              ]);
              if (
                Number(used - own) +
                  group.count +
                  (planned.get(shard + key) ?? 0) >
                4
              )
                eligible = false;
            }
            return {
              version: versionOnShard,
              closed,
              commitment: registered,
              eligible,
            };
          },
          version,
          expected,
        );
        if (chosen.existing) {
          results.push({ id, version, alreadyAttached: chosen.shard });
          continue;
        }
        const action = await verifiedSend(chosen.shard, "attach", [
          id,
          version,
          core,
          sources,
        ]);
        if (action.mode === "plan")
          for (const [key, g] of groups)
            planned.set(
              chosen.shard + key,
              (planned.get(chosen.shard + key) ?? 0) + g.count,
            );
        results.push({ id, version, ...action });
      } catch (err) {
        results.push({ id, version, error: err.message });
      }
    }
  } else if (cmd === "sync-retry") {
    const coordinates = await logs(
      b,
      R,
      routerAbi,
      "SignalCoordinate",
      fromB,
      B,
    );
    const guards = await logs(
      b,
      R,
      routerAbi,
      "CrossChainGuardTriggered",
      fromB,
      B,
    );
    const pairs = new Set(
      guards.map((e) => e.transactionHash + ":" + (e.logIndex - 1)),
    );
    const delivered = new Set(
      coordinates
        .filter((e) => pairs.has(e.transactionHash + ":" + e.logIndex))
        .map((e) => e.args.key),
    );
    const grace = BigInt(conf.retryAfterSeconds ?? 120);
    if (grace < 1n) throw Error("retryAfterSeconds must be positive");
    for (const shard of shards) {
      const lastRetry = new Map(
        (await logs(l, shard, shardAbi, "RetryRequested", fromL, L)).map(
          (e) => [e.args.payloadHash, e.blockNumber],
        ),
      );
      for (const event of await logs(
        l,
        shard,
        shardAbi,
        "Dispatch",
        fromL,
        L,
      )) {
        const { signal, payloadHash } = event.args,
          key = signalKey(R, signal);
        try {
          requireLiveOrigin(signal.source.originChainId);
          if (hash([signalType], [signal]) !== payloadHash)
            throw Error("corrupt dispatch preimage");
          if (
            delivered.has(key) ||
            (await read(b, R, routerAbi, "applied", [key]))
          )
            continue;
          const last = await l.getBlock({
            blockNumber: lastRetry.get(payloadHash) ?? event.blockNumber,
          });
          if (lb.timestamp - last.timestamp < grace) {
            results.push({ key, inFlight: true });
            continue;
          }
          if (
            !(await current(signal.strategyId, signal.version, signal.bundle))
          )
            continue;
          results.push({
            key,
            ...(await verifiedSend(shard, "retry", [signal])),
          });
          delivered.add(key);
        } catch (err) {
          results.push({ key, error: err.message });
        }
      }
    }
  } else throw Error("unknown command");
  return results;
}
async function main() {
  const [cmd, path, ...flags] = process.argv.slice(2);
  if (
    !["sync-attach", "sync-retry", "check-payers"].includes(cmd) ||
    !path ||
    flags.some((f) => f !== "--submit")
  )
    throw Error(
      "usage: sentinel-ops.mjs sync-attach|sync-retry|check-payers <operator.json> [--submit]",
    );
  const conf = JSON.parse(readFileSync(path, "utf8"));
  const clients = new Map();
  const url = (id) => {
    const name = conf.rpcEnv?.[id];
    if (!name || !process.env[name])
      throw Error("missing RPC environment for " + id);
    return process.env[name];
  };
  const rpc = (id) => {
    if (!clients.has(id))
      clients.set(
        id,
        createPublicClient({
          transport: http(url(id), { timeout: 15000, retryCount: 1 }),
        }),
      );
    return clients.get(id);
  };
  for (const id of [base, lasna])
    if ((await rpc(id).getChainId()) !== id)
      throw Error("RPC chain mismatch " + id);
  const result = await operate(
    cmd,
    conf,
    rpc,
    commandRunner(conf, flags.includes("--submit"), rpc(lasna), url(lasna)),
  );
  console.log(stringify(result));
  if (result.some((r) => r.error)) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error(e.shortMessage ?? e.message);
    process.exitCode = 1;
  });
