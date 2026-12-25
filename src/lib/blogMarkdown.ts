import { convertHtmlToMarkdown } from "@/lib/html-to-markdown";
import type { WordPressPost } from "@/lib/wordpress";

const SITE = "https://aexaware.com";

export function markdownResponse(
  page: { title: string; description: string; path: string },
  body: string,
): Response {
  const frontmatter = [
    "---",
    `title: ${JSON.stringify(page.title)}`,
    `description: ${JSON.stringify(page.description)}`,
    `url: ${JSON.stringify(SITE + page.path)}`,
    "---",
  ].join("\n");
  return new Response(`${frontmatter}\n\n# ${page.title}\n\n${page.description}\n\n${body}\n`, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}

export function postToMarkdown(post: WordPressPost): string {
  const byline = `${post.authorName} · ${post.date.toISOString().slice(0, 10)} · ${post.minutesRead} min read`;
  return `${byline}\n\n${convertHtmlToMarkdown(post.contentHtml)}`;
}
