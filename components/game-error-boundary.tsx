"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw, SkipForward } from "lucide-react";
import { logGameCrash } from "@/lib/game-crash";

type GameErrorBoundaryProps = {
  gameId: string;
  userId?: string | null;
  onReload: () => void;
  onNext: () => void;
  children: ReactNode;
};

type GameErrorBoundaryState = {
  hasError: boolean;
};

/**
 * Isolates one game player. A render error in the player subtree is logged and
 * replaced with a compact fallback, leaving the rest of the feed untouched.
 */
export class GameErrorBoundary extends Component<
  GameErrorBoundaryProps,
  GameErrorBoundaryState
> {
  state: GameErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): GameErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void logGameCrash({
      gameId: this.props.gameId,
      userId: this.props.userId,
      message: error.message || "Game crashed while rendering.",
      stack: error.stack ?? info.componentStack ?? null,
    });
  }

  componentDidUpdate(prevProps: GameErrorBoundaryProps) {
    if (prevProps.gameId !== this.props.gameId && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  private handleReload = () => {
    this.setState({ hasError: false });
    this.props.onReload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <GameCrashFallback
          onReload={this.handleReload}
          onNext={this.props.onNext}
        />
      );
    }

    return this.props.children;
  }
}

export function GameCrashFallback({
  onReload,
  onNext,
}: {
  onReload: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-[#0b1424] p-6 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-400/10 text-amber-300">
        <AlertTriangle className="h-7 w-7" />
      </span>

      <div>
        <h3 className="text-lg font-semibold text-white">Game hit a snag</h3>
        <p className="mt-1 max-w-xs text-sm text-slate-400">
          The game stopped unexpectedly. Reload it, or move on to the next one.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onReload}
          className="flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-[#04120a] transition hover:brightness-110"
        >
          <RotateCcw className="h-4 w-4" />
          Reload Game
        </button>
        <button
          type="button"
          onClick={onNext}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/10"
        >
          <SkipForward className="h-4 w-4" />
          Next Game
        </button>
      </div>
    </div>
  );
}
