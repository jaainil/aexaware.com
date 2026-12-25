import { Renderer } from "@takumi-rs/core";
import { prepareImages } from "@takumi-rs/helpers";
import { fromJsx } from "@takumi-rs/helpers/jsx";
import jakartaUri from "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?inline";
import groteskUri from "@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?inline";
import logoSvg from "@/assets/logo 2.svg?raw";
import { cornerDomeSvg } from "./domeSvg";
import { type BlogOgInput, renderBlogPostOg } from "./renderOg";

// Inlined so the serverless function needs no font files on disk
const decode = (dataUri: string) => Buffer.from(dataUri.slice(dataUri.indexOf(",") + 1), "base64");

const fonts = [
  { name: "Space Grotesk", data: decode(groteskUri) },
  { name: "Plus Jakarta Sans", data: decode(jakartaUri) },
];
const sources = [
  { src: "aexaware-logo", data: Buffer.from(logoSvg) },
  { src: "aexaware-dome-corner", data: Buffer.from(cornerDomeSvg) },
];

const renderer = new Renderer();

/** On-demand counterpart of the astro-takumi build step in astro.config.mjs. */
export async function renderBlogPng(post: BlogOgInput): Promise<Uint8Array<ArrayBuffer>> {
  const { node, css } = await fromJsx(renderBlogPostOg(post));
  const images = await prepareImages({ node, sources });
  const png = await renderer.render(node, {
    width: 1200,
    height: 630,
    format: "png",
    images,
    fonts,
    fontFamilies: ["Space Grotesk", "Plus Jakarta Sans"],
    ...(css ? { css } : {}),
  });
  return new Uint8Array(png);
}
