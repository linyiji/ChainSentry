import { compileRequest } from "../../../../lib/server/form-policy";
import type {
  CompileRequest,
  CompileResult,
  Wire,
} from "../../../../lib/api-contracts";
import { ServiceError, reply, failure } from "../../../../lib/server/response";
export async function POST(request: Request) {
  const id = crypto.randomUUID();
  try {
    const body: CompileRequest = await request.json();
    const d = compileRequest(body);
    const result: Wire<CompileResult> = {
      normalizedPolicy: JSON.parse(
        JSON.stringify(d.policy, (_, v) =>
          typeof v === "bigint" ? String(v) : v,
        ),
      ),
      policyVersion: 1,
      policyCommitment: d.policyHash,
      vault: d.vault,
      chainId: d.chainId,
      depositRaw: d.depositRaw,
      warnings: d.warnings,
      watchedSources: d.watchedSources,
      bundleHash: d.bundleHash,
    };
    return reply(id, result);
  } catch {
    return failure(
      id,
      new ServiceError(
        "ERR_INVALID_INPUT",
        "Invalid policy, deposit or fingerprint domain",
      ),
    );
  }
}
