/**
 * Template metadata shared by the MCP spec, Studio UI and public gallery.
 * This file stays free of engine and game code so client components can import
 * it without pulling the full starter HTML into the browser bundle.
 */

export const STARTER_TEMPLATE_IDS = [
  "lane-runner",
  "tap-arcade",
  "shooter-catcher",
  "quick-puzzle",
] as const;

export type StarterTemplateId = (typeof STARTER_TEMPLATE_IDS)[number];

export type StarterTemplateSummary = {
  id: StarterTemplateId;
  name: string;
  description: string;
  genre: string;
  controls: string;
  tags: readonly string[];
  route: string;
};

export const STARTER_TEMPLATE_METADATA: readonly StarterTemplateSummary[] = [
  {
    id: "lane-runner",
    name: "Lane Runner",
    description:
      "A one-touch three-lane vertical dodger. Switch lanes, dodge hazards, collect gems and survive as speed climbs.",
    genre: "Dodger / runner",
    controls: "Tap to cycle lanes. ArrowLeft/ArrowRight or A/D also switch lanes.",
    tags: ["9:16", "canvas", "one-touch", "runner", "dodger"],
    route: "/templates/lane-runner",
  },
  {
    id: "tap-arcade",
    name: "Tap Arcade",
    description:
      "A tap-to-jump flap arcade game. Tap to lift the bird through gaps, score on every pipe and retry instantly.",
    genre: "One-button arcade",
    controls: "Tap/click or Space/ArrowUp/W to flap.",
    tags: ["9:16", "canvas", "flappy", "one-button", "arcade"],
    route: "/templates/tap-arcade",
  },
  {
    id: "shooter-catcher",
    name: "Shooter Catcher",
    description:
      "A vertical auto-fire shooter with a moving bottom ship. Blast descending enemies, catch gems and protect three lives.",
    genre: "Shooter / catcher",
    controls: "Move pointer or use ArrowLeft/ArrowRight or A/D to aim.",
    tags: ["9:16", "canvas", "shooter", "catcher", "auto-fire"],
    route: "/templates/shooter-catcher",
  },
  {
    id: "quick-puzzle",
    name: "Quick Puzzle",
    description:
      "A fast tap-grid reaction challenge. Hit the glowing tile 12 times before three misses, with a shrinking timer.",
    genre: "Reaction / puzzle",
    controls: "Tap the glowing tile. Number keys 1-9 also map to the grid.",
    tags: ["9:16", "canvas", "reaction", "tap-grid", "puzzle"],
    route: "/templates/quick-puzzle",
  },
];

export function isStarterTemplateId(value: string): value is StarterTemplateId {
  return (STARTER_TEMPLATE_IDS as readonly string[]).includes(value);
}
