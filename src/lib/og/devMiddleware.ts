import * as fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Renderer } from "@takumi-rs/core";
import { prepareImages } from "@takumi-rs/helpers";
import { fromJsx } from "@takumi-rs/helpers/jsx";
import type { AstroIntegration } from "astro";
import type { IntegrationInput, PageDetails } from "astro-takumi";
import { JSDOM } from "jsdom";

function sanitizeHtml(html: string): string {
  return html
    .replace(/<style([\S\s]*?)>([\S\s]*?)<\/style>/gim, "")
    .replace(/<script([\S\s]*?)>([\S\s]*?)<\/script>/gim, "");
}

function extractPageDetails(document: Document): PageDetails | null {
  const title = document.querySelector("meta[property='og:title']")?.getAttribute("content");
  const description = document
    .querySelector("meta[property='og:description']")
    ?.getAttribute("content");
  const url = document.querySelector("meta[property='og:url']")?.getAttribute("content");
  const type = document.querySelector("meta[property='og:type']")?.getAttribute("content");
  const image = document.querySelector("meta[property='og:image']")?.getAttribute("content");

  if (!title || !url || !type || !image) {
    return null;
  }

  return {
    title,
    url,
    type,
    image,
    ...(description && description !== title ? { description } : {}),
  };
}

function pngPathToRoute(pathname: string): string {
  if (pathname === "/index.png") return "/";
  if (pathname === "/404.png") return "/404";
  if (pathname === "/500.png") return "/500";
  if (pathname.endsWith("/index.png")) {
    return `${pathname.slice(0, -"index.png".length)}`;
  }
  return `${pathname.slice(0, -".png".length)}/`;
}

/**
 * Serves Takumi-generated OG PNGs on the fly during `astro dev`
 * so generated blog/page OG covers render without running a full static build.
 */
export function takumiDevOg({ options, render }: IntegrationInput): AstroIntegration {
  const publicDir = fileURLToPath(new URL("../../../public", import.meta.url));
  const rootDirUrl = pathToFileURL(fileURLToPath(new URL("../../../", import.meta.url)));

  return {
    name: "takumi-dev-og",
    hooks: {
      "astro:server:setup": ({ server, logger }) => {
        const renderer = new Renderer();
        const fetchCache = new Map<string, Promise<ArrayBuffer>>();
        const pngCache = new Map<string, Buffer>();

        server.middlewares.use(async (req, res, next) => {
          if (req.method !== "GET" && req.method !== "HEAD") {
            return next();
          }

          const rawUrl = req.url ?? "";
          const pathname = rawUrl.split("?")[0] ?? "";
          if (
            !pathname.endsWith(".png") ||
            pathname.startsWith("/_astro/") ||
            pathname.startsWith("/@") ||
            pathname.startsWith("/node_modules/")
          ) {
            return next();
          }

          const staticPublicFile = path.join(publicDir, pathname.replace(/^\/+/, ""));
          if (fs.existsSync(staticPublicFile)) {
            return next();
          }

          const cached = pngCache.get(pathname);
          if (cached) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "image/png");
            res.setHeader("Cache-Control", "no-cache");
            res.end(req.method === "HEAD" ? undefined : cached);
            return;
          }

          const htmlRoute = pngPathToRoute(pathname);
          const address = server.httpServer?.address();
          const port = typeof address === "object" && address ? address.port : 4321;

          try {
            const pageRes = await fetch(`http://127.0.0.1:${port}${htmlRoute}`, {
              headers: {
                Accept: "text/html",
                ...(req.headers.host ? { Host: req.headers.host } : {}),
              },
            });

            if (!pageRes.ok) {
              return next();
            }

            const contentType = pageRes.headers.get("content-type") ?? "";
            if (!contentType.includes("text/html")) {
              return next();
            }

            const html = await pageRes.text();
            const document = new JSDOM(sanitizeHtml(html)).window.document;
            const pageDetails = extractPageDetails(document);
            if (!pageDetails) {
              return next();
            }

            const reactNode = await render({
              pathname: htmlRoute,
              ...pageDetails,
              dir: rootDirUrl,
              document,
            });
            const { node, css } = await fromJsx(reactNode);
            const images = await prepareImages({
              node,
              fetchCache,
              ...(options.images ? { sources: options.images } : {}),
            });

            const imageBuffer = Buffer.from(
              await renderer.render(node, {
                width: options.width ?? 1200,
                height: options.height ?? 630,
                format: "png",
                drawDebugBorder: options.drawDebugBorder ?? false,
                ...(css ? { css } : {}),
                images,
                ...(options.fonts ? { fonts: options.fonts } : {}),
                ...(options.fontFamilies ? { fontFamilies: options.fontFamilies } : {}),
              }),
            );

            if (pngCache.size > 100) {
              const firstKey = pngCache.keys().next().value;
              if (firstKey) pngCache.delete(firstKey);
            }
            pngCache.set(pathname, imageBuffer);

            res.statusCode = 200;
            res.setHeader("Content-Type", "image/png");
            res.setHeader("Cache-Control", "no-cache");
            res.end(req.method === "HEAD" ? undefined : imageBuffer);
          } catch (error) {
            logger.warn(
              `Failed to render dev OG image for ${pathname}: ${error instanceof Error ? error.message : String(error)}`,
            );
            return next();
          }
        });
      },
    },
  };
}
