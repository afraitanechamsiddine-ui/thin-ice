import { analyzeToken } from "../../../lib/analyze";
import { NotFoundError, RateLimitError, UserInputError } from "../../../lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Server proxy. The browser never sees COINGECKO_API_KEY or the RPC URL. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const mint = url.searchParams.get("mint") ?? "";
  const fresh = url.searchParams.get("fresh") === "1";
  try {
    const analysis = await analyzeToken(mint, { fresh });
    return Response.json(analysis);
  } catch (error) {
    return errorResponse(error);
  }
}

function errorResponse(error: unknown): Response {
  if (error instanceof UserInputError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof NotFoundError) {
    return Response.json({ error: error.message }, { status: 404 });
  }
  if (error instanceof RateLimitError) {
    return Response.json({ error: error.message }, { status: 429 });
  }
  console.error("[thin-ice] analyze failed", error instanceof Error ? error.message : error);
  const message = error instanceof Error && error.message
    ? error.message
    : "Something broke while reading this token. Nothing was guessed.";
  return Response.json({ error: message }, { status: 502 });
}
