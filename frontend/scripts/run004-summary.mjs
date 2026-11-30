// Build-time projection of the public benchmark. Never bundle receipt payloads or operator inputs.
export function projectRun004(archive, networks, { registry, failures = [], verified, diagnostic, close, ledger, benchmark } = {}) {
  if (archive?.dataSource !== "ONCHAIN_LIVE") {
    return { status: "PENDING", rounds: [] };
  }
  if (archive.schema !== 1 || !Array.isArray(archive.rounds)) {
    throw Error("Invalid Run 004 archive");
  }

  const { unichainSepolia, baseSepolia, reactiveLasna } = networks;
  const explorers = {
    [unichainSepolia.chainId]: "https://unichain-sepolia.blockscout.com/tx/",
    [baseSepolia.chainId]: baseSepolia.explorerTxUrl,
    [reactiveLasna.chainId]: reactiveLasna.explorerTxUrl,
  };
  const branches = ["A", "B", "C"];
  const states = { 1: "ACTIVE", 3: "PAUSED_RISK" };
  const rounds = archive.rounds.map(round => {
    if (!branches.includes(round.branch)) throw Error("Invalid Run 004 branch");
    const origin = round.branch === "A" ? unichainSepolia : baseSepolia;
    const route = [origin.chainId, reactiveLasna.chainId, baseSepolia.chainId];
    const hops = (round.hops?.length ? round.hops : round.partialProof?.hops ?? []).map((hop, index) => {
      if (hop.chain !== route[index] || !/^0x[0-9a-f]{64}$/i.test(hop.tx)) {
        throw Error("Invalid Run 004 hop");
      }
      return { chainId: hop.chain, txHash: hop.tx, block: hop.block, logIndex: hop.index, timestamp: hop.timestamp, url: explorers[hop.chain] + hop.tx };
    });
    if (round.complete && (hops.length !== 3 ||
        !Number.isFinite(round.chainDeltaSeconds) || !Number.isFinite(round.observedDeltaMs))) {
      throw Error("Incomplete evidence for completed Run 004 round: " + round.label);
    }
    const after = round.after ?? round.partialProof?.state;
    // Only the matched Base guard event for this origin and this hop measures reserve loss.
    const guard = round.events?.find(e => e.name === "CrossChainGuardTriggered"
      && e.chain === baseSepolia.chainId && e.address?.toLowerCase() === archive.router?.toLowerCase()
      && e.tx === hops[2]?.txHash && e.index === hops[2]?.logIndex
      && String(e.args.strategyId) === String(round.id) && e.args.sourceKind === 0
      && String(e.args.originChainId) === String(origin.chainId)
      && String(e.args.originBlockNumber) === String(hops[0]?.block)
      && e.args.sourceContract?.toLowerCase() === round.source?.toLowerCase());
    return {
      strategyId: round.id,
      beforeState: states[round.before?.status],
      hotBeforeRaw: round.before?.hot, hotAfterRaw: after?.hot,
      reserveDropBps: guard?.args.observedValue,
      label: round.label,
      branch: round.branch,
      complete: round.complete === true && !round.failure,
      hops,
      state: states[after?.status],
      spentDeltaRaw: round.grossSpentDeltaRaw,
      netRedeemedRaw: round.netRedeemedRaw ?? round.partialProof?.netRedeemedRaw,
      sameVersionFillObserved: round.nextSlice ? true : round.partialProof?.sameVersionFillObserved,
      softSkipBudgetReached: round.budgetReached ? true : round.partialProof?.softSkipBudgetReached,
      failedTickets: failures.filter(f => f.branch === round.branch && round.failedTicketDeliveries?.includes(
        `branch-${f.branch.toLowerCase()}-slot${f.cycle}-callback.json`
      )).map(f => {
        const txHash = f.delivery.transactionHash;
        if (!/^0x[0-9a-f]{64}$/i.test(txHash)) throw Error("Invalid failed callback transaction");
        return { cycle: f.cycle, txHash, block: Number(BigInt(f.delivery.blockNumber)),
          gasUsed: Number(BigInt(f.delivery.gasUsed)), url: explorers[baseSepolia.chainId] + txHash };
      }),
      ...(round.branch === "C" && {
        events: (round.events ?? []).filter(e => ["LocalRiskCleared", "ExternalTickSkipped"].includes(e.name)
          && String(e.args?.strategyId ?? e.args?.id) === String(round.id)
          && e.address?.toLowerCase() === archive.router?.toLowerCase()
          && e.chain === baseSepolia.chainId && /^0x[0-9a-f]{64}$/i.test(e.tx))
          .map(e => ({ name: e.name, cycle: e.args?.cycle, url: explorers[e.chain] + e.tx })),
        nonce: [round.ownerNonceBefore, round.ownerNonceAfter],
        refs: [round.refsBefore, round.refsAfter],
      }),
      blockSeconds: round.chainDeltaSeconds ?? round.partialProof?.blockDeltaSeconds ?? null,
      observerMs: round.observedDeltaMs ?? round.partialProof?.observerDeltaMs ?? null,
    };
  });

  const stats = branches.map(branch => {
    const attempts = rounds.filter(round => round.branch === branch);
    const completed = attempts.filter(round => round.complete);
    function percentiles(field) {
      const values = completed.map(round => round[field]).sort((a, b) => a - b);
      return [0.5, 0.9, 0.95].map(q => values[Math.ceil(q * values.length) - 1] ?? null);
    }
    return {
      branch, attempted: attempts.length, completed: completed.length,
      blockSeconds: percentiles("blockSeconds"), observerMs: percentiles("observerMs"),
    };
  });
  if (!rounds.some(r => r.hops.length || r.events?.length || r.failedTickets.length)) return { status: "PENDING", rounds: [] };
  const registered = (value, expected) => /^0x(?!0{40}$)[0-9a-f]{40}$/i.test(value)
    && value.toLowerCase() === expected?.toLowerCase();
  const runtime = verified?.dataSource === "ONCHAIN_LIVE" ? verified.runtime : [];
  const lasnaAddress = label => runtime.find(r => r.chainId === reactiveLasna.chainId && r.label === label)?.address;
  const sentinel = lasnaAddress("sentinel");
  const primaryGuardian = lasnaAddress("primaryGuardian");
  if (primaryGuardian && !registered(primaryGuardian, archive.primaryGuardian)) throw Error("Primary Guardian evidence mismatch");
  const finalized = stats.every(b => b.completed > 0 && b.completed === b.attempted)
    && close?.dataSource === "ONCHAIN_LIVE" && close.blockTag === "finalized"
    && registered(sentinel, archive.rounds.find(r => r.branch === "A")?.shard)
    && registered(registry?.baseSepolia?.sentinelVault, archive.vault)
    && registered(registry?.baseSepolia?.sentinelSignalRouter, archive.router)
    && registered(registry?.reactiveLasna?.crossChainSentinelReactive, sentinel)
    && registered(registry?.reactiveLasna?.primaryGuardian, primaryGuardian);
  const replayTarget = rounds.filter(r => r.branch === "B").flatMap(r => r.failedTickets).find(t => diagnostic?.includes(t.txHash));
  const replayRows = replayTarget ? Array.from(diagnostic.matchAll(
    /^\| ([\d,]+) \| ([\d,]+) \| (true|false) \| (true|false) \|$/gm
  ), ([, limit, used, failure, fill]) => ({
    gasLimit: Number(limit.replaceAll(",", "")), gasUsed: Number(used.replaceAll(",", "")),
    callbackFailure: failure === "true", dcaExecuted: fill === "true",
  })) : [];
  const replay = replayRows.length ? { dataSource: "SIMULATED", txHash: replayTarget.txHash, rows: replayRows } : undefined;
  let settlement;
  const accounting = [];
  let terminal;
  if (close?.dataSource === "ONCHAIN_LIVE" && close.blockTag === "finalized") {
    for (const p of close.payers ?? []) accounting.push(`链 ${p.chainId} · ${p.provider} / ${p.payer} · debt == ${p.debt} @ ${p.blockNumber}`);
    const dynamic = (close.filters ?? []).filter(f => f.kind !== 4);
    terminal = {
      payers: (close.payers ?? []).map(({ payer, chainId, debt, blockNumber }) => ({ payer, chainId, debt, blockNumber })),
      dynamicFilters: dynamic.length, clearedFilters: dynamic.filter(f => f.active === false || String(f.count) === "0").length,
      controlActive: close.filters?.find(f => f.kind === 4)?.active, filterBlock: close.filterBlock,
    };
    if (dynamic.length) accounting.push(`动态过滤器已清零 ${dynamic.filter(f => f.active === false || String(f.count) === "0").length}/${dynamic.length} @ ${close.filterBlock}`);
    if (close.filters?.some(f => f.kind === 4 && f.active === true)) accounting.push("永久 Control 监听保留");
    if (close.branchCOwnerClosingNonce != null) accounting.push("Branch C Owner 收盘 nonce " + close.branchCOwnerClosingNonce);
  }
  if (ledger?.dataSource === "ONCHAIN_LIVE" && ledger.status === "FINAL") {
    const residuals = (ledger.wallets ?? []).map(w => w.unattributedDeltaWei);
    const claims = benchmark?.match(/for ([\d.]+) mUSDC across the three claims/);
    settlement = {
      ...(ledger.runId==="run-004b"?{claims:ledger.claims,fills:ledger.fills,finalPositions:ledger.finalPositions}:{}),
      transactionCount: ledger.transactions?.length, walletCount: residuals.length,
      reconciledWallets: residuals.filter(value => value === "0").length,
      residualsWei: residuals, claimedMUSDC: claims?.[1], claimsSource: claims ? "docs/run-004/BENCHMARK.md" : undefined,
      heads: close?.dataSource === "ONCHAIN_LIVE" && close.blockTag === "finalized" ? close.heads : undefined,
      chains: Object.entries(ledger.oneTimeDeployFeesWei ?? {}).map(([id, deployFeeWei]) => ({
        chainId: Number(id), currency: ledger.currencyByChain[id], deployFeeWei,
        closingBlock: ledger.wallets.find(w => w.chainId === Number(id))?.closingBlock,
        netServiceWei: ledger.payers.filter(p => p.chainId === Number(id))
          .reduce((sum, p) => sum + BigInt(p.netServiceConsumedWei), 0n).toString(),
      })),
    };
    for (const w of ledger.wallets ?? []) accounting.push(`链 ${w.chainId} · ${w.address} · 期初 ${w.openingWei} → 期末 ${w.closingWei} · 手续费 ${w.transactionFeesWei} wei`);
    for (const p of ledger.payers ?? []) accounting.push(`${p.payer} · 押金本金 ${p.depositPrincipalWei} · 留存净额度 ${p.closing.netCreditWei} wei`);
    for (const r of ledger.attemptedRoundUnitEconomics ?? []) for (const [chain, cost] of Object.entries(r.costsByChain))
      accounting.push(`${r.label} · ${r.complete ? "三跳边际成本" : "尝试成本"} · 链 ${chain} · ${cost.totalWei} wei`);
  }
  return {
    dataSource: archive.dataSource, replay, settlement, terminal, accounting, sentinel,
    status: finalized ? "FINALIZED_LIVE" : "PARTIAL_LIVE", vault: archive.vault, router: archive.router,
    primaryGuardian: archive.primaryGuardian, rounds, branches: stats,
  };
}
