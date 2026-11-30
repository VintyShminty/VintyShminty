import { colors } from "@vinty/design/tokens";
import { ImageResponse } from "next/og";

export const alt = "Basta";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The preview picture for every page that has no photo of its own (item pages use the listing photo): the stacked B mark (D-071) and the wordmark. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: colors.accentTint,
        color: colors.accent,
        fontSize: 220,
        fontWeight: 800,
        letterSpacing: -6,
        gap: 36,
      }}
    >
      <svg viewBox="22 16 54.5 68" width={176} height={220} fill={colors.accent} aria-hidden="true">
        <rect x="22" y="16" width="16" height="68" rx="3" />
        <path d="M44 16 H57 a14.5 14.5 0 0 1 0 29 H44 Z" />
        <path d="M44 51 H60 a16.5 16.5 0 0 1 0 33 H44 Z" />
      </svg>
      Basta
    </div>,
    size,
  );
}
