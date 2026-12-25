import type { APIRoute } from "astro";
import cover from "@/assets/blog-og.png?inline";

// Must not be a static file: Vercel would serve blog/index.png as the index of /blog
export const prerender = false;

const png = Buffer.from(cover.slice(cover.indexOf(",") + 1), "base64");

export const GET: APIRoute = () =>
  new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
