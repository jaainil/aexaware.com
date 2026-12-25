import type { MarkdownHeading } from "astro";

export interface WordPressPost {
  id: string;
  wpId: number;
  title: string;
  description: string;
  author: string;
  authorName: string;
  date: Date;
  modifiedDate: Date;
  contentHtml: string;
  headings: MarkdownHeading[];
  wordCount: number;
  minutesRead: number;
  hasMermaid: boolean;
  link: string;
}

interface RawWpPost {
  id: number;
  date: string;
  date_gmt?: string;
  modified: string;
  modified_gmt?: string;
  slug: string;
  status: string;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
  excerpt: { rendered: string };
  _embedded?: {
    author?: Array<{
      id: number;
      name: string;
      slug: string;
    }>;
  };
}

const DEFAULT_WP_URL = "https://wandering-lightgray-oryx-48.hostingersite.com";
const WP_BASE_URL = (
  import.meta.env.WORDPRESS_URL ||
  process.env.WORDPRESS_URL ||
  DEFAULT_WP_URL
).replace(/\/+$/, "");

const USER_AGENT = "aexaware-astro-sync/1.0";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  middot: "·",
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name] ?? full);
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function processWordPressContent(rawHtml: string): {
  contentHtml: string;
  headings: MarkdownHeading[];
  wordCount: number;
  minutesRead: number;
  hasMermaid: boolean;
} {
  let hasMermaid = false;

  // Convert Gutenberg Mermaid code blocks into <pre class="mermaid"> blocks
  let html = rawHtml.replace(
    /<pre\b[^>]*class="[^"]*\blanguage-mermaid\b[^"]*"[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_, codeBody: string) => {
      hasMermaid = true;
      return `<pre class="mermaid">${codeBody.trim()}</pre>`;
    },
  );

  // Extract headings (h1-h6) and ensure deterministic id attributes for TOC links
  const headings: MarkdownHeading[] = [];
  const usedSlugs = new Map<string, number>();

  html = html.replace(
    /<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (fullMatch: string, depthStr: string, attrs: string, inner: string) => {
      const depth = Number(depthStr);
      const text = stripTags(inner);
      if (!text) return fullMatch;

      const existingIdMatch = attrs.match(/\bid="([^"]+)"/i);
      let slug = existingIdMatch?.[1] ?? slugifyHeading(text);
      if (!slug) slug = `section-${headings.length + 1}`;

      const seen = usedSlugs.get(slug) ?? 0;
      usedSlugs.set(slug, seen + 1);
      if (seen > 0 && !existingIdMatch) {
        slug = `${slug}-${seen + 1}`;
      }

      headings.push({ depth, slug, text });

      if (existingIdMatch) return fullMatch;
      return `<h${depth} id="${slug}"${attrs}>${inner}</h${depth}>`;
    },
  );

  const plainText = stripTags(html);
  const wordCount = plainText ? plainText.split(/\s+/).length : 0;
  const minutesRead = Math.max(1, Math.ceil(wordCount / 250));

  return {
    contentHtml: html,
    headings,
    wordCount,
    minutesRead,
    hasMermaid,
  };
}

function resolveAuthor(raw: RawWpPost): { author: string; authorName: string } {
  const embedded = raw._embedded?.author?.[0];
  if (!embedded || embedded.slug === "admin") {
    return { author: "jainil-prajapati", authorName: "Jainil Prajapati" };
  }
  return {
    author: embedded.slug || "jainil-prajapati",
    authorName: embedded.name || "Jainil Prajapati",
  };
}

function normalizePost(raw: RawWpPost): WordPressPost {
  const title = stripTags(raw.title.rendered);
  const description = stripTags(raw.excerpt.rendered).replace(/\s*\[…\]\s*$/, "…");
  const { author, authorName } = resolveAuthor(raw);
  const date = new Date(raw.date_gmt ? `${raw.date_gmt}Z` : raw.date);
  const modifiedDate = new Date(raw.modified_gmt ? `${raw.modified_gmt}Z` : raw.modified);
  const processed = processWordPressContent(raw.content.rendered);

  return {
    id: raw.slug,
    wpId: raw.id,
    title,
    description,
    author,
    authorName,
    date,
    modifiedDate,
    contentHtml: processed.contentHtml,
    headings: processed.headings,
    wordCount: processed.wordCount,
    minutesRead: processed.minutesRead,
    hasMermaid: processed.hasMermaid,
    link: raw.link,
  };
}

// Pages are rendered on request, so a warm server must not hold posts forever.
const POSTS_TTL_MS = 60_000;
const FETCH_TIMEOUT_MS = 15_000;

let cachedPostsPromise: Promise<WordPressPost[]> | null = null;
let cachedAt = 0;

async function fetchAllWordPressPosts(): Promise<WordPressPost[]> {
  const allRaw: RawWpPost[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    const endpoint = `${WP_BASE_URL}/wp-json/wp/v2/posts?per_page=100&page=${page}&status=publish&_embed=author`;
    const res = await fetch(endpoint, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch WordPress posts (${res.status} ${res.statusText}) from ${endpoint}`);
    }

    const totalHeader = res.headers.get("X-WP-TotalPages");
    if (totalHeader) {
      totalPages = Math.max(1, Number.parseInt(totalHeader, 10) || 1);
    }

    const batch = (await res.json()) as RawWpPost[];
    allRaw.push(...batch);
    page++;
  }

  return allRaw
    .filter((post) => post.slug !== "hello-world")
    .map(normalizePost)
    .sort((a, b) => b.date.valueOf() - a.date.valueOf());
}

export function getWordPressPosts(): Promise<WordPressPost[]> {
  if (!cachedPostsPromise || Date.now() - cachedAt > POSTS_TTL_MS) {
    cachedAt = Date.now();
    cachedPostsPromise = fetchAllWordPressPosts().catch((err) => {
      cachedPostsPromise = null;
      throw err;
    });
  }
  return cachedPostsPromise;
}

export async function getWordPressPost(slug: string | undefined): Promise<WordPressPost | undefined> {
  return (await getWordPressPosts()).find((post) => post.id === slug);
}
