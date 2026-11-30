import data from "./run.json";
export type Args = Record<string, unknown>;
export type EventRow = {
  chainId?:number;
  time?: number | null;
  name: string;
  args: Args;
  hash: string;
  block: string | number;
  index: number;
};
type Receipt = {
  from: string;
  timestamp: number | null;
  file: string;
  hash: string;
  block: number;
  events: { name: string; args: Args; emitter: string; index: number }[];
};
export const receipts: Receipt[] = data.receipts;
export const receipt = (f: string) => receipts.find((r) => r.file === f)!;
export const events = (f: string) =>
  receipt(f).events.map((e) => ({
    ...e,
    hash: receipt(f).hash,
    block: receipt(f).block,
  }));
export const event = (f: string, name: string) =>
  events(f).find((e) => e.name === name)!.args;
export const run = data;
export const stages = [
  { title: "首次成交", files: ["fill-0"] },
  {
    title: "撤池与本地拦截",
    files: ["drain-receipt", "recovery-pause-receipt"],
  },
  {
    title: "暂停观察窗口",
    files: ["recovery-pause-receipt"],
  },
  { title: "人工恢复", files: ["resume"] },
  { title: "第二次成交", files: ["fill-1"] },
  { title: "提现与结算", files: ["withdraw", "fees"] },
];
