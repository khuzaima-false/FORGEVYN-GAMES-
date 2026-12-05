import { publicSupabase } from "@/lib/supabase/public";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonError(status: number, error: string, description: string) {
  return Response.json(
    { error, error_description: description },
    { status, headers: CORS },
  );
}

function formValue(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/** OAuth 2.0 Dynamic Client Registration (RFC 7591). */
export async function POST(request: Request) {
  let raw: unknown;

  try {
    raw = await request.json();
  } catch {
    return jsonError(400, "invalid_request", "Body must be JSON.");
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return jsonError(400, "invalid_request", "Body must be a JSON object.");
  }

  const body = raw as Record<string, unknown>;
  const redirectUrisRaw = body.redirect_uris;

  if (!Array.isArray(redirectUrisRaw) || redirectUrisRaw.length === 0) {
    return jsonError(
      400,
      "invalid_client_metadata",
      "redirect_uris must be a non-empty array.",
    );
  }

  const redirectUris = redirectUrisRaw
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);

  if (redirectUris.length === 0) {
    return jsonError(
      400,
      "invalid_client_metadata",
      "redirect_uris must contain at least one URL.",
    );
  }

  const clientName = formValue(body, "client_name") ?? "MCP client";
  const authMethod =
    formValue(body, "token_endpoint_auth_method") ?? "none";

  const { data, error } = await publicSupabase.rpc("mcp_oauth_register_client", {
    p_redirect_uris: redirectUris,
    p_client_name: clientName,
    p_token_endpoint_auth_method: authMethod,
  });

  if (error || !data) {
    return jsonError(
      400,
      "invalid_client_metadata",
      error?.message ?? "Could not register client.",
    );
  }

  return new Response(JSON.stringify(data), {
    status: 201,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}
