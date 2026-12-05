import { publicSupabase } from "@/lib/supabase/public";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const RESOURCE = "https://forgevyn.com/api/mcp";

function jsonError(status: number, error: string, description: string) {
  return Response.json(
    { error, error_description: description },
    { status, headers: CORS },
  );
}

function getField(
  body: Record<string, unknown>,
  headers: Headers,
  key: string,
): string | null {
  const direct = body[key];
  if (typeof direct === "string" && direct.trim()) return direct.trim();

  const authorization = headers.get("authorization") ?? "";
  if (key === "client_id" && /^Basic\s+/i.test(authorization)) {
    try {
      const decoded = atob(authorization.replace(/^Basic\s+/i, ""));
      const [id] = decoded.split(":");
      if (id) return id;
    } catch {}
  }

  if (key === "client_secret" && /^Basic\s+/i.test(authorization)) {
    try {
      const decoded = atob(authorization.replace(/^Basic\s+/i, ""));
      const [, secret] = decoded.split(":");
      if (secret) return secret;
    } catch {}
  }

  return null;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );

  const bytes = new Uint8Array(digest);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function tokenResponse(data: Record<string, unknown>, fallbackRefresh: string | null) {
  return new Response(
    JSON.stringify({
      access_token: data.access_token,
      refresh_token: data.refresh_token ?? fallbackRefresh,
      token_type: "Bearer",
      expires_in: data.expires_in,
      scope: data.scope,
    }),
    { headers: { "Content-Type": "application/json", ...CORS } },
  );
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  let body: Record<string, unknown> = {};

  try {
    if (contentType.includes("application/json")) {
      const parsed = await request.json();
      if (parsed && typeof parsed === "object") {
        body = parsed as Record<string, unknown>;
      }
    } else {
      const text = await request.text();
      const params = new URLSearchParams(text);
      params.forEach((value, key) => {
        body[key] = value;
      });
    }
  } catch {
    return jsonError(400, "invalid_request", "Could not parse request body.");
  }

  const grantType = getField(body, request.headers, "grant_type");
  const clientId = getField(body, request.headers, "client_id");
  const clientSecret = getField(body, request.headers, "client_secret");
  const resource = getField(body, request.headers, "resource") ?? RESOURCE;

  if (!clientId) {
    return jsonError(400, "invalid_client", "client_id is required.");
  }

  if (grantType === "authorization_code") {
    const code = getField(body, request.headers, "code");
    const codeVerifier = getField(body, request.headers, "code_verifier");
    const redirectUri = getField(body, request.headers, "redirect_uri");

    if (!code || !codeVerifier || !redirectUri) {
      return jsonError(
        400,
        "invalid_request",
        "code, code_verifier and redirect_uri are required.",
      );
    }

    const codeHash = await sha256Hex(code);
    const codeChallenge = await pkceChallenge(codeVerifier);

    const { data, error } = await publicSupabase.rpc("mcp_oauth_exchange_code", {
      p_code_hash: codeHash,
      p_client_id: clientId,
      p_redirect_uri: redirectUri,
      p_resource: resource,
      p_code_challenge: codeChallenge,
      p_client_secret: clientSecret,
    });

    if (error || !data) {
      return jsonError(
        400,
        "invalid_grant",
        error?.message ?? "Invalid authorization code or PKCE verifier.",
      );
    }

    return tokenResponse(data as Record<string, unknown>, null);
  }

  if (grantType === "refresh_token") {
    const refreshToken = getField(body, request.headers, "refresh_token");

    if (!refreshToken) {
      return jsonError(400, "invalid_request", "refresh_token is required.");
    }

    const refreshHash = await sha256Hex(refreshToken);
    const { data, error } = await publicSupabase.rpc("mcp_oauth_refresh", {
      p_refresh_token_hash: refreshHash,
      p_client_id: clientId,
      p_resource: resource,
    });

    if (error || !data) {
      return jsonError(
        400,
        "invalid_grant",
        error?.message ?? "Invalid or expired refresh token.",
      );
    }

    return tokenResponse(data as Record<string, unknown>, refreshToken);
  }

  return jsonError(400, "unsupported_grant_type", "Unsupported grant_type.");
}
