import { supabase } from "@/lib/supabase/client";

/**
 * Game crash logging.
 *
 * Games run inside a sandboxed iframe, so their uncaught errors never reach
 * the parent React tree. For raw HTML games we inject a tiny bridge into the
 * iframe document; it forwards window error / unhandledrejection events to
 * this page with postMessage. URL games are isolated by the browser, so the
 * player can only report load failures for those.
 */

const MAX_MESSAGE = 2000;
const MAX_STACK = 8000;

export type GameCrashInput = {
  gameId: string;
  userId?: string | null;
  message: string;
  stack?: string | null;
};

function clean(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export async function logGameCrash({
  gameId,
  userId,
  message,
  stack,
}: GameCrashInput): Promise<void> {
  const errorMessage =
    clean(message || "Unknown game error", MAX_MESSAGE) || "Unknown game error";
  const stackTrace = stack ? clean(stack, MAX_STACK) || null : null;

  try {
    const { error } = await supabase.from("game_crash_logs").insert({
      game_id: gameId,
      user_id: userId ?? null,
      error_message: errorMessage,
      stack_trace: stackTrace,
    });

    if (error) {
      // A missing table or RLS issue must never break the feed.
      console.warn("[forgevyn] Could not save game crash log:", error.message);
    }
  } catch (error) {
    console.warn("[forgevyn] Could not save game crash log:", error);
  }
}

const CRASH_BRIDGE = `<script>
(function () {
  function send(message, stack) {
    try {
      window.parent.postMessage({
        source: "forgevyn-game",
        type: "crash",
        message: message ? String(message) : "Game runtime error",
        stack: stack ? String(stack) : null
      }, "*");
    } catch (error) {}
  }

  window.addEventListener("error", function (event) {
    var error = event.error;
    send(
      event.message || (error && error.message) || "Uncaught game error",
      error && error.stack
    );
  });

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    send(
      (reason && reason.message) || String(reason || "Unhandled game rejection"),
      reason && reason.stack
    );
  });
})();
<\/script>`;

/**
 * Put the crash bridge at the top of a raw HTML game. Keeps the game's own
 * markup intact and works inside the existing sandbox (no allow-same-origin).
 */
export function injectCrashBridge(html: string): string {
  // Run before the game's own scripts so even an early head script is caught.
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(
      /<head[^>]*>/i,
      (match) => `${match}${CRASH_BRIDGE}`,
    );
  }

  if (/<body[^>]*>/i.test(html)) {
    return html.replace(/<body[^>]*>/i, (match) => `${match}${CRASH_BRIDGE}`);
  }

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${CRASH_BRIDGE}</head>`);
  }

  if (/^<!doctype[^>]*>/i.test(html)) {
    return html.replace(
      /^<!doctype[^>]*>/i,
      (match) => `${match}${CRASH_BRIDGE}`,
    );
  }

  return `${CRASH_BRIDGE}${html}`;
}
