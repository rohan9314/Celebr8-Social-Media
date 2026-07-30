import sharp from "sharp";
import { CELEBR8_BRAND } from "@/lib/prompts/celebr8BrandPrompt";

export interface ComposeSlideInput {
  background: Buffer;
  width: number;
  height: number;
  overlayText?: string;
  showBrandMark?: boolean;
  cta?: string;
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (words.join(" ").length > lines.join(" ").length) {
    const last = lines[lines.length - 1] ?? "";
    lines[lines.length - 1] = `${last.replace(/\s+\S*$/, "")}…`;
  }
  return lines;
}

export async function composeSlide(
  input: ComposeSlideInput,
): Promise<{ buffer: Buffer; overlayFitOk: boolean }> {
  const { width, height } = input;
  const padding = Math.round(width * 0.08);
  const maxChars = Math.max(18, Math.floor(width / 28));
  const lines = input.overlayText
    ? wrapText(input.overlayText, maxChars, 4)
    : [];
  const overlayFitOk = !input.overlayText || lines.join(" ").length > 0;

  const fontSize = Math.round(width * 0.045);
  const lineHeight = Math.round(fontSize * 1.25);
  const textBlockHeight = lines.length * lineHeight + padding;

  const gradientHeight = Math.round(height * 0.42);
  const textY = padding + fontSize;

  const textSvg = lines
    .map(
      (line, i) =>
        `<text x="${padding}" y="${textY + i * lineHeight}" font-size="${fontSize}" font-family="Georgia, serif" fill="#FFFFFF" font-weight="600">${escapeXml(line)}</text>`,
    )
    .join("\n");

  const brandY = height - padding;
  const brandSvg = input.showBrandMark
    ? `<text x="${padding}" y="${brandY}" font-size="${Math.round(fontSize * 0.7)}" font-family="Helvetica, Arial, sans-serif" fill="${CELEBR8_BRAND.colors.goldAccent}" font-weight="700">${escapeXml(CELEBR8_BRAND.name)}</text>`
    : "";

  const ctaSvg = input.cta
    ? `<text x="${width - padding}" y="${brandY}" text-anchor="end" font-size="${Math.round(fontSize * 0.65)}" font-family="Helvetica, Arial, sans-serif" fill="#FFFFFF">${escapeXml(input.cta)}</text>`
    : "";

  const overlay = Buffer.from(`
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.55" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="bottomFade" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.5" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </linearGradient>
      </defs>
      <rect width="${width}" height="${Math.max(gradientHeight, textBlockHeight + padding)}" fill="url(#topFade)" />
      <rect y="${height - Math.round(height * 0.22)}" width="${width}" height="${Math.round(height * 0.22)}" fill="url(#bottomFade)" />
      ${textSvg}
      ${brandSvg}
      ${ctaSvg}
    </svg>
  `);

  const buffer = await sharp(input.background)
    .resize(width, height, { fit: "cover" })
    .composite([{ input: overlay, top: 0, left: 0 }])
    .png()
    .toBuffer();

  return { buffer, overlayFitOk };
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
