"use client";
import {
  Children,
  cloneElement,
  createContext,
  Fragment,
  isValidElement,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import words from "./en.json";
import { books, type Lang } from "../../lib/ledger";

const phrases: Record<string, string> = {
  ...words,
  钱包连接: "Wallet connection",
  已领回: "claimed",
  "AI 多策略对比归因": "AI portfolio attribution",
  "与 MCP 编译引擎同源 · 零私钥": "Shares the MCP compiler · No private keys",
  "Agent 描述交易意图": "Agent specifies a trading intent",
  "ChainSentry 优先提供标准 Model Context Protocol 接口。Claude、Cursor 及适配 MCP 的 Eliza、GOAT 交易智能体可复用同一套非托管风控工具。":
    "ChainSentry exposes non-custodial risk controls through MCP. Claude, Cursor and MCP-enabled trading agents can compile policies and prepare transactions for wallet approval.",
  "发布后可选择模拟运行、压力测试或实际投入检核。":
    "Publish to simulate, stress-test or review a live deployment.",
  本轮已领回本金: "Principal returned",
  "我的钱包 · 模拟": "My demo wallet",
  "交互沙盒 · 模拟": "Interactive sandbox",
  "Run 004 公网实证": "Run 004 · Public testnet",
  "Run 003 历史归档": "Run 003 · Historical archive",
  "500k 固定回调 gas 上限": "fixed 500k callback gas limit",
  零私钥: "No private keys",
};
for (const book of books)
  for (const row of book.rows) {
    phrases[row.summary[0]] = row.summary[1];
    for (const h of row.hops) phrases[h.role[0]] = h.role[1];
  }
const fullKeys = Object.keys(phrases)
  .filter((s) => !/^[\u3400-\u9fff]+$/.test(s))
  .sort((a, b) => b.length - a.length);
const langKey = "chainsentry.prototype.language";
export function english(input: string): string {
  if (!/[\u3400-\u9fff]/.test(input))
    return input.replace(/（/g, "(").replace(/）/g, ")");
  if (phrases[input]) return phrases[input];
  let result = input;
  for (const key of fullKeys)
    if (result.includes(key)) result = result.split(key).join(phrases[key]);
  return result
    .replace(/[\u3400-\u9fff]+/g, (part) =>
      phrases[part] ? " " + phrases[part] + " " : part,
    )
    .replace(/[，、]/g, ", ")
    .replace(/。/g, ". ")
    .replace(/；/g, "; ")
    .replace(/：/g, ": ")
    .replace(/（/g, " (")
    .replace(/）/g, ")")
    .replace(/「|」/g, '"')
    .replace(/\s+/g, " ")
    .replace(/ +([,.;:)])/g, "$1")
    .trim();
}
export const Locale = createContext<Lang>("zh");
export function useCopy() {
  const lang = useContext(Locale);
  return (zh: string, en: string) => (lang === "en" ? en : zh);
}
export function LocaleSwitch({
  lang,
  set,
}: {
  lang: Lang;
  set: (v: Lang) => void;
}) {
  return (
    <div className="ws-lang" aria-label="Language">
      {(["en", "zh"] as const).map((l) => (
        <button
          key={l}
          lang={l}
          aria-pressed={l === lang}
          onClick={() => set(l)}
        >
          {l === "en" ? "EN" : "中文"}
        </button>
      ))}
    </div>
  );
}
let memoryLanguage: Lang = "zh";
function readLanguage(): Lang {
  try {
    const saved = localStorage.getItem(langKey);
    if (saved === "en" || saved === "zh") return saved;
  } catch {
    /* Storage is optional in offline files. */
  }
  return memoryLanguage;
}
function subscribeLanguage(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(langKey, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(langKey, notify);
  };
}
function setLanguage(l: Lang) {
  memoryLanguage = l;
  try {
    localStorage.setItem(langKey, l);
  } catch {}
  window.dispatchEvent(new Event(langKey));
}
export function useLanguage() {
  const lang = useSyncExternalStore(
    subscribeLanguage,
    readLanguage,
    () => "zh" as const,
  );
  useEffect(() => {
    const before = document.documentElement.lang;
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    return () => {
      document.documentElement.lang = before;
    };
  }, [lang]);
  return [lang, setLanguage] as const;
}
export function promptText(s: string) {
  return typeof document !== "undefined" &&
    document.documentElement.lang === "en"
    ? english(s)
    : s;
}
function present(node: ReactNode): ReactNode {
  if (typeof node === "string")
    return /[\u3400-\u9fff]/.test(node)
      ? " " + english(node) + " "
      : english(node);
  if (Array.isArray(node)) return Children.map(node, present);
  if (!isValidElement<Record<string, unknown>>(node)) return node;
  if (typeof node.type !== "string" && node.type !== Fragment) return node;
  const props = node.props,
    changes: Record<string, unknown> = {};
  for (const k of ["title", "placeholder", "aria-label", "alt"])
    if (typeof props[k] === "string") changes[k] = english(props[k] as string);
  if (
    node.type === "option" &&
    props.value === undefined &&
    typeof props.children === "string"
  )
    changes.value = props.children;
  if (
    node.type !== "pre" &&
    node.type !== "textarea" &&
    props.children !== undefined
  )
    changes.children = present(props.children as ReactNode);
  return Object.keys(changes).length
    ? cloneElement(node as ReactElement<Record<string, unknown>>, changes)
    : node;
}
// Translate presentation at React's render boundary; IDs, form values and ledger inputs keep their original values.
export function Localized({ children }: { children: ReactNode }) {
  return useContext(Locale) === "en" ? present(children) : children;
}
