"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  HardDrive,
  Loader,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/auth-modal";

/**
 * Developer onboarding — /developer/register
 *
 * Flow:
 * 1. Reuse the existing Supabase session (auth.uid()) — no second sign-in.
 *    Signed out? The shared auth modal is opened, and the form appears as
 *    soon as the session lands.
 * 2. If a developer_profiles row already exists, skip straight to /studio.
 * 3. Otherwise collect developer name, team/studio name and an optional bio
 *    (max 160 chars) and insert the row for this user.
 * 4. Redirect to the Creator Studio, where publishing is now unlocked.
 */

const BIO_MAX = 160;

const INPUT_CLASS =
  "mt-1.5 w-full rounded-xl border border-white/[0.08] bg-black/30 px-4 py-3 text-sm text-white placeholder:text-slate-600 focus:border-accent/50 focus:outline-none focus:ring-2 focus:ring-accent/30";

const STEPS = [
  { label: "Account", state: "done" },
  { label: "Developer profile", state: "active" },
  { label: "Publish games", state: "upcoming" },
] as const;

const BENEFITS = [
  {
    icon: Code2,
    title: "Public creator page",
    text: "Your developer name, studio and bio appear on every game you ship.",
  },
  {
    icon: HardDrive,
    title: "5 GB asset storage",
    text: "Room for generated game files, thumbnails and assets — usage is tracked against your free 5 GB quota.",
  },
  {
    icon: Sparkles,
    title: "Publish to the Feed",
    text: "Ship straight into the 16:9 grid and the 9:16 vertical shorts feed.",
  },
  {
    icon: ShieldCheck,
    title: "Earn from every play",
    text: "Track ad impressions and request payouts from the earnings dashboard.",
  },
] as const;

type DbError = { code?: string; message?: string } | null;

/** Table not created yet, or not visible to PostgREST's schema cache. */
function isMissingTable(error: DbError): boolean {
  if (!error) return false;

  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (error.message ?? "").toLowerCase().includes("developer_profiles")
  );
}

export default function DeveloperRegisterPage() {
  const { user, loading: authLoading, refreshDeveloper, openAuthModal } = useAuth();
  const router = useRouter();

  const [checking, setChecking] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [developerName, setDeveloperName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Existing session only. If the visitor already has a developer profile we
  // skip onboarding entirely rather than asking them to fill it in twice.
  useEffect(() => {
    if (authLoading || !user) return;

    const userId = user.id;
    let cancelled = false;

    async function checkProfile() {
      const { data, error: checkError } = await supabase
        .from("developer_profiles")
        .select("id")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled) return;

      if (checkError) {
        if (isMissingTable(checkError)) {
          setTableMissing(true);
        } else {
          setLoadError(checkError.message);
        }
        setChecking(false);
        return;
      }

      if (data) {
        router.replace("/studio");
        return;
      }

      setChecking(false);
    }

    checkProfile();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, router]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!user || busy) return;

    const name = developerName.trim();
    const team = teamName.trim();
    const shortBio = bio.trim();

    if (name.length < 2 || name.length > 60) {
      setError("Developer name must be between 2 and 60 characters.");
      return;
    }

    if (team.length < 2 || team.length > 60) {
      setError("Team or studio name must be between 2 and 60 characters.");
      return;
    }

    if (shortBio.length > BIO_MAX) {
      setError(`Bio must be ${BIO_MAX} characters or fewer.`);
      return;
    }

    setBusy(true);
    setError(null);

    const { error: insertError } = await supabase
      .from("developer_profiles")
      .insert({
        id: user.id,
        developer_name: name,
        team_name: team,
        bio: shortBio,
      });

    if (insertError) {
      if (insertError.code === "23505") {
        setError("That developer name is already taken — pick another one.");
      } else if (insertError.code === "23503") {
        setError(
          "Your account profile isn't ready yet — refresh the page and try again.",
        );
      } else if (isMissingTable(insertError)) {
        setTableMissing(true);
      } else {
        setError(insertError.message);
      }
      setBusy(false);
      return;
    }

    refreshDeveloper();
    router.push("/studio");
    router.refresh();
  }

  if (authLoading || (user && checking)) {
    return (
      <PageShell>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-24">
          <Loader className="h-6 w-6 animate-spin text-accent" />
          <p className="text-xs text-slate-500">Checking your developer profile…</p>
        </div>
      </PageShell>
    );
  }

  if (!user) {
    return (
      <PageShell>
        <div className="flex flex-1 items-center justify-center px-4 pb-16">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.06] bg-white/[0.03] p-8 text-center">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
              <Lock className="h-6 w-6" />
            </span>
            <h1 className="text-xl font-semibold text-white">
              Sign in to become a developer
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              We&apos;ll use your existing ForgeVyn account — no extra sign-up. Once
              you&apos;re in, this page picks up where you left off.
            </p>
            <button
              type="button"
              onClick={() =>
                openAuthModal("Sign in to create your developer profile.")
              }
              className="mt-6 flex h-11 w-full items-center justify-center rounded-xl bg-accent text-sm font-semibold text-[#04120a] transition hover:brightness-110"
            >
              Sign in or create account
            </button>
          </div>
        </div>
      </PageShell>
    );
  }

  if (tableMissing) {
    return (
      <PageShell>
        <div className="flex flex-1 items-start justify-center px-4 py-16">
          <div className="w-full max-w-xl rounded-2xl border border-amber-400/30 bg-amber-400/10 p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <h2 className="text-base font-semibold text-amber-100">
                  Developer profiles table not found
                </h2>
                <p className="mt-2 text-sm text-amber-100/80">
                  Run{" "}
                  <code className="rounded bg-black/40 px-1.5 py-0.5 text-xs text-amber-200">
                    supabase/developer-profiles.sql
                  </code>{" "}
                  in the Supabase SQL Editor once, then refresh this page.
                </p>
              </div>
            </div>
          </div>
        </div>
      </PageShell>
    );
  }

  if (loadError) {
    return (
      <PageShell>
        <div className="flex flex-1 items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/20 bg-rose-500/5 p-6 text-center">
            <p className="text-sm text-rose-300">{loadError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 h-10 rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-medium text-white transition-colors hover:bg-white/10"
            >
              Try again
            </button>
          </div>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="mx-auto w-full max-w-5xl px-4 pb-16 pt-10 sm:px-6 lg:px-8">
        <div className="mb-8">
          <span className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
            <Sparkles className="h-3.5 w-3.5" />
            Creator onboarding
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Create your developer account
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            One profile unlocks publishing, storage and payouts. You&apos;re signed
            in as{" "}
            <span className="font-medium text-slate-300">
              @{getUsername(user.user_metadata?.username)}
            </span>{" "}
            — no extra login needed.
          </p>

          <ol className="mt-6 flex flex-wrap items-center gap-2 text-xs">
            {STEPS.map((step) => (
              <li
                key={step.label}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 ${
                  step.state === "done"
                    ? "border-accent/30 bg-accent/10 text-accent"
                    : step.state === "active"
                      ? "border-white/15 bg-white/[0.06] text-white"
                      : "border-white/[0.06] bg-white/[0.02] text-slate-500"
                }`}
              >
                {step.state === "done" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                )}
                {step.label}
              </li>
            ))}
          </ol>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <form
            onSubmit={handleSubmit}
            noValidate
            className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-5 sm:p-6"
          >
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <Code2 className="h-4 w-4 text-accent" />
              Developer details
            </div>

            <div className="mt-5 space-y-5">
              <label className="block">
                <span className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Developer name <span className="text-accent">*</span>
                  </span>
                  <span className="text-slate-500">{developerName.trim().length}/60</span>
                </span>
                <input
                  type="text"
                  value={developerName}
                  onChange={(event) => setDeveloperName(event.target.value)}
                  placeholder="e.g. Nova Bytes"
                  maxLength={60}
                  autoComplete="name"
                  required
                  className={INPUT_CLASS}
                />
                <span className="mt-1 block text-xs text-slate-500">
                  Shown publicly on your games and creator page. 2-60 characters.
                </span>
              </label>

              <label className="block">
                <span className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Team / studio name <span className="text-accent">*</span>
                  </span>
                  <span className="text-slate-500">{teamName.trim().length}/60</span>
                </span>
                <input
                  type="text"
                  value={teamName}
                  onChange={(event) => setTeamName(event.target.value)}
                  placeholder="e.g. Nebula Forge"
                  maxLength={60}
                  autoComplete="organization"
                  required
                  className={INPUT_CLASS}
                />
                <span className="mt-1 block text-xs text-slate-500">
                  The studio credited on your releases. Solo builders can use their own name.
                </span>
              </label>

              <label className="block">
                <span className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Short bio <span className="text-slate-500">(optional)</span>
                  </span>
                  <span
                    className={`tabular-nums ${BIO_MAX - bio.length === 0 ? "text-amber-300" : "text-slate-500"}`}
                  >
                    {BIO_MAX - bio.length} left
                  </span>
                </span>
                <textarea
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  placeholder="What do you build? Keep it short and punchy."
                  maxLength={BIO_MAX}
                  rows={4}
                  className={`resize-none ${INPUT_CLASS}`}
                />
              </label>
            </div>

            {error && (
              <p className="mt-5 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-6 text-sm font-semibold text-[#04120a] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100"
            >
              {busy ? (
                <Loader className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              {busy ? "Creating your profile…" : "Create developer account"}
            </button>

            <p className="mt-3 text-center text-xs text-slate-500">
              Takes about a minute. You can update these details later.
            </p>
          </form>

          <aside className="space-y-6 self-start">
            <section className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <ShieldCheck className="h-4 w-4 text-accent" />
                What you unlock
              </div>

              <ul className="mt-4 space-y-4">
                {BENEFITS.map((benefit) => (
                  <li key={benefit.title} className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-accent">
                      <benefit.icon className="h-4 w-4" />
                    </span>
                    <span>
                      <span className="block text-sm text-white">{benefit.title}</span>
                      <span className="mt-0.5 block text-xs text-slate-400">
                        {benefit.text}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <HardDrive className="h-4 w-4 text-accent" />
                Storage quota
              </div>
              <div
                className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10"
                role="progressbar"
                aria-valuenow={0}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Storage used"
              >
                <div className="h-full w-0 rounded-full bg-accent" />
              </div>
              <p className="mt-2 text-xs text-slate-400">
                0 MB of 5 GB used. Usage is tracked server-side against your free
                quota, so it can&apos;t be faked.
              </p>
            </section>
          </aside>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">
          Already set up?{" "}
          <Link
            href="/studio"
            className="font-medium text-accent underline-offset-2 hover:underline"
          >
            Go to the Studio
          </Link>
        </p>
      </div>
    </PageShell>
  );
}

function PageShell({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col">{children}</div>;
}

function getUsername(value: unknown): string {
  return typeof value === "string" && value.length > 0 ? value : "player";
}
