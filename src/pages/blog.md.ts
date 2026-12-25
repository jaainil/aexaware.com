import type { APIRoute } from "astro";
import { markdownResponse } from "@/lib/blogMarkdown";
import { getWordPressPosts } from "@/lib/wordpress";

export const prerender = false;

export const GET: APIRoute = async () => {
  const posts = await getWordPressPosts();
  return markdownResponse(
    {
      title: "Aexaware Tech Blog",
      description: "Insights on web development, AI, DevOps and digital innovation from Aexaware Infotech.",
      path: "/blog",
    },
    posts
      .map((post) => `- [${post.title}](https://aexaware.com/blog/${post.id}.md): ${post.description}`)
      .join("\n"),
  );
};
