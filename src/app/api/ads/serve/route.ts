import { NextResponse } from "next/server";
import { getAdCreatives } from "@/lib/ads/serve";
import { isAdPlacementKey } from "@/lib/ads/placements";
import { normalizeAdContext } from "@/lib/ads/context";

export const dynamic = "force-dynamic";

// The answer depends only on the URL (placement and page context), so Vercel's
// CDN serves it for a minute instead of running this function on every page
// view. Campaign changes can take up to about three minutes to show.
const CDN_CACHE = "public, max-age=0, s-maxage=60, stale-while-revalidate=120";

// Up to two sanitised creatives for a placement (an empty list when none are
// eligible). Page context is reduced to known specialty and location slugs.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const placement = params.get("placement") || "";
  if (!isAdPlacementKey(placement)) {
    return NextResponse.json(
      { success: false, error: "Invalid placement." },
      { status: 400 },
    );
  }

  const context = normalizeAdContext({
    specialty: params.get("specialty"),
    location: params.get("location"),
  });

  try {
    const creatives = await getAdCreatives(placement, context);
    return NextResponse.json(
      { success: true, data: creatives },
      { headers: { "Cache-Control": CDN_CACHE } },
    );
  } catch (error) {
    console.error("Ad serving error:", error);
    return new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
