"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Check,
  CheckCheck,
  Heart,
  Loader,
  MessageSquare,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/auth-modal";

type NotificationRow = {
  id: string;
  actor_id: string | null;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

function iconForType(type: string) {
  if (type === "moderation_warning") return <ShieldAlert className="h-4 w-4" />;
  if (type === "game_like") return <Heart className="h-4 w-4" />;
  if (type === "game_comment") return <MessageSquare className="h-4 w-4" />;
  return <Sparkles className="h-4 w-4" />;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";

  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function NotificationCenter({
  variant = "popover",
}: {
  variant?: "popover" | "page";
}) {
  const { user } = useAuth();

  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // The header bell and the full inbox page can both be mounted at once.
  // Supabase pools channels by topic, so a shared topic would make the second
  // instance call .on() on an already-subscribed channel and throw.
  const channelId = useId();
  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;

    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await supabase
      .from("notifications")
      .select(
        "id, actor_id, type, title, body, data, read_at, created_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (fetchError) {
      setError(fetchError.message);
    } else {
      setNotifications((data ?? []) as NotificationRow[]);
    }

    setLoading(false);
  }, [userId]);

  useEffect(() => {
    async function refreshNotifications() {
      await load();
    }

    void refreshNotifications();
  }, [load]);

  useEffect(() => {
    if (!user) return;

    let channel: ReturnType<typeof supabase.channel> | null = null;

    try {
      channel = supabase
        .channel(`notifications:${user.id}:${channelId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${user.id}`,
          },
          () => {
            void load();
          },
        )
        .subscribe();
    } catch {
      // Realtime is a nice-to-have: never let it take down the page.
      channel = null;
    }

    return () => {
      if (channel) void supabase.removeChannel(channel);
    };
  }, [user, load, channelId]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (
        open &&
        panelRef.current &&
        !panelRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  if (!user) return null;

  const unread = notifications.filter((item) => !item.read_at).length;

  async function markAllRead() {
    if (busy || unread === 0) return;

    setBusy(true);
    setError(null);

    const { error: updateError } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("read_at", null);

    setBusy(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setNotifications((items) =>
      items.map((item) => ({
        ...item,
        read_at: item.read_at ?? new Date().toISOString(),
      })),
    );
  }

  async function markRead(id: string) {
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setNotifications((items) =>
      items.map((item) =>
        item.id === id
          ? { ...item, read_at: item.read_at ?? new Date().toISOString() }
          : item,
      ),
    );
  }

  if (variant === "page") {
    return (
      <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-white">All notifications</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {unread === 0 ? "You're all caught up" : `${unread} unread`}
            </p>
          </div>
          <button
            type="button"
            onClick={markAllRead}
            disabled={busy || unread === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-300 transition hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all read
          </button>
        </div>

        {error && (
          <p className="border-b border-rose-500/20 bg-rose-500/10 px-5 py-3 text-xs text-rose-300">
            {error}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader className="h-6 w-6 animate-spin text-accent" />
          </div>
        ) : notifications.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Bell className="mx-auto h-10 w-10 text-slate-600" />
            <p className="mt-4 text-sm font-medium text-white">
              No notifications yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Warnings, likes and comments will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {notifications.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (!item.read_at) void markRead(item.id);
                  }}
                  className={`flex w-full items-start gap-3 px-5 py-4 text-left transition hover:bg-white/[0.04] ${
                    item.read_at ? "opacity-60" : ""
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                      item.type === "moderation_warning"
                        ? "border-amber-400/30 bg-amber-400/10 text-amber-300"
                        : "border-accent/30 bg-accent/10 text-accent"
                    }`}
                  >
                    {iconForType(item.type)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">
                        {item.title}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-500">
                        {formatDate(item.created_at)}
                      </span>
                    </span>
                    <span className="mt-1.5 block whitespace-pre-wrap break-words text-xs text-slate-400">
                      {item.body}
                    </span>
                    {!item.read_at && (
                      <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-medium text-accent">
                        <Check className="h-3 w-3" />
                        Unread
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) void load();
        }}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        title="Notifications"
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-300 transition-colors hover:border-white/20 hover:text-white"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-[#04120a]">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-[80] w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-white/10 bg-[#0b1220] shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-white">Notifications</p>
              <p className="text-[11px] text-slate-500">
                {unread === 0 ? "You're all caught up" : `${unread} unread`}
              </p>
            </div>
            <button
              type="button"
              onClick={markAllRead}
              disabled={busy || unread === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-[11px] font-medium text-slate-300 transition hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all
            </button>
          </div>

          {error && (
            <p className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-2 text-[11px] text-rose-300">
              {error}
            </p>
          )}

          <div className="max-h-[60vh] overflow-y-auto">
            {loading ? (
              <div className="flex justify-center py-10">
                <Loader className="h-5 w-5 animate-spin text-accent" />
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Bell className="mx-auto h-8 w-8 text-slate-600" />
                <p className="mt-3 text-sm font-medium text-white">
                  No notifications yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Warnings, likes and comments will appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {notifications.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!item.read_at) void markRead(item.id);
                      }}
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-white/[0.04] ${
                        item.read_at ? "opacity-60" : ""
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          item.type === "moderation_warning"
                            ? "border-amber-400/30 bg-amber-400/10 text-amber-300"
                            : "border-accent/30 bg-accent/10 text-accent"
                        }`}
                      >
                        {iconForType(item.type)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-white">
                            {item.title}
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-500">
                            {formatDate(item.created_at)}
                          </span>
                        </span>
                        <span className="mt-1 block whitespace-pre-wrap break-words text-[11px] text-slate-400">
                          {item.body}
                        </span>
                        {!item.read_at && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-accent">
                            <Check className="h-3 w-3" />
                            Unread
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-white/[0.06] px-4 py-2 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-[11px] font-medium text-accent hover:underline"
            >
              Open full inbox
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
