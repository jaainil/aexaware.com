/**
 * Generates crisp 3D-projected wireframe dome SVGs inspired by
 * Aexaware's universal OG blueprint horizon (`public/og-image.png`).
 *
 * Projects a mid-latitude spherical cap viewed from slightly above so the apex
 * rises cleanly in the center and curves downward toward both edges, with zero
 * pole-pinching knots.
 */

interface DomeOptions {
  width: number;
  height: number;
  cx: number;
  cy: number;
  radius: number;
  elevationDeg: number;
  cameraDist: number;
  focal: number;
  strokeColor: string;
  strokeWidth: number;
  opacity: number;
  phiMin: number;
  phiMax: number;
  thetaMax: number;
  latSteps: number;
  lonSteps: number;
}

function projectPoint(phi: number, theta: number, opts: DomeOptions): { x: number; y: number } {
  const alpha = (opts.elevationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const x3 = opts.radius * cosPhi * Math.sin(theta);
  const y3 = opts.radius * Math.sin(phi);
  const z3 = opts.radius * cosPhi * Math.cos(theta);

  // Camera elevated above horizon looking slightly downward onto the dome cap
  const yCam = y3 * Math.cos(alpha) + z3 * Math.sin(alpha);
  const zCam = -y3 * Math.sin(alpha) + z3 * Math.cos(alpha);

  const scale = opts.focal / Math.max(180, opts.cameraDist - zCam);
  return {
    x: opts.cx + x3 * scale,
    y: opts.cy - yCam * scale,
  };
}

function buildContinuousPath(points: Array<{ x: number; y: number }>): string {
  return points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
}

export function createDomeSvg(opts: DomeOptions): Buffer {
  const paths: string[] = [];

  for (let i = 0; i <= opts.latSteps; i++) {
    const phi = opts.phiMin + (i / opts.latSteps) * (opts.phiMax - opts.phiMin);
    const pts: Array<{ x: number; y: number }> = [];
    for (let j = 0; j <= 64; j++) {
      const theta = -opts.thetaMax + (j / 64) * (opts.thetaMax * 2);
      pts.push(projectPoint(phi, theta, opts));
    }
    paths.push(buildContinuousPath(pts));
  }

  for (let j = 0; j <= opts.lonSteps; j++) {
    const theta = -opts.thetaMax + (j / opts.lonSteps) * (opts.thetaMax * 2);
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 36; i++) {
      const phi = opts.phiMin + (i / 36) * (opts.phiMax - opts.phiMin);
      pts.push(projectPoint(phi, theta, opts));
    }
    paths.push(buildContinuousPath(pts));
  }

  const svg = `<svg width="${opts.width}" height="${opts.height}" viewBox="0 0 ${opts.width} ${opts.height}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="domeFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${opts.strokeColor}" stop-opacity="${opts.opacity}" />
      <stop offset="70%" stop-color="${opts.strokeColor}" stop-opacity="${(opts.opacity * 0.72).toFixed(2)}" />
      <stop offset="100%" stop-color="${opts.strokeColor}" stop-opacity="0.08" />
    </linearGradient>
  </defs>
  <g stroke="url(#domeFade)" stroke-width="${opts.strokeWidth}" stroke-linecap="round">
    ${paths.map((d) => `<path d="${d}" />`).join("\n    ")}
  </g>
</svg>`;

  return Buffer.from(svg, "utf8");
}

/** Full-width horizon dome for the Homepage OG (direct homage to public/og-image.png). */
export const homeDomeSvg = createDomeSvg({
  width: 1200,
  height: 300,
  cx: 600,
  cy: 640,
  radius: 680,
  elevationDeg: 28,
  cameraDist: 1320,
  focal: 1180,
  strokeColor: "#3347F3",
  strokeWidth: 1.35,
  opacity: 0.45,
  phiMin: -0.24,
  phiMax: 0.46,
  thetaMax: 1.25,
  latSteps: 11,
  lonSteps: 28,
});

/** Sweeping corner wireframe dome for article, service, portfolio, and docs OG cards. */
export const cornerDomeSvg = createDomeSvg({
  width: 680,
  height: 290,
  cx: 540,
  cy: 560,
  radius: 560,
  elevationDeg: 28,
  cameraDist: 1180,
  focal: 1050,
  strokeColor: "#3347F3",
  strokeWidth: 1.25,
  opacity: 0.24,
  phiMin: -0.22,
  phiMax: 0.44,
  thetaMax: 1.18,
  latSteps: 10,
  lonSteps: 22,
});
