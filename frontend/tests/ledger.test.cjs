const test = require("node:test");
const assert = require("node:assert/strict");
const {
  books,
  windowStatement,
} = require("../.test-build/src/lib/ledger.js");
const { events } = require("../.test-build/src/lib/archive.js");

test("each statement balances to zero after withdrawal, without charging on a pause", () => {
  for (const book of books) {
    assert.equal(
      book.rows.reduce((n, r) => n + r.cash, 0n),
      0n,
    );
    assert.equal(
      book.rows.reduce((n, r) => n + r.output, 0n),
      0n,
    );
    assert.equal(book.protected, 10000000n);
    assert.equal(book.rows.filter((r) => r.group === 1).length, 1);
    assert.equal(book.rows.find((r) => r.group === 1).fee, 0n);
    assert.equal(
      book.rows
        .find((r) => r.tag === "SETTLED")
        .summary[1].includes("wallet verified"),
      true,
    );
  }
  assert.equal(books[0].bought, 9957879610257046n);
  assert.equal(books[1].bought, 4977036810308566n);
  assert.equal(books[0].idle, 1);
  assert.equal(books[1].idle, 0);
});

test("sell risk joins one external swap, one Lasna decision and one Base lock", () => {
  const incident = books[1].rows.find((r) => r.tag.startsWith("L2"));
  assert.deepEqual(
    incident.hops.map((h) => h.chain),
    ["Base", "Lasna", "Base"],
  );
  assert.equal(new Set(incident.hops.map((h) => h.hash)).size, 3);
  assert.equal(incident.reason, "WHALE_SELL_B1");
  assert.equal(incident.cycle, "");
  assert.equal(incident.version, "1");
  assert.equal(
    books[0].rows.find((r) => r.tag.startsWith("L3")).reason,
    "LIQUIDITY_DROP_A1",
  );
});

test("late duplicate delivery cannot create a second fill or manufacture stale evidence", () => {
  const rows = events("fill-0");
  const statement = windowStatement(books[0].id, [
    ...rows,
    ...rows,
    ...events("start"),
  ]);
  assert.equal(statement.rows.filter((r) => r.tag === "EXECUTED").length, 1);
  const ignored = {
    ...rows.at(-1),
    name: "CallbackIgnored",
    args: { id: books[0].id },
  };
  assert.equal(windowStatement(books[0].id, [ignored]).rows[0].tag, "IGNORED");
  assert.equal(
    windowStatement(books[0].id, [
      { ...ignored, args: { ...ignored.args, stale: true } },
    ]).rows[0].tag,
    "STALE",
  );
  assert.equal(
    windowStatement(books[0].id, events("recovery-pause-receipt")).rows[0]
      .protected,
    null,
  );
});
