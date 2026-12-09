/**
 * Server-only MCP spec builder.
 *
 * Kept separate from spec.ts so client components can import the rulebook and
 * template metadata without bundling the full engine and starter HTML.
 */

import {
  FORGEVYN_MINI_ENGINE,
  FORGEVYN_MINI_ENGINE_VERSION,
  MINI_ENGINE_API,
} from "./mini-engine";
import { STARTER_TEMPLATE_METADATA } from "./starter-template-meta";
import {
  FORGEVYN_RATIO,
  FORGEVYN_REPORT_REASONS,
  FORGEVYN_RULES,
  FORGEVYN_WORKFLOW,
  HOST_AD_HOOKS,
  MESSAGE_EVENTS,
  STARTER_TEMPLATE,
  VERTICAL_CONTAINER_RULES,
} from "./spec";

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
    starterTemplates: STARTER_TEMPLATE_METADATA.map((template) => ({
      id: template.id,
      name: template.name,
      description: template.description,
      genre: template.genre,
      controls: template.controls,
      tags: template.tags,
      route: template.route,
      fetchWith: {
        tool: "get_template",
        arguments: { slug: template.id },
      },
    })),
    templateAccess: {
      tool: "get_template",
      note: "Call get_template with a slug to receive the complete self-contained HTML, including the inlined ForgeVynMini engine.",
      rawRoute: "/templates/{slug}",
      engineRoute: "/templates/forgevyn-mini-engine.js",
    },
    miniEngine: {
      name: "ForgeVynMini",
      version: FORGEVYN_MINI_ENGINE_VERSION,
      designSize: { width: 540, height: 960 },
      ratio: FORGEVYN_RATIO,
      inlinedInTemplates: true,
      code: FORGEVYN_MINI_ENGINE,
      api: MINI_ENGINE_API,
      hostHooks: HOST_AD_HOOKS,
    },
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
