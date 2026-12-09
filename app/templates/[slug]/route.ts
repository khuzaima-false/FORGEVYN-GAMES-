import { getStarterTemplate } from "@/lib/mcp/starter-templates";
import { STARTER_TEMPLATE_IDS } from "@/lib/mcp/starter-template-meta";

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
  "Content-Type": "text/html; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
};

export function generateStaticParams() {
  return STARTER_TEMPLATE_IDS.map((slug) => ({ slug }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const template = getStarterTemplate(slug);

  if (!template) {
    return new Response("Starter template not found.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  return new Response(template.html, { headers: CACHE_HEADERS });
}
