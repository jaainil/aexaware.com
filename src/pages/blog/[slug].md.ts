import type { APIRoute } from "astro";
import { markdownResponse, postToMarkdown } from "@/lib/blogMarkdown";
import { getWordPressPost } from "@/lib/wordpress";

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const post = await getWordPressPost(params.slug);
  if (!post) return new Response("Not found", { status: 404 });
  return markdownResponse({ ...post, path: `/blog/${post.id}` }, postToMarkdown(post));
};
