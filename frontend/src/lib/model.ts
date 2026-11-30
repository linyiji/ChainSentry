// Server-side only. The model has no wallet, RPC bindings or tools.
import "server-only";
export async function model(system: string, input: unknown) {
  if (!process.env.LLM_API_KEY) return null;
  try {
    const r = await fetch(
      (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(
        /\/$/,
        "",
      ) + "/chat/completions",
      {
        method: "POST",
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: "Bearer " + process.env.LLM_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.LLM_MODEL || "gpt-4o-mini",
          messages: [
            { role: "system", content: system },
            { role: "user", content: JSON.stringify(input) },
          ],
          response_format: { type: "json_object" },
        }),
      },
    );
    if (!r.ok) return null;
    return JSON.parse((await r.json()).choices[0].message.content);
  } catch {
    return null;
  }
}
