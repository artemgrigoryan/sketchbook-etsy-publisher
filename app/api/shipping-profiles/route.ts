import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getValidEtsyToken, EtsyNotConnectedError, EtsyTokenExpiredError } from "@/lib/etsy-client";

// GET /api/shipping-profiles — list user's Etsy shipping profiles
export async function GET() {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (!user.etsyShopId) {
    return NextResponse.json(
      { error: "You must have an active Etsy shop to view shipping profiles" },
      { status: 403 }
    );
  }

  let etsyAccessToken: string;
  try {
    etsyAccessToken = await getValidEtsyToken(user);
  } catch (err) {
    if (err instanceof EtsyNotConnectedError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    if (err instanceof EtsyTokenExpiredError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    throw err;
  }

  const res = await fetch(
    `https://openapi.etsy.com/v3/application/shops/${user.etsyShopId}/shipping-profiles`,
    {
      headers: {
        Authorization: `Bearer ${etsyAccessToken}`,
        "x-api-key": process.env.ETSY_CLIENT_ID!,
      },
    }
  );

  if (!res.ok) {
    if (res.status === 403 || res.status === 401) {
      return NextResponse.json({ error: "Etsy authorization failed" }, { status: res.status });
    }
    return NextResponse.json({ error: "Failed to fetch shipping profiles from Etsy" }, { status: 502 });
  }

  const data = await res.json();
  const profiles = (data.results ?? []).map((p: Record<string, unknown>) => ({
    id: p.shipping_profile_id,
    title: p.title,
    primaryCost: (p.primary_cost as Record<string, unknown>)?.amount !== undefined
      ? `$${((p.primary_cost as Record<string, number>).amount / (p.primary_cost as Record<string, number>).divisor).toFixed(2)}`
      : null,
  }));

  if (profiles.length === 0) {
    return NextResponse.json(
      {
        profiles: [],
        message: "No shipping profiles found. Please create one in your Etsy seller account before publishing listings.",
      },
      { status: 200 }
    );
  }

  return NextResponse.json({ profiles });
}
