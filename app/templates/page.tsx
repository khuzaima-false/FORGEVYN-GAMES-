import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Code2, Gamepad2, Layers3 } from "lucide-react";
import { STARTER_TEMPLATE_METADATA } from "@/lib/mcp/starter-template-meta";

export const metadata: Metadata = {
  title: "9:16 starter templates",
  description:
    "Four playable, self-contained 9:16 Canvas starters for ForgeVyn games, with the ForgeVynMini engine inlined.",
};

export default function TemplatesPage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
      <section className="overflow-hidden rounded-[2rem] border border-white/[0.08] bg-white/[0.025] p-6 sm:p-10">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
          <span className="rounded-full border border-accent/25 bg-accent/10 px-3 py-1">
            Starter kits
          </span>
          <span className="rounded-full border border-white/[0.08] bg-black/20 px-3 py-1 text-slate-400">
            9:16 only
          </span>
        </div>

        <h1 className="mt-5 max-w-3xl text-3xl font-semibold tracking-tight text-white sm:text-5xl">
          Four playable vertical games, ready to remix.
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">
          Every template is one self-contained HTML document with the ForgeVynMini
          engine already inlined. External AI agents can fetch the same code through
          the <code className="rounded bg-black/40 px-1.5 py-0.5 text-accent">get_template</code>{" "}
          MCP tool. Deploying always creates a draft in the developer&apos;s Game
          Library.
        </p>

        <div className="mt-7 grid gap-3 text-xs text-slate-400 sm:grid-cols-3">
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5">
            <Gamepad2 className="size-4 text-accent" aria-hidden="true" />
            Pointer, touch and keyboard input helpers
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5">
            <Layers3 className="size-4 text-accent" aria-hidden="true" />
            Score, high score, collisions and game-over restart
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5">
            <Code2 className="size-4 text-accent" aria-hidden="true" />
            Zero-file Web Audio and safe host reward hooks
          </div>
        </div>
      </section>

      <section className="mt-10 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        {STARTER_TEMPLATE_METADATA.map((template) => (
          <article
            key={template.id}
            className="overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.025]"
          >
            <div className="relative aspect-[9/16] overflow-hidden bg-black">
              <iframe
                src={template.route}
                title={`${template.name} playable preview`}
                sandbox="allow-scripts"
                className="h-full w-full border-0"
              />
            </div>

            <div className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-white">{template.name}</h2>
                  <p className="mt-0.5 text-[11px] uppercase tracking-[0.14em] text-slate-500">
                    {template.genre}
                  </p>
                </div>
                <Link
                  href={template.route}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-accent/40 hover:text-accent"
                >
                  Play
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>

              <p className="mt-3 text-sm leading-6 text-slate-400">
                {template.description}
              </p>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {template.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-white/[0.07] bg-black/20 px-2 py-1 text-[10px] font-medium text-slate-500"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              <p className="mt-4 text-xs leading-5 text-slate-500">
                <span className="font-semibold text-slate-300">Controls:</span>{" "}
                {template.controls}
              </p>

              <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/30 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  MCP fetch
                </p>
                <code className="mt-1.5 block break-all text-[11px] leading-5 text-accent">
                  {`get_template { "slug": "${template.id}" }`}
                </code>
              </div>
            </div>
          </article>
        ))}
      </section>

      <section className="mt-10 grid gap-4 rounded-3xl border border-white/[0.08] bg-white/[0.025] p-6 sm:grid-cols-2 sm:p-8">
        <div>
          <h2 className="text-lg font-semibold text-white">Engine access</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Templates inline the engine. The standalone source stays available for
            inspection and for agents that want to understand the API before editing.
          </p>
          <a
            href="/templates/forgevyn-mini-engine.js"
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/10 px-3.5 py-2 text-sm font-medium text-accent transition hover:bg-accent/15"
          >
            <Code2 className="size-4" aria-hidden="true" />
            forgevyn-mini-engine.js
          </a>
        </div>

        <div className="rounded-2xl border border-white/[0.06] bg-black/25 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Host hooks
          </p>
          <ul className="mt-3 space-y-2 text-xs leading-5 text-slate-400">
            <li>
              <code className="text-accent">engine.requestRevive()</code> — asks the host for a rewarded revive.
            </li>
            <li>
              <code className="text-accent">engine.requestReward(type)</code> — asks for a typed reward.
            </li>
            <li>
              <code className="text-accent">engine.onRewardGranted(cb)</code> — receives the host reward result.
            </li>
          </ul>
          <p className="mt-3 text-[11px] leading-5 text-slate-500">
            Game code never embeds ad scripts. The host injects{" "}
            <code className="text-slate-300">window.ForgeVyn</code> before the game runs.
          </p>
        </div>
      </section>
    </main>
  );
}
