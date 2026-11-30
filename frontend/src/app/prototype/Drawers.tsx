import { Localized, promptText } from "./locale";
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
import summary from "../../frozen/evidence/run-004/summary.json";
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
  return (
    <Localized>
      {
        <>
          <p>{summary.status} · V2.2 公网签名锁定</p>
          {summary.rounds.map((r) => (
            <div className="ws-rule" key={r.label}>
              <b>路径 {r.branch}</b>
              <span>
                {r.complete ? "完整通过" : "部分实证 · 回调 Gas 待复测"}
              </span>
            </div>
          ))}
          <p>本页演练使用模拟余额。浏览器中的所有审批仅写入本机会话。</p>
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
