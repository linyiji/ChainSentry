import { z } from "zod";

const reasons = {
  LIQUIDITY_DROP_A1: "双边储备相对基准下降达到阈值",
  WHALE_SELL_B1: "Pair 单条 Swap 的 mWETH 卖入量达到阈值",
  RESERVE_FLOOR_A1: "池储备低于绝对底线",
  CRON_BUDGET_C2: "Cron 触发预算耗尽",
};
export async function POST(req: Request) {
  const p = z
    .object({
      reason: z.enum(
        Object.keys(reasons) as [
          keyof typeof reasons,
          ...(keyof typeof reasons)[],
        ],
      ),
      observed: z.string().max(100),
      threshold: z.string().max(100),
      transaction: z.string().regex(/^0x[0-9a-f]{64}$/i),
    })
    .safeParse(await req.json().catch(() => null));
  if (!p.success)
    return Response.json({ error: "风险事件字段无效" }, { status: 400 });
  const facts = p.data,
    explanation = reasons[facts.reason];
  return Response.json({
    mode: "fallback_preset",
    summary: explanation,
    ...facts,
  });
}
