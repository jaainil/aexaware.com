import type { ReactNode } from "react";
import type { RenderFunctionInput } from "astro-takumi";

const COLORS = {
  frostPaper: "#F6F9FC",
  navyInk: "#0B1021",
  smoke: "#4E586B",
  cobalt: "#3347F3",
  cobaltTintBg: "#EEF2FF",
  cobaltTintBorder: "rgba(51, 71, 243, 0.22)",
  hairline: "rgba(15, 23, 42, 0.09)",
  hairlineStrong: "rgba(15, 23, 42, 0.14)",
  gridLine: "rgba(51, 71, 243, 0.045)",
} as const;

type PageKind = "home" | "blog-post" | "portfolio-item" | "service" | "docs" | "page";

interface ExtractedPageMeta {
  kind: PageKind;
  badge: string;
  title: string;
  accentPhrase: string | null;
  description: string;
  author: string | null;
  publishedDate: string | null;
  readingTime: string | null;
  tags: string[];
  routeLabel: string;
}

function normalizeText(value?: string | null): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Extracts text from a DOM node while preserving word boundaries across `<br>`
 * and adjacent child elements (avoiding `AI That<br>Ships.` -> `AI ThatShips.`).
 */
function extractDomText(node: Node | null | undefined): string {
  if (!node) return "";
  if (node.nodeType === 3) {
    return node.textContent ?? "";
  }
  if (node.nodeName === "BR") {
    return " ";
  }
  const parts: string[] = [];
  for (const child of Array.from(node.childNodes)) {
    const chunk = extractDomText(child);
    if (!chunk) continue;
    const prev = parts[parts.length - 1] ?? "";
    if (prev && !/\s$/.test(prev) && !/^\s/.test(chunk)) {
      parts.push(" ");
    }
    parts.push(chunk);
  }
  return normalizeText(parts.join(""));
}

function cleanPageTitle(rawTitle: string): string {
  return normalizeText(rawTitle)
    .replace(/\s*\|\s*Aexaware(\s+Infotech)?$/i, "")
    .replace(/\s*[–-]\s*Case Study\s*\|\s*Aexaware(\s+Infotech)?$/i, "")
    .replace(/\s*[–-]\s*Aexaware(\s+Infotech)?$/i, "")
    .trim();
}

function truncateText(text: string, maxChars: number): string {
  const clean = normalizeText(text);
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = (lastSpace > maxChars * 0.6 ? sliced.slice(0, lastSpace) : sliced)
    .replace(/[.,;:!?-]+$/g, "")
    .trimEnd();
  return `${cut}…`;
}

function getTitleFontSize(text: string): { fontSize: number; lineHeight: number; tracking: string } {
  const len = text.length;
  if (len <= 28) return { fontSize: 64, lineHeight: 1.04, tracking: "-0.045em" };
  if (len <= 52) return { fontSize: 54, lineHeight: 1.08, tracking: "-0.04em" };
  if (len <= 78) return { fontSize: 45, lineHeight: 1.12, tracking: "-0.035em" };
  return { fontSize: 38, lineHeight: 1.16, tracking: "-0.03em" };
}

function splitKeywords(document: Document): string[] {
  const content = document.querySelector("meta[name='keywords']")?.getAttribute("content");
  if (!content) return [];
  return content
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 4);
}

function extractBlogMetadata(document: Document): {
  publishedDate: string | null;
  readingTime: string | null;
} {
  const dateAttr = document.querySelector("[data-published-date]")?.getAttribute("data-published-date");
  const readAttr = document.querySelector("[data-reading-time]")?.getAttribute("data-reading-time");
  if (dateAttr || readAttr) {
    return {
      publishedDate: dateAttr ? normalizeText(dateAttr) : null,
      readingTime: readAttr ? normalizeText(readAttr) : null,
    };
  }
  const articleText = extractDomText(document.querySelector("article section"));
  const dateMatch = articleText.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}/,
  );
  const readMatch = articleText.match(/\b\d{1,3}\s+min\s+read\b/i);
  return {
    publishedDate: dateMatch?.[0] ?? null,
    readingTime: readMatch?.[0] ?? null,
  };
}

function getSectionBadge(pathname: string): string {
  const clean = pathname.replace(/^\/+|\/+$/g, "");
  if (!clean) return "AEXAWARE INFOTECH";
  if (clean === "blog") return "ENGINEERING BLOG";
  if (clean === "portfolio") return "PORTFOLIO & CASE STUDIES";
  if (clean === "services") return "SERVICES & CAPABILITIES";
  if (clean === "about") return "ABOUT AEXAWARE";
  if (clean === "contact") return "START A CONVERSATION";
  if (clean === "start-project") return "PROJECT SCOPING";
  if (clean === "competitive") return "AGENCY COMPARISON";
  if (clean === "privacy-policy") return "PRIVACY POLICY";
  if (clean === "terms") return "TERMS & CONDITIONS";
  if (clean === "404") return "404 · NOT FOUND";
  return clean.split("/")[0]?.toUpperCase() ?? "AEXAWARE";
}

function resolveAccent(title: string, h1Accent: string): string | null {
  if (!h1Accent || h1Accent === title) return null;
  return title.includes(h1Accent) ? h1Accent : null;
}

function extractPageMeta(input: RenderFunctionInput): ExtractedPageMeta {
  const { pathname, title, description, document } = input;
  const cleanPath = `/${pathname.replace(/^\/+|\/+$/g, "")}`.replace(/^\/$/, "");
  const h1El = document.querySelector("h1");
  const h1Text = extractDomText(h1El);
  const h1Accent = extractDomText(h1El?.querySelector("span.text-primary"));
  const author = normalizeText(document.querySelector("meta[name='author']")?.getAttribute("content"));
  const keywords = splitKeywords(document);
  const cleanedTitle = cleanPageTitle(title);

  if (cleanPath === "") {
    return {
      kind: "home",
      badge: "INFOTECH PRIVATE LIMITED",
      title: "Custom Web, Mobile & AI Engineering.",
      accentPhrase: "AI Engineering.",
      description:
        description ??
        "Full-service software development studio building scalable web platforms, AI agents, and cloud infrastructure.",
      author: null,
      publishedDate: null,
      readingTime: null,
      tags: ["Web & SaaS", "AI Agents & RAG", "Cloud & DevOps", "Mobile Apps"],
      routeLabel: "aexaware.com",
    };
  }

  if (cleanPath.startsWith("/blog/") && cleanPath !== "/blog") {
    const blogMeta = extractBlogMetadata(document);
    return {
      kind: "blog-post",
      badge: "ENGINEERING LOG",
      title: h1Text || cleanedTitle,
      accentPhrase: null,
      description: truncateText(description ?? "", 140),
      author: author || "Aexaware Engineering",
      publishedDate: blogMeta.publishedDate,
      readingTime: blogMeta.readingTime,
      tags: [],
      routeLabel: "aexaware.com/blog",
    };
  }

  if (cleanPath.startsWith("/portfolio/") && cleanPath !== "/portfolio") {
    const clientBadge = extractDomText(
      document.querySelector("section span.text-primary"),
    ).replace(/^Client:\s*/i, "");
    const displayTitle = h1Text || cleanedTitle;
    return {
      kind: "portfolio-item",
      badge: clientBadge ? `CASE STUDY · ${clientBadge.toUpperCase()}` : "CASE STUDY",
      title: displayTitle,
      accentPhrase: null,
      description: truncateText(description ?? "", 130),
      author: null,
      publishedDate: null,
      readingTime: null,
      tags: keywords,
      routeLabel: "aexaware.com/portfolio",
    };
  }

  if (cleanPath.startsWith("/services/") && cleanPath !== "/services") {
    const heroBadge = extractDomText(document.querySelector("section span.text-primary"));
    const serviceTitle = h1Text || cleanedTitle;
    return {
      kind: "service",
      badge: heroBadge ? heroBadge.toUpperCase() : "SERVICE PILLAR",
      title: serviceTitle,
      accentPhrase: resolveAccent(serviceTitle, h1Accent),
      description: truncateText(description ?? "", 132),
      author: null,
      publishedDate: null,
      readingTime: null,
      tags: keywords,
      routeLabel: `aexaware.com${cleanPath}`,
    };
  }

  if (cleanPath === "/developers" || cleanPath === "/api" || cleanPath.startsWith("/docs")) {
    const rawHeading = (h1Text || cleanedTitle).replace(/^Aexaware\s+Infotech\s+/i, "").trim();
    return {
      kind: "docs",
      badge: "DEVELOPER PLATFORM",
      title: rawHeading,
      accentPhrase: resolveAccent(rawHeading, h1Accent),
      description: truncateText(description ?? "", 138),
      author: null,
      publishedDate: null,
      readingTime: null,
      tags: ["OpenAPI 3.1", "MCP Server", "llms.txt"],
      routeLabel: `aexaware.com${cleanPath}`,
    };
  }

  const displayTitle =
    cleanPath === "/404" ? "Page Not Found" : h1Text || cleanedTitle || "Aexaware Infotech";

  return {
    kind: "page",
    badge: getSectionBadge(cleanPath),
    title: displayTitle,
    accentPhrase: resolveAccent(displayTitle, h1Accent),
    description: truncateText(description ?? "", 138),
    author: null,
    publishedDate: null,
    readingTime: null,
    tags: keywords,
    routeLabel: `aexaware.com${cleanPath}`,
  };
}

function renderAccentTitle(title: string, accentPhrase: string | null): ReactNode {
  if (!accentPhrase) return title;
  const idx = title.indexOf(accentPhrase);
  if (idx === -1) return title;
  const before = title.slice(0, idx);
  const after = title.slice(idx + accentPhrase.length);
  return (
    <>
      {before}
      <span style={{ color: COLORS.cobalt }}>{accentPhrase}</span>
      {after}
    </>
  );
}

function BlueprintGridOverlay(): ReactNode {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundImage: `linear-gradient(to right, ${COLORS.gridLine} 1px, transparent 1px), linear-gradient(to bottom, ${COLORS.gridLine} 1px, transparent 1px)`,
        backgroundSize: "48px 48px",
      }}
    />
  );
}

function DraftingTicks(): ReactNode {
  const tickStyle = {
    position: "absolute" as const,
    width: 14,
    height: 14,
  };
  return (
    <>
      <div
        style={{
          ...tickStyle,
          top: 24,
          left: 24,
          borderTop: `1.5px solid ${COLORS.hairlineStrong}`,
          borderLeft: `1.5px solid ${COLORS.hairlineStrong}`,
        }}
      />
      <div
        style={{
          ...tickStyle,
          top: 24,
          right: 24,
          borderTop: `1.5px solid ${COLORS.hairlineStrong}`,
          borderRight: `1.5px solid ${COLORS.hairlineStrong}`,
        }}
      />
      <div
        style={{
          ...tickStyle,
          bottom: 24,
          left: 24,
          borderBottom: `1.5px solid ${COLORS.hairlineStrong}`,
          borderLeft: `1.5px solid ${COLORS.hairlineStrong}`,
        }}
      />
      <div
        style={{
          ...tickStyle,
          bottom: 24,
          right: 24,
          borderBottom: `1.5px solid ${COLORS.hairlineStrong}`,
          borderRight: `1.5px solid ${COLORS.hairlineStrong}`,
        }}
      />
    </>
  );
}

function PillBadge({ label }: { label: string }): ReactNode {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        padding: "8px 18px",
        borderRadius: 9999,
        backgroundColor: COLORS.cobaltTintBg,
        border: `1px solid ${COLORS.cobaltTintBorder}`,
        color: COLORS.cobalt,
        fontFamily: "Plus Jakarta Sans",
        fontSize: 13,
        fontWeight: 700,
        letterSpacing: "0.09em",
      }}
    >
      {label}
    </div>
  );
}

function HomeOgCard(meta: ExtractedPageMeta): ReactNode {
  return (
    <div
      style={{
        width: 1200,
        height: 630,
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-start",
        backgroundColor: COLORS.frostPaper,
        fontFamily: "Plus Jakarta Sans",
        overflow: "hidden",
        paddingTop: 58,
        paddingLeft: 72,
        paddingRight: 72,
      }}
    >
      <BlueprintGridOverlay />
      <DraftingTicks />

      {/* Full-width signature wireframe dome at bottom horizon */}
      <img
        src="aexaware-dome-full"
        alt=""
        width={1200}
        height={300}
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
        }}
      />

      {/* Top Brand Lockup — direct homage to universal OG */}
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 12,
        }}
      >
        <img src="aexaware-logo" alt="Aexaware" width={316} height={49} />
        <div
          style={{
            fontFamily: "Plus Jakarta Sans",
            fontSize: 13,
            fontWeight: 600,
            letterSpacing: "0.42em",
            color: COLORS.navyInk,
          }}
        >
          {meta.badge}
        </div>
      </div>

      {/* Headline */}
      <div
        style={{
          position: "relative",
          marginTop: 42,
          fontFamily: "Space Grotesk",
          fontSize: 54,
          fontWeight: 700,
          letterSpacing: "-0.045em",
          lineHeight: 1.06,
          color: COLORS.navyInk,
          textAlign: "center",
          maxWidth: 940,
        }}
      >
        {renderAccentTitle(meta.title, meta.accentPhrase)}
      </div>

      {/* Capability Pill Strip */}
      <div
        style={{
          position: "relative",
          marginTop: 28,
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      >
        {meta.tags.map((tag) => (
          <div
            key={tag}
            style={{
              padding: "8px 18px",
              borderRadius: 9999,
              backgroundColor: "rgba(255, 255, 255, 0.9)",
              border: `1px solid ${COLORS.hairlineStrong}`,
              color: COLORS.smoke,
              fontSize: 15,
              fontWeight: 600,
            }}
          >
            {tag}
          </div>
        ))}
      </div>
    </div>
  );
}

function EditorialOgCard(meta: ExtractedPageMeta): ReactNode {
  const titleMetrics = getTitleFontSize(meta.title);
  const showDescription = Boolean(meta.description) && meta.title.length < 105;

  return (
    <div
      style={{
        width: 1200,
        height: 630,
        position: "relative",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: COLORS.frostPaper,
        fontFamily: "Plus Jakarta Sans",
        overflow: "hidden",
        paddingTop: 52,
        paddingBottom: 46,
        paddingLeft: 68,
        paddingRight: 68,
      }}
    >
      <BlueprintGridOverlay />
      <DraftingTicks />

      {/* Subtle corner perspective dome anchored cleanly in bottom-right */}
      <img
        src="aexaware-dome-corner"
        alt=""
        width={680}
        height={290}
        style={{
          position: "absolute",
          bottom: 0,
          right: 0,
        }}
      />

      {/* Top Bar: Brand Logo + Section Pill */}
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
        }}
      >
        <img src="aexaware-logo" alt="Aexaware" width={206} height={32} />
        <PillBadge label={meta.badge} />
      </div>

      {/* Main Content Block */}
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 20,
          maxWidth: 1020,
          marginTop: 8,
          marginBottom: 8,
        }}
      >
        <div
          style={{
            fontFamily: "Space Grotesk",
            fontSize: titleMetrics.fontSize,
            fontWeight: 700,
            letterSpacing: titleMetrics.tracking,
            lineHeight: titleMetrics.lineHeight,
            color: COLORS.navyInk,
          }}
        >
          {renderAccentTitle(meta.title, meta.accentPhrase)}
        </div>

        {showDescription && (
          <div
            style={{
              fontFamily: "Plus Jakarta Sans",
              fontSize: 21,
              fontWeight: 400,
              lineHeight: 1.45,
              color: COLORS.smoke,
              maxWidth: 880,
            }}
          >
            {meta.description}
          </div>
        )}

        {meta.tags.length > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
              marginTop: 4,
            }}
          >
            {meta.tags.map((tag) => (
              <div
                key={tag}
                style={{
                  padding: "6px 15px",
                  borderRadius: 9999,
                  backgroundColor: "rgba(255, 255, 255, 0.9)",
                  border: `1px solid ${COLORS.hairlineStrong}`,
                  color: COLORS.navyInk,
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                {tag}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Hairline & Provenance */}
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
          paddingTop: 20,
          borderTop: `1px solid ${COLORS.hairline}`,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: 16,
            color: COLORS.smoke,
            fontWeight: 500,
          }}
        >
          {meta.kind === "blog-post" && meta.author && (
            <>
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9999,
                  backgroundColor: COLORS.cobaltTintBg,
                  border: `1px solid ${COLORS.cobaltTintBorder}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: COLORS.cobalt,
                  fontFamily: "Space Grotesk",
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {meta.author
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase() ?? "")
                  .join("")}
              </div>
              <span style={{ color: COLORS.navyInk, fontWeight: 600 }}>{meta.author}</span>
              {meta.publishedDate && (
                <>
                  <span style={{ color: COLORS.cobalt }}>·</span>
                  <span>{meta.publishedDate}</span>
                </>
              )}
              {meta.readingTime && (
                <>
                  <span style={{ color: COLORS.cobalt }}>·</span>
                  <span>{meta.readingTime}</span>
                </>
              )}
            </>
          )}

          {meta.kind !== "blog-post" && (
            <span style={{ color: COLORS.smoke }}>
              Vadodara, India <span style={{ color: COLORS.cobalt }}>·</span> Global Delivery
            </span>
          )}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontFamily: "Space Grotesk",
            fontSize: 16,
            fontWeight: 600,
            color: COLORS.navyInk,
            letterSpacing: "-0.01em",
          }}
        >
          <div
            style={{
              width: 8,
              height: 8,
              borderRadius: 9999,
              backgroundColor: COLORS.cobalt,
            }}
          />
          <span>{meta.routeLabel}</span>
        </div>
      </div>
    </div>
  );
}

export interface BlogOgInput {
  title: string;
  description: string;
  author: string;
  publishedDate: string;
  readingTime: string;
}

/** Blog post card built straight from post data, for images rendered on request. */
export function renderBlogPostOg(post: BlogOgInput): ReactNode {
  return EditorialOgCard({
    ...post,
    kind: "blog-post",
    badge: "ENGINEERING LOG",
    title: normalizeText(post.title),
    accentPhrase: null,
    description: truncateText(post.description, 140),
    tags: [],
    routeLabel: "aexaware.com/blog",
  });
}

export async function renderAexawareOg(input: RenderFunctionInput): Promise<ReactNode> {
  const meta = extractPageMeta(input);
  if (meta.kind === "home") {
    return HomeOgCard(meta);
  }
  return EditorialOgCard(meta);
}
