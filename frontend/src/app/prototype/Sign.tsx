import { Localized } from "./locale";
import { useEffect, useRef, useState } from "react";
export function Sign({
  summary,
  confirm,
  cancel,
  approval = false,
  safe = false,
}: {
  summary: string;
  confirm: () => void;
  cancel: () => void;
  approval?: boolean;
  safe?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [authorized, set] = useState(false),
    [signers, setSigners] = useState([false, false, false]);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <Localized>
      {
        <dialog
          className="ws-confirm"
          ref={dialog}
          aria-label="模拟签名确认"
          onCancel={cancel}
        >
          <small>本机沙盒 · 不广播链上真实交易</small>
          <h2>{safe ? "模拟 Safe 2/3 审批" : "模拟签名确认"}</h2>
          <p>{summary}</p>
          {safe &&
            ["Treasury Lead", "Risk Officer", "Ops Signer"].map((name, i) => (
              <label className="ws-sign" key={name}>
                <input
                  type="checkbox"
                  checked={signers[i]}
                  onChange={() =>
                    setSigners((s) => s.map((v, k) => (k === i ? !v : v)))
                  }
                />
                {name}
              </label>
            ))}
          <div className="ws-actions">
            <button onClick={cancel}>取消</button>
            {approval && !authorized ? (
              <button className="ws-primary" onClick={() => set(true)}>
                1 · 确认模拟代币授权
              </button>
            ) : (
              <button
                className="ws-primary"
                disabled={safe && signers.filter(Boolean).length < 2}
                onClick={confirm}
              >
                {approval ? "2 · 确认模拟签名建单" : "确认模拟签名"}
              </button>
            )}
          </div>
        </dialog>
      }
    </Localized>
  );
}
