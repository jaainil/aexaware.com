/**
 * Absolute URL of a page's generated OG image.
 * Same rules as astro-takumi's getImagePath, which can't be imported by on-demand
 * pages: that package loads jsdom, which crashes in Vercel functions (ERR_REQUIRE_ESM).
 */
export function getImagePath({ url, site }: { url: URL; site: URL }): string {
  const path = url.pathname.replace(/^\/(404|500)\/$/, "/$1");
  return new URL(path.endsWith("/") ? `${path}index.png` : `${path}.png`, site).href;
}
