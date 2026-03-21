import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getValidEtsyToken, EtsyNotConnectedError, EtsyTokenExpiredError } from "@/lib/etsy-client";

// POST /api/sketchbooks/[id]/publish — create Etsy listing from sketchbook
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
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

  const sketchbook = await prisma.sketchbook.findFirst({
    where: { id, userId: user.id },
  });

  if (!sketchbook) {
    return NextResponse.json({ error: "Sketchbook not found" }, { status: 404 });
  }

  const body = await request.json();
  const { price, shippingProfileId, quantity = 1 } = body;

  if (!price || typeof price !== "number" || price <= 0) {
    return NextResponse.json(
      { error: "price (positive number) is required" },
      { status: 400 }
    );
  }

  if (
    !shippingProfileId ||
    typeof shippingProfileId !== "number" ||
    !Number.isInteger(shippingProfileId) ||
    shippingProfileId <= 0
  ) {
    return NextResponse.json(
      { error: "shippingProfileId (positive integer) is required" },
      { status: 400 }
    );
  }

  // Create EtsyListing record to track the attempt
  const listing = await prisma.etsyListing.create({
    data: {
      sketchbookId: sketchbook.id,
      status: "pending",
      price,
    },
  });

  try {
    // Get shop ID first
    const shopRes = await fetch(
      "https://openapi.etsy.com/v3/application/users/me/shops",
      {
        headers: {
          Authorization: `Bearer ${etsyAccessToken}`,
          "x-api-key": process.env.ETSY_CLIENT_ID!,
        },
      }
    );

    if (!shopRes.ok) {
      throw new Error("Failed to fetch Etsy shop");
    }

    const shopData = await shopRes.json();
    const shopId = shopData.results?.[0]?.shop_id;

    if (!shopId) {
      throw new Error("No Etsy shop found for this account");
    }

    // Create Etsy listing
    const listingRes = await fetch(
      `https://openapi.etsy.com/v3/application/shops/${shopId}/listings`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${etsyAccessToken}`,
          "x-api-key": process.env.ETSY_CLIENT_ID!,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          quantity,
          title: sketchbook.title,
          description: sketchbook.description ?? sketchbook.title,
          price,
          who_made: "i_did",
          when_made: "made_to_order",
          taxonomy_id: 2078, // Art & Collectibles > Prints
          shipping_profile_id: shippingProfileId,
          is_supply: false,
          type: "fixed",
          state: "active",
          images: sketchbook.images,
        }),
      }
    );

    if (!listingRes.ok) {
      const err = await listingRes.json();
      throw new Error(err.error_description ?? "Failed to create Etsy listing");
    }

    const etsyData = await listingRes.json();

    const updatedListing = await prisma.etsyListing.update({
      where: { id: listing.id },
      data: {
        etsyListingId: String(etsyData.listing_id),
        status: "published",
        publishedAt: new Date(),
      },
    });

    return NextResponse.json(updatedListing, { status: 201 });
  } catch (error) {
    await prisma.etsyListing.update({
      where: { id: listing.id },
      data: { status: "failed" },
    });

    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
