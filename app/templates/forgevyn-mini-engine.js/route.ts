import { FORGEVYN_MINI_ENGINE } from "@/lib/mcp/mini-engine";

export function GET() {
  return new Response(FORGEVYN_MINI_ENGINE, {
    headers: {
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "Content-Type": "application/javascript; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
