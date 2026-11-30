// Local transport supplies Omni callbacks and authenticated Cron100 records only on three child Anvils.
import {
  manifest,
  walletSnapshots,
  buildLedger,
} from "./run004-accounting.mjs";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { ABI, U, B, L, eq } from "./run004-operator.mjs";
import { viem, networks, json } from "./run004-rpc.mjs";
export async function rehearse({
  runId,
  origin,
  b,
  l,
  g,
  shard,
  sys,
  proxy,
  reg,
  v,
  pair,
  dex,
  yieldPool,
  cash,
  asset,
  vector,
}) {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "run004-rounds-")),
    file = path.join(dir, "operator.json"),
    local = { [U]: origin, [B]: b, [L]: l };

  const targets = [
    [U, await origin.deploy("RehearsalPool", [], "TriggerL1ShockRehearsal.s")],
    [B, await b.deploy("RehearsalPool", [], "TriggerL1ShockRehearsal.s")],
    [B, await b.deploy("RehearsalVesting", [], "TriggerL1ShockRehearsal.s")],
  ];
  const unit = 10000000n;
  const cfg = {
    dataSource: "SIMULATED",
    runId,
    outputDir: dir,
    vault: v.address,
    router: reg.address,
    sentinel: shard.address,
    primaryGuardian: g.address,
    operator: b.owner,
    strategyOwner: (await b.rpc("eth_accounts"))[1],
    baseFrom: 0,
    lasnaFrom: 0,
    reserveTargetWei: { base: "0", lasna: "0" },
    allowedSources: {
      [U]: [targets[0][1].address],
      [B]: [targets[1][1].address, targets[2][1].address, yieldPool.address],
    },
    depositRaw: String(unit * 12n),
    policy: {
      ...vector,
      pair: pair.address,
      adapter: dex.address,
      tokenIn: cash.address,
      tokenOut: asset.address,
      rules: {
        ...vector.rules,
        amountPerExecution: unit,
        maxTotalSpend: unit * 12n,
        maxExecutions: 12,
      },
    },
    terminalPath: path.join(dir, "terminal.json"),
    rpcEnv: {},
    pollMs: 50,
    timeoutMs: 30000,
    rounds: [
      {
        label: "drain-01",
        branch: "A",
        source: targets[0][1].address,
        netInputRaw: "9990000",
        tokenInIndex: 0,
      },
      { label: "recall-01", branch: "B", source: yieldPool.address },
      {
        label: "recover-01",
        branch: "C",
        source: targets[1][1].address,
        softSource: targets[2][1].address,
      },
    ],
  };
  const env = { ...process.env };
  for (const [id, n] of Object.entries(local)) {
    const key = "RUN004_ANVIL_" + id;
    cfg.rpcEnv[id] = key;
    env[key] = n.endpoint;
  }
  let deploymentVerification;
  if (runId === "run-004b") {
    cfg.originPool = targets[0][1].address;
    cfg.originVesting = (
      await origin.deploy("RehearsalVesting", [], "TriggerL1ShockRehearsal.s")
    ).address;
    const readers = Object.fromEntries(
      Object.entries(local).map(([id, n]) => [
        id,
        viem.createPublicClient({ transport: viem.http(n.endpoint) }),
      ]),
    );
    const blocks = Object.fromEntries(
      await Promise.all(
        Object.entries(readers).map(async ([id, r]) => [
          id,
          await r.getBlock(),
        ]),
      ),
    );
    deploymentVerification = await manifest(cfg, readers, blocks);
  }
  const decode = (abi, log) => {
    try {
      return viem.decodeEventLog({ abi, ...log });
    } catch {
      return null;
    }
  };
  const control = viem.toEventSelector(
    ABI.vault.find((x) => x.name === "StrategyControl"),
  );
  const deliveries = [];
  async function notify(contract, chain, log) {
    const [topic0, topic1 = 0n, topic2 = 0n, topic3 = 0n] =
      log.topics.map(BigInt);
    const data = viem.encodeFunctionData({
      abi: contract.abi,
      functionName: "react",
      args: [
        {
          chainId: BigInt(chain),
          contractAddress: log.address,
          topic0,
          topic1,
          topic2,
          topic3,
          data: log.data,
          blockNumber: log.blockNumber,
          blockHash: BigInt(log.blockHash),
          txHash: BigInt(log.transactionHash),
          logIndex: BigInt(log.logIndex),
          opCode: 0n,
        },
      ],
    });
    const result = await l.tx("react", "relay", contract.address, data, sys);
    const requests = [];
    if (
      runId === "run-004b" &&
      result.logs.some(
        (line) => decode(contract.abi, line)?.eventName === "Dispatch",
      )
    ) {
      const requestAbi = viem.parseAbi([
        "function requestCallbackV_1_0((uint256 chainId,address recipient,uint64 gasLimit,bytes payload) request)",
      ]);
      const visit = (frame) => {
        if (
          eq(frame.from, contract.address) &&
          eq(frame.to, sys) &&
          frame.input?.startsWith(viem.toFunctionSelector(requestAbi[0]))
        ) {
          const [request] = viem.decodeFunctionData({
            abi: requestAbi,
            data: frame.input,
          }).args;
          assert.equal(Number(request.chainId), B);
          assert(eq(request.recipient, reg.address));
          requests.push(request);
        }
        for (const child of frame.calls ?? []) visit(child);
      };
      visit(
        await l.rpc("debug_traceTransaction", result.transactionHash, {
          tracer: "callTracer",
        }),
      );
    }
    for (const line of result.logs) {
      const event = decode(contract.abi, line);
      if (event?.eventName !== "Dispatch") continue;
      const payload =
        event.args.payload ??
        viem.encodeFunctionData({
          abi: reg.abi,
          functionName: "applySignal",
          args: [viem.zeroAddress, event.args.signal],
        });
      const matched = requests.shift();
      if (runId === "run-004b")
        assert.equal(
          matched?.payload,
          payload,
          "dispatch must match its Omni system call",
        );
      const limit =
        matched?.gasLimit ??
        (await l.client.readContract({
          address: sys,
          abi: viem.parseAbi(["function gasLimit() view returns(uint64)"]),
          functionName: "gasLimit",
        }));
      const decoded = viem.decodeFunctionData({ abi: reg.abi, data: payload });
      const callback = await b.tx(
        "callback",
        "deliver",
        reg.address,
        payload.slice(0, 10) +
          contract.address.slice(2).padStart(64, "0") +
          payload.slice(74),
        proxy,
        runId === "run-004b" ? limit : undefined,
      );
      deliveries.push({
        dispatchTx: result.transactionHash,
        dispatchLogIndex: line.logIndex,
        deliveryTx: callback.transactionHash,
        method: decoded.functionName,
        tickets:
          decoded.functionName === "onSlotTick" ? decoded.args[1].length : 0,
        gasLimit: String(limit),
        gasUsed: String(callback.gasUsed),
        status: callback.status,
      });
      await relay(B, callback);
    }
    assert.equal(requests.length, 0, "unmatched Omni request");
  }
  async function relay(chain, receipt) {
    for (const log of receipt.logs) {
      if (
        chain === B &&
        eq(log.address, v.address) &&
        log.topics[0] === control
      ) {
        await notify(g, B, log);
        await notify(shard, B, log);
      }
      if (
        chain === B &&
        eq(log.address, yieldPool.address) &&
        decode(yieldPool.abi, log)?.eventName === "UtilizationUpdated"
      )
        await notify(g, B, log);
      if (
        chain === B &&
        eq(log.address, reg.address) &&
        decode(reg.abi, log)?.eventName === "YieldRecallPage"
      )
        await notify(g, B, log);
      if (
        chain === B &&
        eq(log.address, pair.address) &&
        ["Sync", "Swap"].includes(decode(pair.abi, log)?.eventName)
      )
        await notify(g, B, log);
      if (
        (chain === U || chain === B) &&
        (await shard.read(
          "refCount",
          BigInt(chain),
          log.address,
          BigInt(log.topics[0]),
        )) > 0n
      )
        await notify(shard, chain, log);
    }
  }
  const server = createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const args = JSON.parse(raw);
      if (req.url === "/receipt") {
        const tx = await local[args.id].client.getTransactionReceipt({
          hash: args.hash,
        });
        await relay(args.id, tx);
      } else if (req.url === "/advance-finality") {
        for (const node of Object.values(local))
          await node.rpc("anvil_mine", "0x50");
      } else if (req.url === "/slot") {
        const id = BigInt(args.id);
        do {
          await l.rpc("evm_mine");
          const block = await l.client.getBlock();
          await notify(g, L, {
            address: networks.reactiveLasna.cronEmitter,
            topics: [networks.reactiveLasna.cron100Topic0],
            data: "0x",
            blockNumber: block.number,
            blockHash: block.hash,
            transactionHash: block.hash,
            logIndex: 0,
          });
        } while ((await g.read("cycle")) % 32n !== id % 32n);
      } else throw Error("unknown bridge route");
      res.end("ok");
    } catch (e) {
      res.statusCode = 500;
      res.end(e.shortMessage ?? e.message);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  cfg.bridge = "http://127.0.0.1:" + server.address().port;
  const script = (name) => fileURLToPath(new URL(name, import.meta.url));
  const run = async (name, ...args) => {
    try {
      await promisify(execFile)(
        process.execPath,
        [script(name), file, ...args],
        { env },
      );
    } catch (e) {
      throw Error(
        e.stderr +
          "\n" +
          (fs.existsSync(path.join(dir, "docs/BENCHMARK.md"))
            ? fs
                .readFileSync(path.join(dir, "docs/BENCHMARK.md"), "utf8")
                .slice(-1800)
            : ""),
      );
    }
  };
  try {
    await b.rpc("anvil_setBalance", cfg.strategyOwner, "0x0");

    let opening;
    const readers = Object.fromEntries(
      Object.entries(local).map(([id, n]) => [id, n.client]),
    );
    const headMap = async () =>
      Object.fromEntries(
        await Promise.all(
          Object.entries(readers).map(async ([id, c]) => {
            const { number, hash, timestamp } = await c.getBlock();
            return [id, { number, hash, timestamp }];
          }),
        ),
      );
    if (runId === "run-004b") {
      await b.rpc("evm_mine");
      const heads = await headMap();
      opening = { heads, wallets: await walletSnapshots(cfg, readers, heads) };
    }
    fs.writeFileSync(file, json(cfg));
    await run("run004-prepare.mjs", "sequence");
    const archive = JSON.parse(
      fs.readFileSync(path.join(dir, "evidence/benchmark-raw.json")),
    );
    const md = fs.readFileSync(path.join(dir, "docs/BENCHMARK.md"), "utf8");
    assert.equal(archive.dataSource, "SIMULATED");
    assert.equal(archive.rounds.length, 3);
    for (const row of archive.rounds) {
      assert.equal(row.complete, true);
      assert.equal(row.hops.length, 3);
      assert.match(md, new RegExp(row.branch + " \\| 1/1 \\| 100.0%"));
    }
    await run("run004-prepare.mjs", "cleanup");
    const terminal = JSON.parse(fs.readFileSync(cfg.terminalPath));
    let ledger;
    if (opening) {
      const blocks = await headMap(),
        transactions = [];
      for (const [idx, id] of [U, B, L].entries()) {
        for (
          let n = opening.heads[id].number + 1n;
          n <= blocks[id].number;
          n++
        ) {
          const block = await readers[id].getBlock({ blockNumber: n });
          const round = archive.rounds.find(
            (r) =>
              n >= BigInt(r.startBlocks[idx]) && n <= BigInt(r.endBlocks[idx]),
          );
          for (const txHash of block.transactions)
            transactions.push({
              chainId: id,
              txHash,
              stage: round
                ? "branch" + round.branch
                : n > BigInt(archive.rounds.at(-1).endBlocks[idx])
                  ? "cleanup"
                  : "funding",
            });
        }
      }
      ledger = await buildLedger(
        cfg,
        readers,
        opening,
        blocks,
        archive,
        terminal,
        { transactions },
      );
      assert.equal(ledger.status, "FINAL", json(ledger.wallets));
      assert.equal(ledger.claims.length, 3);
      assert(
        ledger.fills.some((f) => String(f.id) === String(archive.rounds[1].id)),
      );
      ledger.scope =
        "SIMULATED sequence and cleanup, opening after local deployment; mock service billing";
    }
    if (runId === "run-004b" && process.argv.includes("--archive-simulated")) {
      const dst = fileURLToPath(
        new URL("../evidence/run-004b/SIMULATED/", import.meta.url),
      );
      fs.mkdirSync(dst, { recursive: true });
      for (const [name, bytes] of [
        ["cost-ledger.json", json(ledger)],
        ["benchmark-raw.json", json(archive)],
        ["terminal.json", json(terminal)],
        ["BENCHMARK.md", md],
      ]) {
        fs.writeFileSync(path.join(dst, name), bytes + "\n");
      }
    }
    return {
      dataSource: "SIMULATED",
      rounds: archive.rounds.map((r) => ({
        branch: r.branch,
        complete: r.complete,
        netRedeemedRaw: r.netRedeemedRaw,
        nonceBefore: r.ownerNonceBefore,
        nonceAfter: r.ownerNonceAfter,
      })),
      runId,
      deliveries,
      deploymentVerification,
      ...(runId === "run-004b"
        ? {
            settled: terminal.strategies,
            payers: terminal.payers.map(({ payer, debt }) => ({ payer, debt })),
          }
        : {}),
      terminalPayers: terminal.payers.length,
    };
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
