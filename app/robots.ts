import type { MetadataRoute } from "next";

const BASE_URL = "https://forgevyn.com";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/.well-known/",
        "/moderation/",
        "/oauth/",
        "/studio/",
        "/developer/settings",
        "/login",
      ],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
    host: BASE_URL,
  };
}
