"use client";

import Link from "next/link";
import { ArrowRight, Code2, Sparkles } from "lucide-react";

/** Shared gate shown when a signed-in player opens a developer-only page. */
export function DeveloperRequiredCard({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="flex flex-1 items-center justify-center px-4 pb-16">
      <div className="w-full max-w-lg rounded-2xl border border-white/[0.08] bg-white/[0.03] p-8 text-center">
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
          <Code2 className="h-6 w-6" />
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-accent">
          <Sparkles className="h-3 w-3" />
          Developer exclusive
        </span>
        <h2 className="mt-4 text-xl font-semibold text-white">
          Developer account required
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          {signedIn
            ? "Your account is a player account. Create a developer profile to unlock the AI Studio, publishing, 5 GB storage, earnings and dev settings."
            : "Sign in, then create a developer profile to unlock the AI Studio, publishing, 5 GB storage, earnings and dev settings."}
        </p>
        <Link
          href="/developer/register"
          className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-[#04120a] transition hover:brightness-110"
        >
          Create developer account
          <ArrowRight className="h-4 w-4" />
        </Link>
        <p className="mt-3 text-xs text-slate-500">
          Takes about a minute — no extra sign-up or payment needed.
        </p>
      </div>
    </div>
  );
}
