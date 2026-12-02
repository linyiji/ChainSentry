import { signingHealth } from "../../../../lib/server/signing-health";
import { failure, reply } from "../../../../lib/server/response";
export const dynamic = "force-dynamic";
export async function GET() {
  const id = crypto.randomUUID();
  try {
    return reply(id, await signingHealth());
  } catch (e) {
    return failure(id, e);
  }
}
