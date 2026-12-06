"use client";

import Link from "next/link";
import { Bell, Loader } from "lucide-react";
import { useAuth } from "@/components/auth-modal";
import { NotificationCenter } from "@/components/notification-center";

export default function NotificationsPage() {
  const { user, loading, openAuthModal } = useAuth();

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-24">
        <Loader className="h-6 w-6 animate-spin text-accent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md rounded-2xl border border-white/[0.06] bg-white/[0.03] p-8 text-center">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
            <Bell className="h-6 w-6" />
          </span>
          <h1 className="text-xl font-semibold text-white">Sign in to see notifications</h1>
          <p className="mt-2 text-sm text-slate-400">
            Warnings, likes and comments appear here for signed-in ForgeVyn users.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to read your notifications.")}
            className="mt-6 flex h-11 w-full items-center justify-center rounded-xl bg-accent text-sm font-semibold text-[#04120a] transition hover:brightness-110"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-accent"
        >
          ← Back to feed
        </Link>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
          Notifications
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Your in-app alerts for moderation, likes, comments and future features.
        </p>
      </div>

      <NotificationCenter variant="page" />
    </div>
  );
}
