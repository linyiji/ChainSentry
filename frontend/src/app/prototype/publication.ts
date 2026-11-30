import {
  initialSim,
  type SimOrder,
  type Session,
} from "../../lib/product-session";
import type { StrategyRecord } from "../../lib/sentinel-types";

export function deploymentTerms(x: StrategyRecord) {
  if (
    !x.draftSnapshot ||
    !x.signalSnapshot ||
    !x.sourceSnapshot ||
    !x.corePolicyHash ||
    !x.crossChainBundleHash
  )
    return null;
  return structuredClone({
    owner: x.owner,
    pool: x.pair,
    input: x.inSym,
    output: x.outSym,
    draft: x.draftSnapshot,
    signals: x.signalSnapshot,
    sources: x.sourceSnapshot,
    corePolicyHash: x.corePolicyHash,
    crossChainBundleHash: x.crossChainBundleHash,
    compiledRequest: x.compiledRequest ?? null,
  });
}
export type DeploymentTerms = NonNullable<ReturnType<typeof deploymentTerms>>;

export function publicationPath(
  mode: "live",
  record: StrategyRecord,
): { mode: "live"; terms: DeploymentTerms };
export function publicationPath(
  mode: "simulate",
  record: StrategyRecord,
): { mode: "simulate"; order: SimOrder };
export function publicationPath(
  mode: "stress",
  record: StrategyRecord,
): { mode: "stress"; lab: Session["sim"] };
export function publicationPath(
  mode: "simulate" | "stress" | "live",
  record: StrategyRecord,
) {
  const terms = deploymentTerms(record);
  if (!terms) throw Error("缺少创建时参数快照，请先从创建页发布。");
  if (mode === "live") return { mode, terms } as const;
  const strategy = structuredClone(record);
  if (mode === "simulate")
    return {
      mode,
      order: {
        strategy,
        amount: Number(terms.draft.amount),
        approvals: [false, false, false] as boolean[],
      },
    } as const;
  const lab: Session["sim"] = {
    ...structuredClone(initialSim),
    target: 1,
    strategies: [{ ...strategy, id: 1 }],
  };
  return { mode, lab } as const;
}
export const passedShock = (x: StrategyRecord) =>
  x.guardEvents.some((e) => e.stage === "GUARD" && e.tone !== "neutral");
