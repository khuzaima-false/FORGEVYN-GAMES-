/**
 * ForgeVyn remote MCP specification.
 * Shared by the /api/mcp tools and the developer dashboard.
 */

export const FORGEVYN_BUCKET = "game-bundles";
export const FORGEVYN_RATIO = "9:16";

export const VERTICAL_CONTAINER_RULES = {
  ratio: FORGEVYN_RATIO,
  aspectRatioCss: "aspect-ratio: 9 / 16;",
  designSize: { width: 1080, height: 1920 },
  viewport: '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  rootCss:
    "html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #060913; } " +
    "#game { width: 100vw; height: 100vh; max-width: 100%; max-height: 100%; " +
    "aspect-ratio: 9 / 16; margin: 0 auto; overflow: hidden; }",
  rules: [
    "Every game is strictly 9:16 — there is no 16:9 toggle.",
    "Use the full viewport inside the iframe; no fixed 16:9 canvas.",
    "No AI tags or AI percentage badges — games are judged by playability only.",
    "Keep all HTML, CSS and JavaScript in one self-contained document.",
    "Ad and lifecycle events must use window.parent.postMessage with the documented types.",
    "Active play time is counted automatically by the host while the game tab is visible.",
  ],
} as const;

export const FORGEVYN_REPORT_REASONS = [
  {
    value: "broken",
    label: "Broken / Won't Load",
    hint: "It crashes, freezes, or never starts.",
  },
  {
    value: "inappropriate",
    label: "Inappropriate Content",
    hint: "Adult content, hate, or another policy violation.",
  },
  {
    value: "spam",
    label: "Spam / Misleading",
    hint: "Fake game, misleading title, or repeated spam.",
  },
  {
    value: "clickbait",
    label: "Fake / Clickbait Thumbnail",
    hint: "Thumbnail does not match a low-effort game or tricks players into tapping.",
  },
  {
    value: "other",
    label: "Other",
    hint: "Something else the moderators should know.",
  },
] as const;

export type ForgeVynReportReason =
  (typeof FORGEVYN_REPORT_REASONS)[number]["value"];

export const FORGEVYN_RULES = [
  {
    id: "format",
    title: "Strict 9:16 format",
    rules: [
      "Every ForgeVyn game is strictly 9:16. There is no 16:9 toggle and no landscape mode.",
      "Include <meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">.",
      "The root game container must declare aspect-ratio: 9 / 16 or data-forgevyn-ratio=\"9:16\".",
      "Design for 1080 x 1920 and fill the iframe viewport; do not hardcode a 16:9 canvas.",
    ],
  },
  {
    id: "bundle",
    title: "Self-contained bundle",
    rules: [
      "Keep all HTML, CSS and JavaScript in one complete HTML document passed as the code argument.",
      "Do not use external script, stylesheet, image or font URLs.",
      "Do not nest iframes, frames, objects or embeds inside the game.",
      "Games must run fully in the browser with no downloads, external servers or paid requirements.",
      "Use only assets you own or have permission to use.",
      "No hate speech, explicit content, harmful material or misleading claims.",
      "No AI tags, AI percentages or AI badges — games are judged by playability only.",
    ],
  },
  {
    id: "workflow",
    title: "MCP deploy and update workflow",
    rules: [
      "Call get_forgevyn_spec before building so you follow the current rules.",
      "Call list_games before update_game to find the correct gameId UUID (for example, Neon Drift).",
      "deploy_game uses the AI-provided title and always creates a draft game; it never publishes.",
      "Publish or unpublish games from Studio → Game Library, not from the MCP tools.",
      "update_game changes title, description and/or code and increments the version.",
      "Banned games are locked: they cannot be updated, republished, re-uploaded or deleted by the developer.",
    ],
  },
  {
    id: "ads",
    title: "Premade host ad hooks",
    rules: [
      "ForgeVyn.requestRevive() asks the host for a rewarded ad that revives the current run.",
      "ForgeVyn.requestReward(type) asks for a rewarded ad with a short type such as 'coins', 'life' or 'boost'.",
      "ForgeVyn.onRewardGranted(cb) registers the callback that receives { kind, rewardType, granted }.",
      "The host injects these hooks before the game scripts; do not redefine window.ForgeVyn.",
      "Only send the documented postMessage types: REQUEST_AD, GAME_OVER and PLAY_TIME_PING.",
      "Messages must use source: \"forgevyn-game\" and a plain detail object.",
      "The host replies only with REWARD_GRANTED; do not accept any other host event.",
      "Active play time is counted automatically by the host while the game tab is visible; do not fake pings.",
    ],
  },
  {
    id: "storage",
    title: "Storage and thumbnails",
    rules: [
      "Each developer gets 5 GB (5,368,709,120 bytes) of storage enforced in Supabase.",
      "Game code, uploaded thumbnails and assets count toward the quota.",
      "deploy_game and update_game recheck the quota on the server before saving.",
      "There is no game-count cap; only the byte quota matters.",
      "Thumbnails must match the game.",
      "Fake or clickbait thumbnails on low-effort games forfeit ad revenue, block monetization and can be reported.",
      "Players can report thumbnail or clickbait issues with the Fake / Clickbait Thumbnail reason.",
    ],
  },
  {
    id: "earnings",
    title: "Earnings and monetization",
    rules: [
      "Request Monetization unlocks only after at least 10,000 plays AND 10,000 minutes (600,000 active seconds).",
      "Feed ad cards appear every six games.",
      "Feed-card creator share is 65% of the event revenue, weighted strictly by active play_seconds across those six games, and only for creators with monetization_status = 'approved'.",
      "Premade revive/reward hooks pay 100% of the 65% creator share to the creator of the specific game that requested the ad, when approved.",
      "Revenue is calculated only in Supabase Postgres SQL/RPC with exact NUMERIC math.",
      "Balances, ledger rows and payouts cannot be written from the browser.",
    ],
  },
] as const;

export const FORGEVYN_WORKFLOW = [
  "1. Call get_forgevyn_spec and read every rule.",
  "2. Build a self-contained 9:16 HTML game using the starter template.",
  "3. Call deploy_game with a title and code — the game is created as draft.",
  "4. Call list_games to find the gameId when you need to revise a game.",
  "5. Call update_game with the gameId and replacement code.",
  "6. Ask the developer to publish the draft in Studio → Game Library.",
] as const;

export const HOST_AD_HOOKS = [
  {
    name: "ForgeVyn.requestRevive()",
    description:
      "Ask the host for a rewarded ad that revives the current run. Resolves through onRewardGranted.",
    example: "ForgeVyn.requestRevive();",
  },
  {
    name: "ForgeVyn.requestReward(type)",
    description:
      "Ask the host for a rewarded ad. type is a short string such as 'coins', 'life' or 'boost'.",
    example: "ForgeVyn.requestReward('coins');",
  },
  {
    name: "ForgeVyn.onRewardGranted(cb)",
    description:
      "Register a callback fired when the host grants an ad reward. The callback receives { kind, rewardType, granted }.",
    example:
      "ForgeVyn.onRewardGranted(({ kind, rewardType }) => giveReward(rewardType));",
  },
] as const;

export const MESSAGE_EVENTS = {
  gameToHost: ["REQUEST_AD", "GAME_OVER", "PLAY_TIME_PING"] as const,
  hostToGame: ["REWARD_GRANTED"] as const,
  envelope: {
    source: "forgevyn-game",
    type: "REQUEST_AD | GAME_OVER | PLAY_TIME_PING",
    detail: "object",
  },
} as const;

export const STARTER_TEMPLATE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>My ForgeVyn Game</title>
  <style>
    html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #060913; }
    #game {
      width: 100vw; height: 100vh; max-width: 100%; max-height: 100%;
      aspect-ratio: 9 / 16; margin: 0 auto; overflow: hidden;
      font-family: system-ui, sans-serif; color: #e2e8f0;
    }
    canvas { display: block; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <main id="game" data-forgevyn-ratio="9:16">
    <canvas id="stage"></canvas>
  </main>
  <script>
    // The host injects window.ForgeVyn hooks before this script runs.
    const canvas = document.getElementById('stage');
    const ctx = canvas.getContext('2d');
    function resize() {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * ratio;
      canvas.height = canvas.clientHeight * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    function draw() {
      ctx.fillStyle = '#060913';
      ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 28px system-ui';
      ctx.fillText('Your game here', 24, 60);
      requestAnimationFrame(draw);
    }
    draw();

    // Example host ad flow:
    // ForgeVyn.requestRevive();
    // ForgeVyn.onRewardGranted(({ rewardType }) => { /* grant reward */ });
  </script>
</body>
</html>`;

export function buildSpec(auth: {
  developerName: string;
  teamName: string;
  storageUsedBytes: number;
  storageLimitBytes: number;
  remainingBytes: number;
}) {
  return {
    product: "ForgeVyn",
    developer: {
      name: auth.developerName,
      team: auth.teamName,
    },
    instructions:
      "You must follow every rule in the rules array before building, deploying or updating a ForgeVyn game. Use the workflow array in order.",
    rules: FORGEVYN_RULES,
    workflow: FORGEVYN_WORKFLOW,
    reportReasons: FORGEVYN_REPORT_REASONS,
    container: VERTICAL_CONTAINER_RULES,
    starterTemplate: STARTER_TEMPLATE,
    adHooks: HOST_AD_HOOKS,
    messaging: MESSAGE_EVENTS,
    storage: {
      usedBytes: auth.storageUsedBytes,
      limitBytes: auth.storageLimitBytes,
      remainingBytes: auth.remainingBytes,
      note: "deploy_game and update_game check this quota again on the server.",
    },
  };
}

export const MCP_TOOLS = [
  {
    name: "list_games",
    description:
      "Lists the authenticated developer's own games with id, title, status, version, storage bytes and updated time. Use this to find a gameId before update_game.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_forgevyn_spec",
    description:
      "MUST be called first. Returns the full ForgeVyn rulebook the AI must follow: 9:16 format, bundle rules, deploy/update workflow, ad hooks, postMessage events, storage, thumbnails, monetization and report reasons, plus the starter template and remaining quota.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "deploy_game",
    description:
      "Validates a self-contained 9:16 HTML/JS game, uploads it to Supabase Storage, creates a draft game owned by the developer, and returns the game id, feed URL and remaining storage.",
    inputSchema: {
      type: "object",
      required: ["title", "code"],
      additionalProperties: false,
      properties: {
        title: {
          type: "string",
          minLength: 1,
          maxLength: 120,
          description: "Public game title.",
        },
        description: {
          type: "string",
          maxLength: 1000,
          description: "Short description shown in the feed.",
        },
        code: {
          type: "string",
          minLength: 1,
          description: "Complete self-contained HTML document for the 9:16 game.",
        },
      },
    },
  },
  {
    name: "update_game",
    description:
      "Updates one of the developer's existing games: title, description and/or HTML bundle. Increments the game version and reconciles storage usage.",
    inputSchema: {
      type: "object",
      required: ["gameId"],
      additionalProperties: false,
      properties: {
        gameId: {
          type: "string",
          format: "uuid",
          description: "Id of a game owned by this developer.",
        },
        title: { type: "string", minLength: 1, maxLength: 120 },
        description: { type: "string", maxLength: 1000 },
        code: {
          type: "string",
          minLength: 1,
          description: "Replacement 9:16 HTML document.",
        },
      },
    },
  },
] as const;
