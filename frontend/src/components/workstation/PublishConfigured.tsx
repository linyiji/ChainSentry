"use client";
import { getAddress, keccak256, toBytes } from "viem";
import { useProduct } from "../product/ProductShell";
import { type assemble, json } from "../../lib/product-compiler";
import { DEPLOYED_CONTRACTS as deployment } from "../../lib/workstation-deployment";
import { networks } from "../../lib/network";

import { PublicationSteps } from "./PublicationSteps";

export function PublishConfigured({
  config,
  vault,
}: {
  config: ReturnType<typeof assemble>;
  vault: string;
}) {
  const { wallet, connect } = useProduct();
  const { draft, compiled, binding } = config;
  if (!deployment.ready || deployment.strategyVaultV2 !== getAddress(vault))
    return <button disabled>实盘钱包签名已锁定</button>;
  if (!wallet.account) return <button onClick={connect}>连接钱包以发布</button>;
  if (wallet.network !== networks.baseSepolia.chainId)
    return <p>请切换至 Base Sepolia。</p>;
  if (!draft || !compiled || !binding)
    return <p>请核对策略并读取已确认观察基准。</p>;
  const storageKey = [
    "chainsentry.publish.v1",
    wallet.network,
    vault,
    wallet.account,
    draft.policyHash,
    keccak256(toBytes(json(binding))),
  ].join("/");
  return (
    <PublicationSteps
      key={storageKey}
      storageKey={storageKey}
      account={wallet.account}
      vault={getAddress(vault)}
      core={String(draft.policyHash)}
      config={{ compiled, binding }}
    />
  );
}
