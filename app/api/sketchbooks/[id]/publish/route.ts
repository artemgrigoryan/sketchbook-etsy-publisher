import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getValidEtsyToken, EtsyNotConnectedError, EtsyTokenExpiredError } from "@/lib/etsy-client";
import { logger } from "@/lib/logger";
import { captureException, recordMetric } from "@/lib/monitoring";

const WHO_MADE_VALUES = ["i_did", "someone_else", "collective"] as const;
const WHEN_MADE_VALUES = [
  "made_to_order", "2020_2024", "2010_2019", "2004_2009", "before_2004",
  "2000_2003", "1990s", "1980s", "1970s", "1960s", "1950s", "before_1950s",
] as const;

const PublishSchema = z.object({
  price: z.number({ error: "price (positive number) is required" })
    .positive("price must be greater than 0"),
  shippingProfileId: z.number({ error: "shippingProfileId (positive integer) is required" })
    .int("shippingProfileId must be an integer")
    .positive("shippingProfileId must be greater than 0"),
  quantity: z.number({ error: "quantity (positive integer) is required" })
    .int("quantity must be an integer")
    .min(1, "quantity must be at least 1")
    .max(999, "quantity cannot exceed 999"),
  taxonomyId: z.number({ error: "taxonomyId is required" })
    .int("taxonomyId must be an integer")
    .positive("taxonomyId must be a positive integer"),
  whoMade: z.enum(WHO_MADE_VALUES, { error: "whoMade must be one of: i_did, someone_else, collective" }),
  whenMade: z.enum(WHEN_MADE_VALUES, { error: `whenMade must be one of: ${WHEN_MADE_VALUES.join(", ")}` }),
});

const ETSY_API = "https://openapi.etsy.com/v3/application";

/**
 * Attempt to delete an orphaned Etsy draft listing.
 * Best-effort: logs on failure but does not throw.
 */
async function deleteEtsyDraft(
  listingId: string,
  accessToken: string,
  log: ReturnType<typeof logger.child>
): Promise<void> {
  try {
    const res = await fetch(`${ETSY_API}/listings/${listingId}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "x-api-key": process.env.ETSY_CLIENT_ID!,
      },
    });
    if (res.ok) {
      log.info("etsy.draft.deleted", { etsyListingId: listingId });
    } else {
      log.warn("etsy.draft.delete.failed", { etsyListingId: listingId, status: res.status });
    }
  } catch (err) {
    log.warn("etsy.draft.delete.error", { etsyListingId: listingId }, err as Error);
  }
}

// POST /api/sketchbooks/[id]/publish — publish sketchbook as Etsy listing (3-step flow):
// 1. Create draft listing
// 2. Upload images to the draft
// 3. Activate the listing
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

  const log = logger.child({ userId: user.id, sketchbookId: id, route: "POST /api/sketchbooks/[id]/publish" });

  // Use stored shopId — fetched during OAuth sign-in
  if (!user.etsyShopId) {
    return NextResponse.json(
      { error: "You must have an active Etsy shop to publish listings" },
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
      log.warn("etsy.token.expired", {}, err);
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    captureException(err, { userId: user.id, sketchbookId: id, route: "POST /api/sketchbooks/[id]/publish" });
    throw err;
  }

  const sketchbook = await prisma.sketchbook.findFirst({
    where: { id, userId: user.id },
    include: { images: true },
  });

  if (!sketchbook) {
    return NextResponse.json({ error: "Sketchbook not found" }, { status: 404 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const result = PublishSchema.safeParse(rawBody);
  if (!result.success) {
    return NextResponse.json(
      { error: result.error.issues[0].message, fields: result.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { price, shippingProfileId, quantity, taxonomyId, whoMade, whenMade } = result.data;

  log.info("publish.start", { price, quantity, taxonomyId, shippingProfileId });

  // Create EtsyListing record to track the attempt
  const listing = await prisma.etsyListing.create({
    data: {
      sketchbookId: sketchbook.id,
      status: "pending",
      price,
    },
  });

  const etsyHeaders = {
    Authorization: `Bearer ${etsyAccessToken}`,
    "x-api-key": process.env.ETSY_CLIENT_ID!,
    "Content-Type": "application/json",
  };

  // Track the Etsy listing ID so we can clean up orphaned drafts on failure
  let etsyListingId: string | null = null;

  try {
    // ── Step 1: Create draft listing ────────────────────────────────────────
    log.info("etsy.listing.create.request", {
      shopId: user.etsyShopId,
      quantity,
      taxonomyId,
      shippingProfileId,
    });

    const draftRes = await fetch(
      `${ETSY_API}/shops/${user.etsyShopId}/listings`,
      {
        method: "POST",
        headers: etsyHeaders,
        body: JSON.stringify({
          quantity,
          title: sketchbook.title,
          description: sketchbook.description ?? sketchbook.title,
          price: {
            amount: Math.round(price * 100),
            divisor: 100,
            currency_code: "USD",
          },
          who_made: whoMade,
          when_made: whenMade,
          taxonomy_id: taxonomyId,
          shipping_profile_id: shippingProfileId,
          is_supply: false,
          type: "fixed",
          state: "draft",
        }),
      }
    );

    log.info("etsy.listing.create.response", { status: draftRes.status });

    if (!draftRes.ok) {
      const errBody = await draftRes.json();
      log.error("etsy.listing.create.error", {
        status: draftRes.status,
        errorDescription: errBody.error_description,
        errorCode: errBody.error,
      });
      throw new Error("Failed to create Etsy draft listing. Please try again or check your Etsy shop settings.");
    }

    const draftData = await draftRes.json();
    etsyListingId = String(draftData.listing_id);

    // ── Step 2: Upload images to draft ──────────────────────────────────────
    if (sketchbook.images.length > 0) {
      log.info("etsy.images.upload.start", { etsyListingId, imageCount: sketchbook.images.length });

      for (let i = 0; i < sketchbook.images.length; i++) {
        const imageUrl = sketchbook.images[i].url;
        const imgRes = await fetch(
          `${ETSY_API}/shops/${user.etsyShopId}/listings/${etsyListingId}/images`,
          {
            method: "POST",
            headers: etsyHeaders,
            body: JSON.stringify({
              image_url: imageUrl,
              rank: i + 1,
              overwrite: false,
            }),
          }
        );

        if (!imgRes.ok) {
          const errBody = await imgRes.json();
          log.error("etsy.image.upload.error", {
            etsyListingId,
            imageIndex: i,
            status: imgRes.status,
            errorDescription: errBody.error_description,
          });
          throw new Error("Failed to upload images to Etsy listing. The draft has been deleted.");
        }
      }

      log.info("etsy.images.upload.complete", { etsyListingId, imageCount: sketchbook.images.length });
    }

    // ── Step 3: Activate listing ────────────────────────────────────────────
    log.info("etsy.listing.activate.request", { etsyListingId });

    const activateRes = await fetch(
      `${ETSY_API}/listings/${etsyListingId}`,
      {
        method: "PATCH",
        headers: etsyHeaders,
        body: JSON.stringify({ state: "active" }),
      }
    );

    log.info("etsy.listing.activate.response", { status: activateRes.status });

    if (!activateRes.ok) {
      const errBody = await activateRes.json();
      log.error("etsy.listing.activate.error", {
        etsyListingId,
        status: activateRes.status,
        errorDescription: errBody.error_description,
      });
      throw new Error("Failed to activate Etsy listing. The draft has been deleted.");
    }

    // ── Success ──────────────────────────────────────────────────────────────
    const updatedListing = await prisma.etsyListing.update({
      where: { id: listing.id },
      data: {
        etsyListingId,
        status: "published",
        publishedAt: new Date(),
      },
    });

    log.info("publish.success", { etsyListingId });
    recordMetric("publish.success", 1, { userId: user.id });

    return NextResponse.json(updatedListing, { status: 201 });
  } catch (error) {
    // Attempt to clean up orphaned draft if we got past step 1
    if (etsyListingId) {
      await deleteEtsyDraft(etsyListingId, etsyAccessToken, log);
    }

    await prisma.etsyListing.update({
      where: { id: listing.id },
      data: { status: "failed" },
    });

    // Capture unexpected errors (not anticipated Etsy API failures)
    const isEtsyFlowError = error instanceof Error && (
      error.message.startsWith("Failed to create Etsy draft listing") ||
      error.message.startsWith("Failed to upload images") ||
      error.message.startsWith("Failed to activate Etsy listing")
    );
    if (!isEtsyFlowError) {
      captureException(error, { userId: user.id, sketchbookId: id, route: "POST /api/sketchbooks/[id]/publish" });
    }

    recordMetric("publish.failure", 1, { userId: user.id, reason: "exception" });

    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
