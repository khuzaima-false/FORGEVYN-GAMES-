"use client";

import { useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gamepad2,
  Rocket,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  FORGEVYN_REPORT_REASONS,
  FORGEVYN_RULES,
  FORGEVYN_WORKFLOW,
  HOST_AD_HOOKS,
  MESSAGE_EVENTS,
  STARTER_TEMPLATE,
} from "@/lib/mcp/spec";
import { STARTER_TEMPLATE_METADATA } from "@/lib/mcp/starter-template-meta";

export function StudioRules() {
  const [copied, setCopied] = useState(false);

  async function copyRules() {
    const text = [
      "FORGEVYN GAME RULES — follow all of these",
      ...FORGEVYN_RULES.flatMap((section) => [
        "",
        `## ${section.title}`,
        ...section.rules.map((rule) => `- ${rule}`),
      ]),
      "",
      "## Workflow",
      ...FORGEVYN_WORKFLOW,
      "",
      "## Starter templates",
      ...STARTER_TEMPLATE_METADATA.map(
        (template) =>
          `- ${template.id}: ${template.description} Fetch with get_template { "slug": "${template.id}" } or ${template.route}.`,
      ),
      "",
      "## Allowed postMessage events",
      `Game to host: ${MESSAGE_EVENTS.gameToHost.join(", ")}`,
      `Host to game: ${MESSAGE_EVENTS.hostToGame.join(", ")}`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <div className="rounded-2xl border border-accent/20 bg-accent/[0.06] p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-white">
                ForgeVyn game rules
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-400">
                These are the same rules returned by the MCP{" "}
                <code className="rounded bg-black/30 px-1.5 py-0.5 text-accent">
                  get_forgevyn_spec
                </code>{" "}
                tool. AI clients must read and follow them before building,
                deploying or updating games.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={copyRules}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-accent/30 bg-accent/10 px-4 text-xs font-semibold text-accent transition hover:bg-accent/20"
          >
            {copied ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            {copied ? "Copied" : "Copy rules"}
          </button>
        </div>
      </div>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <Rocket className="h-4 w-4 text-accent" />
          Required workflow
        </div>
        <ol className="mt-4 grid gap-2 sm:grid-cols-2">
          {FORGEVYN_WORKFLOW.map((step) => (
            <li
              key={step}
              className="rounded-xl border border-white/[0.06] bg-black/20 px-4 py-3 text-xs text-slate-300"
            >
              {step}
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {FORGEVYN_RULES.map((section) => (
          <section
            key={section.id}
            className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5"
          >
            <h3 className="text-sm font-semibold text-white">{section.title}</h3>
            <ul className="mt-4 space-y-2.5">
              {section.rules.map((rule) => (
                <li
                  key={rule}
                  className="flex items-start gap-2 text-xs leading-relaxed text-slate-300"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <Sparkles className="h-4 w-4 text-accent" />
          Host ad hooks
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {HOST_AD_HOOKS.map((hook) => (
            <div
              key={hook.name}
              className="rounded-xl border border-white/[0.06] bg-black/20 p-4"
            >
              <code className="break-all text-xs font-semibold text-accent">
                {hook.name}
              </code>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                {hook.description}
              </p>
              <code className="mt-2 block break-all rounded-lg bg-black/40 p-2 text-[10px] text-slate-300">
                {hook.example}
              </code>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
          <span className="rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-accent">
            Game → host: {MESSAGE_EVENTS.gameToHost.join(", ")}
          </span>
          <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-slate-300">
            Host → game: {MESSAGE_EVENTS.hostToGame.join(", ")}
          </span>
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <AlertTriangle className="h-4 w-4 text-amber-300" />
          Report reasons
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {FORGEVYN_REPORT_REASONS.map((reason) => (
            <div
              key={reason.value}
              className="rounded-xl border border-white/[0.06] bg-black/20 p-3"
            >
              <p className="text-xs font-medium text-white">{reason.label}</p>
              <p className="mt-1 text-[11px] text-slate-500">{reason.hint}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <Gamepad2 className="h-4 w-4 text-accent" />
          Starter templates & engine
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
          These are the same four playable 9:16 starters returned by MCP{" "}
          <code className="rounded bg-black/30 px-1.5 py-0.5 text-accent">
            get_template
          </code>
          . Each one already contains the ForgeVynMini engine inline.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {STARTER_TEMPLATE_METADATA.map((template) => (
            <a
              key={template.id}
              href={template.route}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl border border-white/[0.06] bg-black/20 p-4 transition hover:border-accent/30"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-semibold text-white">{template.name}</p>
                <span className="rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent">
                  Play 9:16
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                {template.description}
              </p>
              <code className="mt-2 block break-all rounded-lg bg-black/40 p-2 text-[10px] text-accent">
                {`get_template { "slug": "${template.id}" }`}
              </code>
            </a>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <ShieldCheck className="h-4 w-4 text-accent" />
          Minimal starter template
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          The host injects <code>window.ForgeVyn</code> automatically. Do not
          redefine it.
        </p>
        <details className="mt-4">
          <summary className="cursor-pointer text-xs font-medium text-accent">
            Show starter HTML
          </summary>
          <pre className="mt-3 max-h-96 overflow-auto rounded-xl border border-white/[0.06] bg-black/40 p-4 text-[11px] leading-relaxed text-slate-300">
            {STARTER_TEMPLATE}
          </pre>
        </details>
      </section>

      <p className="flex items-center gap-2 text-[11px] text-slate-500">
        External AI clients get this same rulebook from the MCP endpoint. See{" "}
        <ExternalLink className="h-3 w-3" />
        <code>https://forgevyn.com/api/mcp</code>
      </p>
    </div>
  );
}
