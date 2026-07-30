import { NextRequest, NextResponse } from "next/server";
import { readMediaBuffer } from "@/lib/media/storage";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ key: string[] }> },
) {
  const { key } = await ctx.params;
  const storageKey = decodeURIComponent(key.join("/"));
  try {
    const buffer = await readMediaBuffer(storageKey);
    const ext = storageKey.split(".").pop()?.toLowerCase();
    const type =
      ext === "mp4"
        ? "video/mp4"
        : ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : "image/png";
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
