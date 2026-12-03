import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { client, networks } from "./run004-rpc.mjs";

test("Base log reads cover every pinned block in provider-sized pages and propagate a missing page", async (t) => {
  const requests = [];
  let failAt = null;
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const { id, params: [filter] } = JSON.parse(text);
    requests.push(filter);
    const from = Number(filter.fromBlock);
    const tooWide = Number(filter.toBlock) - from >= 200;
    res.end(JSON.stringify(tooWide || from === failAt
      ? { jsonrpc: "2.0", id, error: { code: -32614, message: "page unavailable" } }
      : { jsonrpc: "2.0", id, result: [from] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const rpc = client([networks.baseSepolia, "", "http://127.0.0.1:" + server.address().port], undefined, { canonical: true });
  const address = "0x" + "11".repeat(20);
  const topics = ["0x" + "22".repeat(32)];
  const query = { method: "eth_getLogs", params: [{ address, topics, fromBlock: "0xa", toBlock: "0x3f2" }] };
  assert.deepEqual(await rpc.request(query), [10, 210, 410, 610, 810, 1010]);
  assert.deepEqual(requests.map(r => [Number(r.fromBlock), Number(r.toBlock)]).sort((a, b) => a[0] - b[0]),
    [[10,209],[210,409],[410,609],[610,809],[810,1009],[1010,1010]]);
  for (const r of requests) {
    assert.equal(r.address, address);
    assert.deepEqual(r.topics, topics);
  }
  failAt = 410;
  await assert.rejects(rpc.request(query), /page unavailable/);
});
