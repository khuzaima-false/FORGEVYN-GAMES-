import { publicSupabase } from "@/lib/supabase/public";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  let token: string | null = null;

  try {
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as { token?: unknown };
      token = typeof body.token === "string" ? body.token.trim() : null;
    } else {
      const params = new URLSearchParams(await request.text());
      token = params.get("token");
    }
  } catch {
    token = null;
  }

  if (token) {
    const tokenHash = await sha256Hex(token);
    await publicSupabase.rpc("mcp_oauth_revoke", { p_token_hash: tokenHash });
  }

  // RFC 7009: revocation is idempotent and always returns 200.
  return new Response(null, { status: 200, headers: CORS });
}
