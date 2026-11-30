import { baseState, lasnaState, history } from "../../../lib/live";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id");
  if (id !== null && !/^0x[0-9a-f]{64}$/i.test(id))
    return Response.json({ error: "invalid_strategy_id" }, { status: 400 });
  try {
    const result =
      q.get("chain") === "lasna"
        ? await lasnaState()
        : q.get("chain") === "history"
          ? await history(q.get("end") || undefined)
          : await baseState(q.get("account"), id as `0x${string}` | undefined);
    return new Response(
      JSON.stringify(result, (_, v) => (typeof v === "bigint" ? String(v) : v)),
      {
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
        },
      },
    );
  } catch {
    return Response.json({ error: "暂不可用" }, { status: 503 });
  }
}
