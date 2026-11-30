import { z } from "zod";
import { model } from "../../../lib/model";
import {
  contextSchema,
  formSchema,
  parameters,
  preset,
  presets,
  resultSchema,
} from "../../../lib/ruleSchema";
const alternatives = [
  "选择定投预设",
  "设置双边池深跌幅",
  "设置单笔定投金额和次数",
];
export async function POST(req: Request) {
  const input = z
    .object({
      intent: z.string().trim().min(1).max(1000),
      context: contextSchema.optional(),
    })
    .safeParse(await req.json().catch(() => null));
  if (!input.success)
    return Response.json({ error: "规则输入或储备快照无效" }, { status: 400 });
  const { intent, context } = input.data;
  const answer = (data: unknown) => Response.json(resultSchema.parse(data));
  const reject = (
    status: "unsupported_intent" | "needs_clarification",
    message: string,
  ) => answer({ status, message, alternatives, mode: "fallback_preset" });
  if (
    /推特|跑路|新闻|利空|美联储|加息|twitter|tweet|news|fed\b|sentiment|社交|舆情/i.test(
      intent,
    )
  )
    return reject("unsupported_intent", "合约无法观测该链下条件：" + intent);
  const index = presets.findIndex((p) => p === intent);
  // Only consume fully matched grammar. Unknown clauses cannot disappear in fallback or model output.
  const match = intent.match(
    /^(?:每次(?:买入|投入)?|定投|买入)\s*(\d+(?:\.\d{1,6})?)\s*m?USDC\s*[,，×x]?\s*(?:共|连续|分)?(\d{1,4})\s*(?:笔|次)(?:[,， ]+(?:双边)?池深(?:下跌|下降|跌)\s*(\d{1,2})%\s*(?:时|就)?(?:暂停|停投))?$/i,
  );
  const english = intent.match(
    /^(?:buy|invest)\s+(\d+(?:\.\d{1,6})?)\s+m?usdc\s+(?:for\s+)?(\d{1,4})\s+times(?:,?\s+pause at (\d{1,2})% depth loss)?$/i,
  );
  const terms = match || english;
  if (index < 0 && !terms)
    return reject(
      "needs_clarification",
      "请选择预设，或填写“定投 10 mUSDC，共2次，双边池深下跌20%暂停”。未覆盖的描述：" +
        intent,
    );
  if (!context)
    return reject("needs_clarification", "需要指定池的非零储备和读取区块");
  const draft = preset(Math.max(index, 0), context);
  if (terms) {
    draft.amountPerExecution = terms[1];
    draft.maxExecutions = String(Number(terms[2]));
    if (
      +terms[1] <= 0 ||
      +terms[2] <= 0 ||
      (terms[3] !== undefined && Number(terms[3]) === 0)
    )
      return reject("needs_clarification", "金额、次数与跌幅必须为正数");
    const { parseUnits, formatUnits } = await import("viem");
    draft.maxTotalSpend = formatUnits(
      parseUnits(terms[1], 6) * BigInt(terms[2]),
      6,
    );
    if (terms[3]) draft.maxReserveDropBps = String(Number(terms[3]) * 100);
  }
  if (!formSchema.safeParse(draft).success)
    return reject("needs_clarification", "该金额或储备阈值超出合约可用范围");
  const validated = await model(
    "Compile this intent into a draft. Start with defaults, apply every explicitly requested amount, count and percent. Compute total budget as amount times count and convert percentages to bps. Return JSON {draft}. Preserve string fields as decimal strings.",
    { intent, defaults: preset(Math.max(index, 0), context), context },
  );
  const agreed =
    validated?.draft &&
    Object.entries(draft).every(([k, v]) => validated.draft[k] === v);
  const raw = Object.fromEntries(
    Object.entries(parameters(draft)).map(([k, v]) => [
      k,
      typeof v === "boolean" ? v : String(v),
    ]),
  );
  return answer({
    status: "compiled",
    mode: agreed ? "llm" : "fallback_preset",
    message: "签名前请核对全部参数",
    draft,
    context,
    raw,
  });
}
