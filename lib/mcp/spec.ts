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
      "Returns the strict 9:16 game container rules, starter HTML template, premade host ad hooks, and the developer's remaining 5 GB storage quota.",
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
