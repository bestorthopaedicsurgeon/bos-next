import { NextResponse } from "next/server";
import { islaPreviewVideo } from "@/lib/isla/anam";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Isla's idle clip for the widget launcher (a signed URL, valid for an hour).
// Every page load asks for it, so Vercel's CDN shares one answer for up to 20
// minutes. The server may hold the URL for 30 minutes and the browser for 5,
// which keeps it inside the hour; the widget asks for a fresh one (with a
// cache busting query) if the clip ever fails to load.
export async function GET() {
  try {
    const videoUrl = await islaPreviewVideo();
    return NextResponse.json(
      { videoUrl },
      {
        headers: {
          "Cache-Control":
            "public, max-age=300, s-maxage=900, stale-while-revalidate=300",
        },
      },
    );
  } catch (e) {
    console.error("Isla preview failed:", e.message);
    return NextResponse.json({ videoUrl: null }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
