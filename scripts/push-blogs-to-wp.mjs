import * as fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { marked } from "marked";
import sharp from "sharp";

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const WP_URL = (process.env.WORDPRESS_URL ?? "").replace(/\/+$/, "");
const WP_USER = process.env.WP_USER ?? "";
const WP_APP_PASSWORD = process.env.WP_APP_PASSWORD ?? "";

if (!WP_URL || !WP_USER || !WP_APP_PASSWORD) {
  console.error("Missing WORDPRESS_URL, WP_USER, or WP_APP_PASSWORD in environment/.env");
  process.exit(1);
}

const AUTH_HEADER = `Basic ${Buffer.from(`${WP_USER}:${WP_APP_PASSWORD}`).toString("base64")}`;
const USER_AGENT = "aexaware-astro-sync/1.0";

const MIME_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(text) {
  return escapeHtml(text).replace(/'/g, "&#39;");
}

async function wpFetch(endpoint, init = {}, retries = 4) {
  const url = `${WP_URL}/wp-json/wp/v2${endpoint}`;
  const { bodyFactory, ...restInit } = init;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...restInit,
        ...(bodyFactory ? { body: bodyFactory() } : {}),
        signal: AbortSignal.timeout(120000),
        headers: {
          Authorization: AUTH_HEADER,
          "User-Agent": USER_AGENT,
          ...(restInit.headers ?? {}),
        },
      });
      if ((res.status >= 500 || res.status === 429) && attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
        continue;
      }
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`WP API ${res.status} ${res.statusText} for ${endpoint}: ${body.slice(0, 400)}`);
      }
      return res;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

async function fetchAllPaginated(endpoint) {
  const items = [];
  let page = 1;
  let totalPages = 1;
  const sep = endpoint.includes("?") ? "&" : "?";
  while (page <= totalPages) {
    const res = await wpFetch(`${endpoint}${sep}per_page=100&page=${page}`);
    const totalHeader = res.headers.get("X-WP-TotalPages");
    if (totalHeader) {
      totalPages = Math.max(1, Number.parseInt(totalHeader, 10) || 1);
    }
    const batch = await res.json();
    items.push(...batch);
    page++;
  }
  return items;
}

const existingMediaByFilename = new Map();
const existingMediaBySlug = new Map();
const existingPostsBySlug = new Map();
const inflightUploads = new Map();

async function warmWordPressIndex() {
  const [media, posts] = await Promise.all([
    fetchAllPaginated("/media"),
    fetchAllPaginated("/posts?status=any"),
  ]);

  for (const item of media) {
    const info = { id: item.id, url: item.source_url, alt: item.alt_text ?? "" };
    if (item.slug) existingMediaBySlug.set(item.slug, info);
    if (item.source_url) {
      const base = item.source_url.split("/").pop()?.split("?")[0];
      if (base) existingMediaByFilename.set(base, info);
    }
  }

  for (const post of posts) {
    if (post.slug) existingPostsBySlug.set(post.slug, post.id);
  }
}

async function optimizeForUpload(bytes, ext) {
  if (ext === ".svg" || ext === ".gif" || bytes.byteLength <= 400 * 1024) {
    return { bytes, ext, contentType: MIME_TYPES[ext] ?? "application/octet-stream" };
  }
  const webpBytes = await sharp(bytes)
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 86 })
    .toBuffer();
  return { bytes: webpBytes, ext: ".webp", contentType: "image/webp" };
}

async function ensureMediaUploaded(localPath, postSlug) {
  const absPath = path.resolve(localPath);
  if (inflightUploads.has(absPath)) return inflightUploads.get(absPath);

  const task = (async () => {
    const rawExt = path.extname(absPath).toLowerCase();
    const baseName = path.basename(absPath, rawExt).replace(/[^a-zA-Z0-9_-]/g, "-");
    const slugPrefix = postSlug.slice(0, 32).replace(/[^a-zA-Z0-9-]/g, "-");
    const rawFilename = `${slugPrefix}-${baseName}${rawExt}`;
    const webpFilename = `${slugPrefix}-${baseName}.webp`;
    const searchSlug = `${slugPrefix}-${baseName}`.toLowerCase();

    const cached =
      existingMediaByFilename.get(rawFilename) ??
      existingMediaByFilename.get(webpFilename) ??
      existingMediaBySlug.get(searchSlug);
    if (cached) return cached;

    const rawBytes = fs.readFileSync(absPath);
    const { bytes, ext, contentType } = await optimizeForUpload(rawBytes, rawExt);
    const uploadFilename = `${slugPrefix}-${baseName}${ext}`;

    const uploadRes = await wpFetch("/media", {
      method: "POST",
      headers: {
        "Content-Disposition": `attachment; filename="${uploadFilename}"`,
        "Content-Type": contentType,
      },
      bodyFactory: () => Uint8Array.from(bytes),
    });
    const created = await uploadRes.json();
    const info = { id: created.id, url: created.source_url, alt: created.alt_text ?? "" };
    existingMediaByFilename.set(uploadFilename, info);
    existingMediaBySlug.set(searchSlug, info);
    console.log(`  [MEDIA] #${created.id} ${uploadFilename} (${Math.round(bytes.byteLength / 1024)}KB)`);
    return info;
  })();

  inflightUploads.set(absPath, task);
  return task;
}

function renderInlineTokens(tokens) {
  if (!tokens || tokens.length === 0) return "";
  let out = "";
  for (const tok of tokens) {
    switch (tok.type) {
      case "text":
        out += tok.tokens ? renderInlineTokens(tok.tokens) : escapeHtml(tok.text);
        break;
      case "escape":
        out += escapeHtml(tok.text);
        break;
      case "strong":
        out += `<strong>${renderInlineTokens(tok.tokens)}</strong>`;
        break;
      case "em":
        out += `<em>${renderInlineTokens(tok.tokens)}</em>`;
        break;
      case "del":
        out += `<s>${renderInlineTokens(tok.tokens)}</s>`;
        break;
      case "codespan":
        out += `<code>${escapeHtml(tok.text)}</code>`;
        break;
      case "br":
        out += "<br>";
        break;
      case "link": {
        const href = escapeAttr(tok.href ?? "#");
        const titleAttr = tok.title ? ` title="${escapeAttr(tok.title)}"` : "";
        out += `<a href="${href}"${titleAttr}>${renderInlineTokens(tok.tokens)}</a>`;
        break;
      }
      case "html":
        out += tok.raw;
        break;
      default:
        out += escapeHtml(tok.raw ?? "");
        break;
    }
  }
  return out;
}

function buildImageBlock(media, altText) {
  const safeAlt = escapeAttr(altText ?? media.alt ?? "");
  return [
    `<!-- wp:image {"id":${media.id},"sizeSlug":"large","linkDestination":"none"} -->`,
    `<figure class="wp-block-image size-large"><img src="${escapeAttr(media.url)}" alt="${safeAlt}" class="wp-image-${media.id}"/></figure>`,
    `<!-- /wp:image -->`,
  ].join("\n");
}

function collectLocalImagePaths(tokens, postDir) {
  const paths = new Set();
  for (const tok of tokens) {
    if (tok.type === "image" && tok.href && !/^https?:\/\//.test(tok.href)) {
      const absPath = path.resolve(postDir, tok.href);
      if (fs.existsSync(absPath)) paths.add(absPath);
    }
    if (tok.tokens) {
      for (const p of collectLocalImagePaths(tok.tokens, postDir)) paths.add(p);
    }
    if (tok.items) {
      for (const item of tok.items) {
        if (item.tokens) {
          for (const p of collectLocalImagePaths(item.tokens, postDir)) paths.add(p);
        }
      }
    }
  }
  return paths;
}

async function runPool(items, limit, fn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await fn(current);
    }
  });
  await Promise.all(workers);
}

async function resolveImageBlock(href, altText, postDir, postSlug) {
  if (href.startsWith("http://") || href.startsWith("https://")) {
    return [
      `<!-- wp:image {"sizeSlug":"large","linkDestination":"none"} -->`,
      `<figure class="wp-block-image size-large"><img src="${escapeAttr(href)}" alt="${escapeAttr(altText)}"/></figure>`,
      `<!-- /wp:image -->`,
    ].join("\n");
  }
  const absPath = path.resolve(postDir, href);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Missing local image referenced in ${postSlug}: ${href}`);
  }
  const media = await ensureMediaUploaded(absPath, postSlug);
  return buildImageBlock(media, altText);
}

async function renderParagraphOrImages(tokens, postDir, postSlug) {
  if (!tokens || tokens.length === 0) return [];
  const blocks = [];
  let inlineBuffer = [];

  const flushInline = () => {
    const html = renderInlineTokens(inlineBuffer).trim();
    inlineBuffer = [];
    if (html) {
      blocks.push(`<!-- wp:paragraph -->\n<p>${html}</p>\n<!-- /wp:paragraph -->`);
    }
  };

  for (const tok of tokens) {
    if (tok.type === "image") {
      flushInline();
      blocks.push(await resolveImageBlock(tok.href, tok.text ?? "", postDir, postSlug));
    } else {
      inlineBuffer.push(tok);
    }
  }
  flushInline();
  return blocks;
}

async function renderListBlock(token, postDir, postSlug) {
  const ordered = Boolean(token.ordered);
  const tag = ordered ? "ol" : "ul";
  const attrs = ordered
    ? token.start && token.start !== 1
      ? ` {"ordered":true,"start":${token.start}}`
      : ` {"ordered":true}`
    : "";
  const startAttr = ordered && token.start && token.start !== 1 ? ` start="${token.start}"` : "";

  const items = [];
  for (const item of token.items) {
    let itemContent = "";
    const nestedLists = [];
    for (const sub of item.tokens ?? []) {
      if (sub.type === "list") {
        nestedLists.push(await renderListBlock(sub, postDir, postSlug));
      } else if (sub.type === "text" || sub.type === "paragraph") {
        itemContent += renderInlineTokens(sub.tokens ?? [sub]);
      } else {
        itemContent += renderInlineTokens([sub]);
      }
    }
    const nestedHtml = nestedLists.length > 0 ? `\n${nestedLists.join("\n")}` : "";
    items.push(
      `<!-- wp:list-item -->\n<li>${itemContent.trim()}${nestedHtml}</li>\n<!-- /wp:list-item -->`,
    );
  }

  return [
    `<!-- wp:list${attrs} -->`,
    `<${tag}${startAttr} class="wp-block-list">${items.join("\n")}</${tag}>`,
    `<!-- /wp:list -->`,
  ].join("\n");
}

function renderTableBlock(token) {
  const headerCells = token.header
    .map((cell, idx) => {
      const align = token.align?.[idx];
      const alignAttr = align ? ` class="has-text-align-${align}" data-align="${align}"` : "";
      return `<th${alignAttr}>${renderInlineTokens(cell.tokens)}</th>`;
    })
    .join("");

  const bodyRows = token.rows
    .map((row) => {
      const cells = row
        .map((cell, idx) => {
          const align = token.align?.[idx];
          const alignAttr = align ? ` class="has-text-align-${align}" data-align="${align}"` : "";
          return `<td${alignAttr}>${renderInlineTokens(cell.tokens)}</td>`;
        })
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  return [
    `<!-- wp:table -->`,
    `<figure class="wp-block-table"><table class="has-fixed-layout"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></figure>`,
    `<!-- /wp:table -->`,
  ].join("\n");
}

async function markdownToGutenberg(markdownBody, postDir, postSlug) {
  const tokens = marked.lexer(markdownBody, { gfm: true, breaks: false });

  // Pre-upload all local images for this post (2 concurrent)
  const localImages = [...collectLocalImagePaths(tokens, postDir)];
  await runPool(localImages, 2, (imgPath) => ensureMediaUploaded(imgPath, postSlug));

  const blocks = [];

  for (const tok of tokens) {
    switch (tok.type) {
      case "space":
        break;
      case "heading": {
        const level = Math.min(6, Math.max(1, tok.depth));
        const attrs = level === 2 ? "" : ` {"level":${level}}`;
        blocks.push(
          `<!-- wp:heading${attrs} -->\n<h${level} class="wp-block-heading">${renderInlineTokens(tok.tokens)}</h${level}>\n<!-- /wp:heading -->`,
        );
        break;
      }
      case "paragraph": {
        const pBlocks = await renderParagraphOrImages(tok.tokens, postDir, postSlug);
        blocks.push(...pBlocks);
        break;
      }
      case "text": {
        const pBlocks = await renderParagraphOrImages(tok.tokens ?? [tok], postDir, postSlug);
        blocks.push(...pBlocks);
        break;
      }
      case "list": {
        blocks.push(await renderListBlock(tok, postDir, postSlug));
        break;
      }
      case "code": {
        const lang = (tok.lang ?? "").trim().toLowerCase();
        const escaped = escapeHtml(tok.text);
        if (lang === "mermaid") {
          blocks.push(
            `<!-- wp:code {"className":"language-mermaid"} -->\n<pre class="wp-block-code language-mermaid"><code lang="mermaid" class="language-mermaid">${escaped}</code></pre>\n<!-- /wp:code -->`,
          );
        } else if (lang) {
          blocks.push(
            `<!-- wp:code -->\n<pre class="wp-block-code"><code lang="${escapeAttr(lang)}" class="language-${escapeAttr(lang)}">${escaped}</code></pre>\n<!-- /wp:code -->`,
          );
        } else {
          blocks.push(
            `<!-- wp:code -->\n<pre class="wp-block-code"><code>${escaped}</code></pre>\n<!-- /wp:code -->`,
          );
        }
        break;
      }
      case "blockquote": {
        const innerBlocks = await markdownToGutenberg(tok.text, postDir, postSlug);
        blocks.push(
          `<!-- wp:quote -->\n<blockquote class="wp-block-quote">${innerBlocks}</blockquote>\n<!-- /wp:quote -->`,
        );
        break;
      }
      case "hr": {
        blocks.push(
          `<!-- wp:separator -->\n<hr class="wp-block-separator has-alpha-channel-opacity"/>\n<!-- /wp:separator -->`,
        );
        break;
      }
      case "table": {
        blocks.push(renderTableBlock(tok));
        break;
      }
      case "html": {
        const raw = tok.raw.trim();
        if (raw) {
          blocks.push(`<!-- wp:html -->\n${raw}\n<!-- /wp:html -->`);
        }
        break;
      }
      default: {
        const raw = (tok.raw ?? "").trim();
        if (raw) {
          blocks.push(`<!-- wp:paragraph -->\n<p>${escapeHtml(raw)}</p>\n<!-- /wp:paragraph -->`);
        }
        break;
      }
    }
  }

  return blocks.join("\n\n");
}

function toWpIsoDate(rawDate) {
  const d = rawDate instanceof Date ? rawDate : new Date(rawDate);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "");
  }
  return d.toISOString().replace(/\.\d{3}Z$/, "");
}

async function upsertPost({ slug, title, description, date, content }) {
  const existingId = existingPostsBySlug.get(slug);
  const payload = {
    title,
    slug,
    status: "publish",
    date_gmt: toWpIsoDate(date),
    excerpt: description,
    content,
  };

  if (existingId) {
    const res = await wpFetch(`/posts/${existingId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const updated = await res.json();
    return { action: "updated", id: updated.id, link: updated.link };
  }

  const res = await wpFetch("/posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const created = await res.json();
  existingPostsBySlug.set(slug, created.id);
  return { action: "created", id: created.id, link: created.link };
}

async function main() {
  const args = process.argv.slice(2);
  const forceUpdate = args.includes("--force");
  const onlySlug = args.find((a) => !a.startsWith("--")) ?? null;
  const blogRoot = path.resolve(process.cwd(), "src/content/blog");
  const slugs = fs
    .readdirSync(blogRoot)
    .filter((entry) => fs.statSync(path.join(blogRoot, entry)).isDirectory())
    .filter((slug) => !onlySlug || slug === onlySlug)
    .sort();

  await warmWordPressIndex();
  console.log(
    `Indexed ${existingPostsBySlug.size} existing WP posts and ${existingMediaByFilename.size} media items.`,
  );
  console.log(`Syncing ${slugs.length} blog post(s) to ${WP_URL} as native Gutenberg blocks...`);

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  await runPool(slugs, 2, async (slug) => {
    if (!forceUpdate && !onlySlug && existingPostsBySlug.has(slug)) {
      skippedCount++;
      return;
    }
    const postDir = path.join(blogRoot, slug);
    const mdPath = ["index.mdx", "index.md"]
      .map((f) => path.join(postDir, f))
      .find((f) => fs.existsSync(f));
    if (!mdPath) return;

    const raw = fs.readFileSync(mdPath, "utf8");
    const parsed = matter(raw);
    const gutenbergContent = await markdownToGutenberg(parsed.content, postDir, slug);

    const result = await upsertPost({
      slug,
      title: String(parsed.data.title ?? slug),
      description: String(parsed.data.description ?? ""),
      date: parsed.data.date,
      content: gutenbergContent,
    });

    if (result.action === "created") createdCount++;
    else updatedCount++;
    console.log(`[${result.action.toUpperCase()}] #${result.id} ${slug}`);
  });

  console.log(
    `Done. Created: ${createdCount}, Updated: ${updatedCount}, Skipped: ${skippedCount}, Total media indexed: ${existingMediaByFilename.size}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
