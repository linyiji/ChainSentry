import { Localized } from "./locale";
import { useState } from "react";
import { networks } from "../../lib/network";
import { useSession, update } from "./model";
import { watchGroups, watchGroup } from "./trade-context";
import type { V21SignalSpec } from "../../lib/sentinel-types";
export function MonitorPicker() {
  const s = useSession(),
    [msg, setMsg] = useState("");
  function toggle(g: string) {
    try {
      update((t) => {
        const enabled = !t.watchedSources.some(
          (x) => watchGroup(x) === g && x.enabled,
        );
        const rules = t.watchedSources.map((x) =>
          watchGroup(x) === g && !x.locked ? { ...x, enabled } : x,
        );
        if (
          rules.filter(
            (x) => x.enabled && x.chainId !== networks.baseSepolia.chainId,
          ).length > 4
        )
          throw Error("最多同时挂载 4 条外部规则。请先调整下方单项观察源。");
        return { ...t, watchedSources: rules };
      });
      setMsg("");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  return (
    <Localized>
      {
        <div>
          <small>监控来源 · 可多选</small>
          <div className="ws-tabs">
            {watchGroups.map((g) => (
              <button
                key={g}
                aria-pressed={s.watchedSources.some(
                  (x) => x.enabled && watchGroup(x) === g,
                )}
                disabled={s.watchedSources.some(
                  (x) => x.locked && watchGroup(x) === g,
                )}
                onClick={() => toggle(g)}
              >
                {g}
              </button>
            ))}
          </div>
          {msg && <p role="alert">{msg}</p>}
        </div>
      }
    </Localized>
  );
}
export function SignalInput({ rule }: { rule: V21SignalSpec }) {
  const max = rule.id === "recall" ? 100 : rule.max,
    min = rule.id === "recall" ? 1 : rule.min;
  function change(patch: Partial<V21SignalSpec>) {
    update((t) => {
      const val = patch.val ?? rule.val;
      return {
        ...t,
        signals: t.signals.map((x) =>
          x.id === rule.id ? { ...x, min, max, ...patch } : x,
        ),
        draft: {
          ...t.draft,
          ...(rule.id === "drop"
            ? { drop: val }
            : rule.id === "gas"
              ? { gas: val }
              : {}),
        },
        watchedSources:
          rule.id === "recall" && patch.val !== undefined
            ? t.watchedSources.map((x) =>
                x.kind === "YIELD_UTILIZATION" &&
                x.startAfterBlock === undefined
                  ? {
                      ...x,
                      thresholdRaw: BigInt(Math.round(val * 100)),
                      thresholdLabel: "利用率 ≥ " + val + "%",
                    }
                  : x,
              )
            : t.watchedSources,
      };
    });
  }
  return (
    <Localized>
      {
        <div className="ws-rule">
          <label>
            <input
              type="checkbox"
              checked={rule.enabled}
              onChange={() => change({ enabled: !rule.enabled })}
            />
            {rule.id === "recall" ? "生息池挤兑撤回" : rule.name}
          </label>
          <label>
            {rule.unit}
            <input
              aria-label={rule.name + "阈值"}
              type="number"
              value={rule.val}
              disabled={!rule.enabled}
              min={min}
              max={max}
              step={rule.step}
              onChange={(e) => {
                const v = e.target.valueAsNumber;
                if (Number.isFinite(v) && v >= min && v <= max)
                  change({ val: v });
              }}
            />
          </label>
        </div>
      }
    </Localized>
  );
}
export function PegInput() {
  const s = useSession(),
    peg = s.watchedSources.find((x) => x.id === "src-l1-peg");
  if (!peg) return null;
  return (
    <Localized>
      {
        <div className="ws-rule">
          <label>
            <input
              checked={peg.enabled}
              type="checkbox"
              onChange={() => {
                if (
                  !peg.enabled &&
                  s.watchedSources.filter(
                    (x) =>
                      x.enabled && x.chainId !== networks.baseSepolia.chainId,
                  ).length >= 4
                )
                  return;
                update((t) => ({
                  ...t,
                  watchedSources: t.watchedSources.map((x) =>
                    x.id === peg.id ? { ...x, enabled: !x.enabled } : x,
                  ),
                }));
              }}
              disabled={
                !peg.enabled &&
                s.watchedSources.filter(
                  (x) =>
                    x.enabled && x.chainId !== networks.baseSepolia.chainId,
                ).length >= 4
              }
            />
            稳定币锚定偏离
          </label>
          <label>
            %
            <input
              aria-label="锚定偏离阈值"
              type="number"
              min=".01"
              max="100"
              step=".01"
              value={Number(peg.thresholdRaw) / 100}
              onChange={(e) => {
                const v = e.target.valueAsNumber;
                if (v >= 0.01 && v <= 100) {
                  const bps = Math.round(v * 100);
                  update((t) => ({
                    ...t,
                    watchedSources: t.watchedSources.map((x) =>
                      x.id === peg.id
                        ? {
                            ...x,
                            thresholdRaw: BigInt(bps),
                            thresholdLabel: "锚定偏离 > " + bps / 100 + "%",
                          }
                        : x,
                    ),
                  }));
                }
              }}
            />
          </label>
        </div>
      }
    </Localized>
  );
}
