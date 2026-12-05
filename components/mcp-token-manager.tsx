"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";

type McpTokenRow = {
  id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
};

const ENDPOINT = "https://forgevyn.com/api/mcp";

function tokenErrorMessage(error: { code?: string; message?: string }): string {
  if (error.code === "42P01" || error.code === "PGRST205") {
    return "MCP tokens aren't set up yet — run supabase/mcp.sql in the Supabase SQL editor.";
  }

  if (error.code === "23505") {
    return "That token already exists. Generate a new one.";
  }

  if (error.code === "42501") {
    return "You don't have permission to manage MCP tokens.";
  }

  return error.message || "Could not manage MCP tokens right now.";
}

function formatDate(value: string | null): string {
  if (!value) return "Never";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function generateTokenValue(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const hex = Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return `fv_live_${hex}`;
}

export function McpTokenManager({ developerId }: { developerId: string }) {
  const [tokens, setTokens] = useState<McpTokenRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const refresh = useCallback(() => {
    setRefreshToken((token) => token + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);

      const { data, error: loadError } = await supabase
        .from("mcp_tokens")
        .select("id, label, created_at, last_used_at")
        .order("created_at", { ascending: false });

      if (cancelled) return;

      if (loadError) {
        setError(tokenErrorMessage(loadError));
      } else {
        setTokens((data ?? []) as McpTokenRow[]);
      }

      setLoading(false);
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [developerId, refreshToken]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;

    const name = label.trim();

    if (name.length < 1 || name.length > 80) {
      setError("Token label must be between 1 and 80 characters.");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    setNewToken(null);

    const token = generateTokenValue();
    const tokenHash = await sha256Hex(token);

    const { error: insertError } = await supabase.from("mcp_tokens").insert({
      user_id: developerId,
      token_hash: tokenHash,
      label: name,
    });

    setBusy(false);

    if (insertError) {
      setError(tokenErrorMessage(insertError));
      return;
    }

    setLabel("");
    setNewToken(token);
    setNotice("Token created — copy it now. The raw token is never shown again.");
    refresh();
  }

  async function handleRevoke(id: string) {
    if (busy) return;

    setBusy(true);
    setError(null);
    setNotice(null);

    const { error: deleteError } = await supabase
      .from("mcp_tokens")
      .delete()
      .eq("id", id);

    setBusy(false);

    if (deleteError) {
      setError(tokenErrorMessage(deleteError));
      return;
    }

    setNotice("Token revoked.");
    refresh();
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copied to clipboard.");
    } catch {
      setError("Couldn't copy automatically — select the text and copy it.");
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
          <KeyRound className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium text-white">Remote MCP access</h2>
          <p className="mt-1 text-xs text-slate-400">
            Generate a personal token so Cursor, Claude, ChatGPT or any MCP agent
            can read the 9:16 spec and deploy games to your developer account.
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/20 p-3">
        <p className="text-[11px] uppercase tracking-wide text-slate-500">
          MCP endpoint
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <code className="break-all text-xs text-accent">{ENDPOINT}</code>
          <button
            type="button"
            onClick={() => copy(ENDPOINT)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-300 transition-colors hover:text-white"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy
          </button>
        </div>
      </div>

      <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          maxLength={80}
          placeholder="Token label, e.g. Cursor laptop"
          className="h-11 flex-1 rounded-xl border border-white/[0.08] bg-black/30 px-4 text-sm text-white placeholder:text-slate-600 focus:border-accent/50 focus:outline-none focus:ring-2 focus:ring-accent/30"
        />
        <button
          type="submit"
          disabled={busy}
          className="flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-[#04120a] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <Loader className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
          Generate token
        </button>
      </form>

      {newToken && (
        <div className="mt-4 rounded-xl border border-accent/30 bg-accent/10 p-4">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-accent">
                Copy this token now — it won&apos;t be shown again.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-black/40 p-2 text-xs text-white">
                  {newToken}
                </code>
                <button
                  type="button"
                  onClick={() => copy(newToken)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-[#04120a] transition hover:brightness-110"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy token
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </p>
      )}

      {notice && (
        <p className="mt-4 flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/10 p-3 text-xs text-accent">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </p>
      )}

      <div className="mt-5">
        <h3 className="text-xs font-medium text-slate-300">Active tokens</h3>

        {loading ? (
          <div className="mt-3 flex items-center justify-center py-6">
            <Loader className="h-5 w-5 animate-spin text-accent" />
          </div>
        ) : tokens.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No MCP tokens yet. Generate one above to connect an AI client.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {tokens.map((token) => (
              <li
                key={token.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">
                    {token.label}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Created {formatDate(token.created_at)} · Last used{" "}
                    {formatDate(token.last_used_at)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevoke(token.id)}
                  disabled={busy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="mt-4 text-[11px] text-slate-500">
        Configure your client with Bearer auth and the endpoint above. The server
        stores only a SHA-256 hash of each token, never the raw value. See{" "}
        <Link href="/studio" className="text-accent hover:underline">
          AI Studio
        </Link>{" "}
        for game rules.
      </p>
    </section>
  );
}
