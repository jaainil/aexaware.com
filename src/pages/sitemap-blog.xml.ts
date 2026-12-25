import type { APIRoute } from "astro";
import { getWordPressPosts } from "@/lib/wordpress";

export const prerender = false;

export const GET: APIRoute = async () => {
  const urls = (await getWordPressPosts()).map(
    (post) =>
      `<url><loc>https://aexaware.com/blog/${encodeURI(post.id)}/</loc><lastmod>${post.modifiedDate.toISOString()}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>`,
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
};
