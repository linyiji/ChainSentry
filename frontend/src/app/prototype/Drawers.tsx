import { useEffect, useState } from "react";
import { callApi } from "../../lib/api-client";
import type { HealthResult } from "../../lib/api-contracts";
import { Localized, promptText, useCopy } from "./locale";
import {
  balances,
  quantity,
  reset,
  roleName,
  roleAddress,
  update,
  useSession,
} from "./model";
import { Stats } from "./Builder";
import summary from "../../frozen/evidence/current.json";
export function Wallet({
  go,
  connected,
}: {
  go: (view: string) => void;
  connected: () => void;
}) {
  const s = useSession();
  return (
    <Localized>
      {
        <>
          <small>本机模拟账户</small>
          <h3>
            {s.walletConnected
              ? roleName(s.walletRole) + " 已连接"
              : "选择演示钱包"}
          </h3>
          <p>授权、账户切换与签署均在本机演练。</p>
          <div className="ws-tabs">
            {(["personal", "treasury"] as const).map((r) => (
              <button
                key={r}
                aria-pressed={s.walletRole === r}
                onClick={() => update((t) => ({ ...t, walletRole: r }))}
              >
                {roleName(r)} · 模拟 {roleAddress(r)}
                {r === "treasury" ? " 2/3" : ""}
              </button>
            ))}
          </div>
          {s.walletConnected ? (
            <>
              <Stats
                rows={Object.entries(balances(s)).map(([k, v]) => [
                  k,
                  quantity(v, k),
                ])}
              />
              <div className="ws-actions">
                <button
                  onClick={() => {
                    update((t) => ({ ...t, source: "wallet" }));
                    go("strategies");
                  }}
                >
                  查看该账户持仓 →
                </button>
                <button onClick={() => go("create")}>使用该账户建单 →</button>
                <button
                  onClick={() =>
                    update((t) => ({ ...t, walletConnected: false }))
                  }
                >
                  断开模拟连接
                </button>
              </div>
            </>
          ) : (
            <button
              className="ws-primary"
              onClick={() => {
                update((t) => ({ ...t, walletConnected: true }));
                connected();
              }}
            >
              确认连接模拟账户
            </button>
          )}
        </>
      }
    </Localized>
  );
}
export function Safety() {
  const t = useCopy(),
    [health, setHealth] = useState<HealthResult | null>(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    callApi("/api/health/onchain", undefined, c.signal)
      .then((h) => {
        if (!c.signal.aborted) setHealth(h);
      })
      .catch(() => {
        if (!c.signal.aborted) setFailed(true);
      });
    return () => c.abort();
  }, []);
  return (
    <Localized>
      {
        <>
          <p>
            {summary.runId.toUpperCase()} ·{" "}
            {summary.rounds.filter((r) => r.complete).length}/
            {summary.rounds.length} · {summary.status}
          </p>
          <p role="status">
            {health
              ? health.signingAllowed
                ? t("公网签名已解锁", "Public signing enabled")
                : t("公网签名锁定", "Public signing locked")
              : failed
                ? t("签名服务暂时不可用", "Signing service unavailable")
                : t("正在检查签名服务", "Checking signing health…")}
          </p>
          {health?.blockingReasons.length ? (
            <p>{health.blockingReasons.join(" · ")}</p>
          ) : null}
          {summary.rounds.map((r) => (
            <div className="ws-rule" key={r.label}>
              <b>路径 {r.branch}</b>
              <span>
                {r.complete ? "完整通过" : "部分实证 · 回调 Gas 待复测"}
              </span>
            </div>
          ))}
          <p>
            {t(
              "沙盒审批仅保存在本机。测试网交易需要钱包授权。",
              "Sandbox approvals stay on this device. Public transactions require wallet approval.",
            )}
          </p>
          <button
            onClick={() => {
              if (
                confirm(
                  promptText("将清除模拟余额变动、订单和账单。继续重置？"),
                )
              )
                reset();
            }}
          >
            重置本地沙盒数据至初始状态
          </button>
        </>
      }
    </Localized>
  );
}
