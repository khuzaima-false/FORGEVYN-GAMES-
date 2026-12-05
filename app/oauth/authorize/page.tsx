"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/auth-modal";
import { DeveloperRequiredCard } from "@/components/developer-required-card";

function Loading() {
  return (
    <div className="flex flex-1 items-center justify-center py-24">
      <Loader className="h-6 w-6 animate-spin text-accent" />
    </div>
  );
}

function AuthorizeInner() {
  const params = useSearchParams();
  const { user, loading, developer, developerLoading, openAuthModal } = useAuth();

  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const responseType = params.get("response_type") ?? "";
  const scope = params.get("scope") ?? "mcp.read mcp.deploy";
  const state = params.get("state") ?? "";
  const codeChallenge = params.get("code_challenge") ?? "";
  const codeChallengeMethod = params.get("code_challenge_method") ?? "";
  const resource = params.get("resource") ?? "https://forgevyn.com/api/mcp";
  const clientName = params.get("client_name") ?? "An AI client";

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invalidRequest =
    !clientId ||
    !redirectUri ||
    responseType !== "code" ||
    !codeChallenge ||
    codeChallengeMethod !== "S256";

  async function approve() {
    if (busy || !user || invalidRequest) return;

    setBusy(true);
    setError(null);

    const { data, error: rpcError } = await supabase.rpc(
      "mcp_oauth_create_code",
      {
        p_client_id: clientId,
        p_redirect_uri: redirectUri,
        p_code_challenge: codeChallenge,
        p_resource: resource,
        p_scope: scope,
      },
    );

    if (rpcError || typeof data !== "string" || !data) {
      setError(rpcError?.message ?? "Could not create an authorization code.");
      setBusy(false);
      return;
    }

    try {
      const target = new URL(redirectUri);
      target.searchParams.set("code", data);
      if (state) target.searchParams.set("state", state);
      window.location.assign(target.toString());
    } catch {
      setError("The client provided an invalid redirect URI.");
      setBusy(false);
    }
  }

  if (loading || (user && developerLoading)) {
    return <Loading />;
  }

  if (!user) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md rounded-2xl border border-white/[0.06] bg-white/[0.03] p-8 text-center">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
            <Lock className="h-6 w-6" />
          </span>
          <h1 className="text-xl font-semibold text-white">Sign in to authorize</h1>
          <p className="mt-2 text-sm text-slate-400">
            {clientName} wants to connect to your ForgeVyn developer account.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to authorize the MCP connection.")}
            className="mt-6 flex h-11 w-full items-center justify-center rounded-xl bg-accent text-sm font-semibold text-[#04120a] transition hover:brightness-110"
          >
            Sign in or create account
          </button>
        </div>
      </div>
    );
  }

  if (!developer) {
    return <DeveloperRequiredCard signedIn />;
  }

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-16 pt-10 sm:px-6">
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-6">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
          <Sparkles className="h-3.5 w-3.5" />
          OAuth authorization
        </span>

        <h1 className="mt-4 text-2xl font-semibold text-white">
          Connect {clientName}
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          This client is asking for access to your ForgeVyn developer account.
        </p>

        <div className="mt-5 space-y-2 rounded-xl border border-white/[0.06] bg-black/20 p-4 text-xs">
          <p className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Developer</span>
            <span className="truncate font-medium text-white">{developer.developer_name}</span>
          </p>
          <p className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Scopes</span>
            <span className="text-right font-medium text-accent">{scope}</span>
          </p>
          <p className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Resource</span>
            <span className="truncate font-medium text-slate-200">{resource}</span>
          </p>
        </div>

        {invalidRequest ? (
          <div className="mt-5 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Invalid authorization request. The client must send a code response
              type, redirect URI, PKCE challenge and S256 challenge method.
            </p>
          </div>
        ) : null}

        {error ? (
          <div className="mt-5 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{error}</p>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={approve}
            disabled={busy || invalidRequest}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-[#04120a] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? (
              <Loader className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            Allow access
          </button>
          <Link
            href="/developer/settings"
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 text-sm font-medium text-slate-300 transition hover:text-white"
          >
            Cancel
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>

        <p className="mt-4 flex items-start gap-2 text-[11px] text-slate-500">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          You can revoke this connection from Dev settings at any time.
        </p>
      </div>
    </div>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <Suspense fallback={<Loading />}>
      <AuthorizeInner />
    </Suspense>
  );
}
