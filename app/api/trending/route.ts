import { RateLimitError } from "../../../lib/errors";
import { loadTrending } from "../../../lib/trending";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const list = url.searchParams.get("list") === "new" ? "new" : "trending";
  const fresh = url.searchParams.get("fresh") === "1";
  try {
    const payload = await loadTrending(list, fresh);
    return Response.json(payload);
  } catch (error) {
    if (error instanceof RateLimitError) {
      return Response.json({ error: error.message }, { status: 429 });
    }
    const message = error instanceof Error ? error.message : "The pool list could not be loaded.";
    console.error("[thin-ice] trending failed", message);
    return Response.json({ error: message }, { status: 502 });
  }
}
