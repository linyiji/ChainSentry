// UI-driven local Anvil runs. Each order owns isolated nodes so a shock cannot affect another order.
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
const runner = fileURLToPath(
  new URL("../../contracts/script/v2/lean-run.mjs", import.meta.url),
);

export function priceOrders() {
  const dir=join(homedir(),".local","state","chainsentry","anvil-price-orders");
  mkdirSync(dir,{recursive:true,mode:0o700});
  const orders = new Map();
  for(const file of readdirSync(dir).filter(f=>/^[a-f0-9-]{36}\.json$/.test(f))){
    const saved=JSON.parse(readFileSync(join(dir,file),"utf8"));
    orders.set(saved.attempt,{state:{...saved,archived:true,busy:false},child:null});
  }
  function persist(state){
    const file=join(dir,state.attempt+".json");
    const temp=file+"."+process.pid+".tmp";
    writeFileSync(temp,JSON.stringify(state),{mode:0o600});renameSync(temp,file);
  }
  const view = () => Array.from(orders.values(), (o) => o.state);
  function start(id) {
    if (orders.has(id)) return;
    if ([...orders.values()].filter((o) => o.child?.connected).length >= 4)
      throw Error("Finish an active rehearsal before starting another.");
    const child = fork(runner, ["--run004b-rounds", "--price-exit"], {
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    });
    const order = {
      child,
      state: {
        attempt: id,
        next: "starting",
        receipts: {},
        createdAt: Date.now(),
      },
    };
    orders.set(id, order);
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    child.on("message", (update) => {
      Object.assign(order.state, update, { busy: false });
      persist(order.state);
      if(update.next==="done" && child.connected)child.disconnect();
    });
    child.on("error", () =>
      Object.assign(order.state, { next: "failed", busy: false }),
    );
    child.on("exit", () => {
      if (order.state.next !== "done")
        Object.assign(order.state, { next: "failed", busy: false });
    });
  }
  return {
    handle(id, action) {
      if (action === "start") start(id);
      else if (action !== "list") {
        const o = orders.get(id);
        if (!o) throw Error("Unknown local order");
        if (
          ["approve", "create", "bind", "attach", "up", "down"].includes(
            action,
          ) &&
          o.child?.connected && o.state.next === action &&
          !o.state.busy
        ) {
          o.state.busy = true;
          o.child.send(action);
        }
      }
      return view();
    },
    close() {
      for (const o of orders.values())
        if (o.child?.connected) o.child.disconnect();
    },
  };
}
