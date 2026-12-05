const ORIGIN = "https://forgevyn.com";
const MCP_URL = `${ORIGIN}/api/mcp`;

const HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "public, max-age=3600",
};

export async function GET() {
  return new Response(
    JSON.stringify({
      resource: MCP_URL,
      authorization_servers: [ORIGIN],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp.read", "mcp.deploy"],
      resource_documentation: `${ORIGIN}/README.md`,
    }),
    { headers: HEADERS },
  );
}
