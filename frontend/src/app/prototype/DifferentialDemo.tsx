import { useEffect, useState } from "react";
import { useCopy } from "./locale";

// Mirrors testRun005SamePoolDifferentialDrain in contracts/test/v22/Sentinel.t.sol.
const drainPercent = 22;
const policies = [
  { id: "S1", threshold: 15 },
  { id: "S2", threshold: 35 },
];
const callbacks = policies.filter(
  (policy) => drainPercent >= policy.threshold,
).length;

export function DifferentialDemo({ close }: { close: () => void }) {
  const t = useCopy();
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (stage === 3) return;
    const timer = window.setTimeout(() => setStage(stage + 1), 1200);
    return () => window.clearTimeout(timer);
  }, [stage]);
  const phases = [
    t(
      "两条策略观察同一个 Unichain 池，等待 Sync。",
      "Two strategies watch the same Unichain pool for a Sync event.",
    ),
    t(
      "Unichain 发出一条 Sync 日志，池储备降至基线的 78%。",
      "One Unichain Sync log reports reserves at 78% of baseline.",
    ),
    t(
      "Lasna 逐条检查阈值，向 Base 派发 1 次保护回调。",
      "Lasna evaluates both thresholds and dispatches one protective callback to Base.",
    ),
    t(
      "下一个合资格心跳到达，Base 完成两条策略的执行检查。",
      "On the next eligible tick, Base checks both strategies for execution.",
    ),
  ];
  return (
    <section className="ws-panel ws-differential">
      <small>
        {t("沙盒模拟 · 本地合约用例回放", "Sandbox · Local contract scenario")}
      </small>
      <h2>{t("Run 005 双策略对照", "Run 005 differential fan-out")}</h2>
      <p>
        {t(
          "同一笔 22% 撤池，分别对照 15% 和 35% 阈值。每期定投 100 mUSDC。",
          "Both policies see the same 22% reserve drain. Their thresholds are 15% and 35%, and each installment is 100 mUSDC.",
        )}
      </p>
      <ol className="ws-demo-stages">
        {["Sync", "react()", "Base tick"].map((name, i) => (
          <li key={name} data-reached={stage > i}>
            {name}
          </li>
        ))}
      </ol>
      <p role="status" className="ws-demo-event">
        {phases[stage]}
      </p>
      <div className="ws-demo-policies">
        {policies.map(({ id, threshold }) => {
          const triggered = stage >= 2 && drainPercent >= threshold;
          return (
            <article key={id} data-triggered={triggered}>
              <small>
                {id} · {t("撤池阈值", "Drain threshold")}
              </small>
              <h3>{threshold}%</h3>
              <div className="ws-demo-meter" aria-hidden="true">
                <i style={{ width: (stage > 0 ? drainPercent : 0) + "%" }} />
                <b style={{ left: threshold + "%" }} />
              </div>
              <p>
                {t("储备降幅", "Reserve drop")} {stage ? drainPercent : 0}%
              </p>
              <strong>{triggered ? "PAUSED_RISK" : "ACTIVE"}</strong>
              <p>
                {stage < 2
                  ? t("等待阈值判断", "Awaiting filter")
                  : triggered
                    ? t(
                        "触及阈值 · 1 次保护回调",
                        "Threshold crossed · 1 protective callback",
                      )
                    : t(
                        "阈值内 · 0 次保护回调",
                        "Within threshold · 0 protective callbacks",
                      )}
              </p>
              {stage === 3 && (
                <b>
                  {triggered
                    ? t("本期扣款 0 mUSDC", "Installment spent 0 mUSDC")
                    : t(
                        "本期成交 100 mUSDC",
                        "Installment filled for 100 mUSDC",
                      )}
                </b>
              )}
            </article>
          );
        })}
      </div>
      <p>
        {t("本次撤池触发的保护回调", "Protective callbacks from this drain")}{" "}
        <strong>{stage >= 2 ? callbacks : 0}</strong>
      </p>
      <div className="ws-actions">
        <button
          className="ws-primary"
          disabled={stage === 0}
          onClick={() => setStage(0)}
        >
          {t("重播演示", "Replay demo")}
        </button>
        <button onClick={close}>
          {t("返回压力演练", "Back to stress drills")}
        </button>
      </div>
    </section>
  );
}
