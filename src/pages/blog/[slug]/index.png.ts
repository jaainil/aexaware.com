import type { APIRoute } from "astro";
import { getEntry } from "astro:content";
import { renderBlogPng } from "@/lib/og/renderBlogPng";
import { getWordPressPost } from "@/lib/wordpress";

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const post = await getWordPressPost(params.slug);
  if (!post) return new Response("Not found", { status: 404 });

  const author = await getEntry("authors", post.author);
  const png = await renderBlogPng({
    title: post.title,
    description: post.description,
    author: author?.data.name ?? post.authorName,
    publishedDate: post.date.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
    readingTime: `${post.minutesRead} min read`,
  });
  return new Response(png, { headers: { "Content-Type": "image/png" } });
};
