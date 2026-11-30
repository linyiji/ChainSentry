import verified from "../../../frozen/evidence/run-004/verified-deployment.json";
import { BuilderView } from "../../../components/workstation/BuilderView";
import { networks } from "../../../lib/network";

export default function CreatePage() {
  const address = (label: string, chain = networks.baseSepolia.chainId) => {
    const entry = verified.runtime.find(
      (r) => r.chainId === chain && r.label === label,
    );
    if (!entry) throw Error("Missing verified Run 004 address: " + label);
    return entry.address;
  };
  return (
    <BuilderView
      addresses={{
        pair: address("pair"),
        cash: address("cash"),
        asset: address("asset"),
        dex: address("dex"),
        yieldPool: address("yieldPool"),
        external: address("RehearsalPool", networks.unichainSepolia.chainId),
        softSource: address("softSource"),
        vault: address("vault"),
      }}
    />
  );
}
