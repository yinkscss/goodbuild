import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { shareNameSize, shortName } from "@/lib/share";
import { cachedShareCard } from "@/server/share-card";

/** The share link's preview picture (D243): the app's name and creator on the light bento card (D12). */
export const alt = "An app built on GoodBuild";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const asset = (path: string) => readFile(join(process.cwd(), path));

// OFL fonts from Fontsource, static instances (the site's woff2 variable fonts can't be read by the image renderer).
const fonts = Promise.all([
  asset("src/fonts/og/unbounded-latin-800-normal.woff"),
  asset("src/fonts/og/unbounded-latin-ext-800-normal.woff"),
  asset("src/fonts/og/inter-latin-500-normal.woff"),
  asset("src/fonts/og/inter-latin-ext-500-normal.woff"),
  asset("public/brand/logo-192.png"),
]);

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const card = await cachedShareCard(code);
  const [unbounded, unboundedExt, inter, interExt, logo] = await fonts;
  const name = card ? shortName(card.name) || "An app" : "Built on GoodBuild";
  const eyebrow = card ? (card.isGame ? "Shared game" : "Shared app") : "Shared app";
  const byline = card ? (card.creator ? `Built by ${shortName(card.creator)}` : "Built on GoodBuild") : "Try it, then make your own copy";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", padding: 40, background: "#F5F5F5", fontFamily: "Inter" }}>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: 56,
            borderRadius: 24,
            background: "radial-gradient(circle at 85% 15%, #EFE6F7 0%, #FFFFFF 55%)",
            boxShadow: "0 1px 2px rgba(17,17,17,.03), 0 18px 50px -24px rgba(89,46,129,.18)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 22, fontWeight: 500, letterSpacing: "0.18em", textTransform: "uppercase", color: "#592E81" }}>{eyebrow}</div>
            <div
              style={{
                display: "flex",
                marginTop: 28,
                maxWidth: 1000,
                fontFamily: "Unbounded",
                fontWeight: 800,
                fontSize: shareNameSize(name),
                lineHeight: 1,
                letterSpacing: "-0.03em",
                textTransform: "uppercase",
                color: "#1A0D26",
                lineClamp: 3,
              }}
            >
              {name}
            </div>
            <div style={{ display: "flex", marginTop: 28, fontSize: 30, fontWeight: 500, color: "rgba(17,17,17,.55)" }}>{byline}</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- the image renderer takes plain <img> */}
              <img src={`data:image/png;base64,${logo.toString("base64")}`} width={56} height={56} alt="" />
              <div style={{ display: "flex", marginLeft: 16, fontSize: 32, fontWeight: 500, color: "#111111" }}>GoodBuild</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", padding: "12px 12px 12px 32px", borderRadius: 9999, background: "#592E81", color: "#FFFFFF", fontSize: 26, fontWeight: 500 }}>
              Remix it free
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", marginLeft: 20, width: 48, height: 48, borderRadius: 9999, background: "#FF85D9", color: "#1A0D26" }}>
                {/* Drawn, not typed: the card's fonts have no arrow, and a missing glyph would be fetched from Google at render time. */}
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1A0D26" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Unbounded", data: unbounded, weight: 800, style: "normal" },
        { name: "Unbounded", data: unboundedExt, weight: 800, style: "normal" },
        { name: "Inter", data: inter, weight: 500, style: "normal" },
        { name: "Inter", data: interExt, weight: 500, style: "normal" },
      ],
    },
  );
}
