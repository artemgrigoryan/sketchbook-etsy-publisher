"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface ShippingProfile {
  id: number;
  title: string;
  primaryCost: string | null;
}

interface Sketchbook {
  id: string;
  title: string;
  description: string | null;
  images: string[];
}

const WHO_MADE_OPTIONS = [
  { value: "i_did", label: "I did" },
  { value: "someone_else", label: "Someone else" },
  { value: "collective", label: "A collective" },
];

const WHEN_MADE_OPTIONS = [
  { value: "made_to_order", label: "Made to order" },
  { value: "2020_2024", label: "2020–2024" },
  { value: "2010_2019", label: "2010–2019" },
  { value: "2004_2009", label: "2004–2009" },
  { value: "before_2004", label: "Before 2004" },
];

export default function PreviewClient({
  sketchbook,
  shopName,
}: {
  sketchbook: Sketchbook;
  shopName: string;
}) {
  const router = useRouter();
  const [activeImage, setActiveImage] = useState(0);
  const [shippingProfiles, setShippingProfiles] = useState<ShippingProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [profilesError, setProfilesError] = useState("");

  // Publish form state
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [shippingProfileId, setShippingProfileId] = useState("");
  const [taxonomyId, setTaxonomyId] = useState("2078");
  const [whoMade, setWhoMade] = useState("i_did");
  const [whenMade, setWhenMade] = useState("2020_2024");

  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");

  useEffect(() => {
    async function loadProfiles() {
      try {
        const res = await fetch("/api/shipping-profiles");
        if (res.ok) {
          const data = await res.json();
          setShippingProfiles(data.profiles ?? []);
          if (data.profiles?.length > 0) {
            setShippingProfileId(String(data.profiles[0].id));
          }
        } else {
          setProfilesError("Could not load shipping profiles from Etsy.");
        }
      } catch {
        setProfilesError("Network error loading shipping profiles.");
      } finally {
        setLoadingProfiles(false);
      }
    }
    loadProfiles();
  }, []);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!price || !shippingProfileId) return;
    setPublishing(true);
    setPublishError("");
    try {
      const res = await fetch(`/api/sketchbooks/${sketchbook.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          price: parseFloat(price),
          shippingProfileId: parseInt(shippingProfileId),
          quantity: parseInt(quantity),
          taxonomyId: parseInt(taxonomyId),
          whoMade,
          whenMade,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPublishError(data.error ?? "Failed to publish. Please try again.");
        return;
      }
      router.push(`/sketchbooks/${sketchbook.id}/confirm?listingId=${data.etsyListingId ?? ""}`);
    } catch {
      setPublishError("Network error. Please try again.");
    } finally {
      setPublishing(false);
    }
  }

  const cover = sketchbook.images[activeImage] ?? null;

  return (
    <>
      {/* Nav */}
      <header
        className="flex items-center gap-4 px-8 py-4"
        style={{ background: "var(--color-parchment)", borderBottom: "1px solid var(--color-ink-200)" }}
      >
        <Link
          href="/upload"
          className="text-sm font-medium flex items-center gap-1"
          style={{ color: "var(--color-ink-600)" }}
        >
          ← Edit Details
        </Link>
        <span className="ml-auto text-sm font-medium" style={{ color: "var(--color-ink-600)" }}>
          Step 2 / 3
        </span>
      </header>

      {/* Progress bar */}
      <div className="h-1" style={{ background: "var(--color-ink-200)" }}>
        <div className="h-full" style={{ background: "var(--color-clay-700)", width: "66%" }} />
      </div>

      <main className="flex-1 max-w-3xl w-full mx-auto px-6 py-10 space-y-8">
        <div>
          <h1 className="text-xl font-semibold mb-1" style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-ink-900)" }}>
            Preview — How your listing will appear on Etsy
          </h1>
          <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
            This is a preview only. Actual listing may vary slightly on Etsy.
          </p>
        </div>

        {/* Etsy-style listing preview card */}
        <div className="rounded-xl overflow-hidden shadow-md" style={{ background: "white", border: "1px solid var(--color-ink-200)" }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-0">
            {/* Image column */}
            <div className="flex flex-col gap-2 p-4" style={{ background: "var(--color-parchment)" }}>
              <div className="aspect-square rounded-lg overflow-hidden flex items-center justify-center text-6xl" style={{ background: "var(--color-ink-200)" }}>
                {cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={cover}
                    alt={`Preview of how ${sketchbook.title} will appear on Etsy`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span aria-hidden="true">📓</span>
                )}
              </div>
              {sketchbook.images.length > 1 && (
                <div className="flex gap-2 flex-wrap">
                  {sketchbook.images.map((url, i) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setActiveImage(i)}
                      className="w-14 h-14 rounded overflow-hidden border-2 transition-all"
                      style={{ borderColor: activeImage === i ? "var(--color-clay-700)" : "transparent" }}
                      aria-label={`View image ${i + 1}`}
                      aria-pressed={activeImage === i}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="" className="w-full h-full object-cover" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Details column */}
            <div className="p-6 flex flex-col gap-3">
              <h2 className="text-lg font-semibold leading-snug" style={{ color: "var(--color-ink-900)" }}>
                {sketchbook.title}
              </h2>
              <div className="flex items-center gap-1 text-sm" style={{ color: "var(--color-amber-400)" }}>
                {"★★★★★"} <span className="text-xs ml-1" style={{ color: "var(--color-ink-600)" }}>(0 reviews)</span>
              </div>
              <p className="text-xl font-bold" style={{ color: "var(--color-ink-900)" }}>
                {price ? `$${parseFloat(price).toFixed(2)}` : "Set price below"}
              </p>
              <div
                className="w-full py-2 rounded-lg text-center text-sm font-semibold text-white opacity-80 cursor-not-allowed"
                style={{ background: "#F26522" }}
                aria-hidden="true"
              >
                Add to cart
              </div>
              <p className="text-xs" style={{ color: "var(--color-ink-600)" }}>
                By <strong>{shopName}</strong>
              </p>
              <hr style={{ borderColor: "var(--color-ink-200)" }} />
              {sketchbook.description && (
                <p className="text-sm leading-relaxed line-clamp-4" style={{ color: "var(--color-ink-600)" }}>
                  {sketchbook.description}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Warning */}
        <p className="text-sm px-4 py-2 rounded-lg" style={{ background: "#FFF3E0", color: "var(--color-pending)" }}>
          ⚠️ This is a preview only. Reviews and shop stats are simulated.
        </p>

        {/* Publish form */}
        <form onSubmit={handlePublish} className="rounded-xl p-6 space-y-6" style={{ background: "white", border: "1px solid var(--color-ink-200)" }}>
          <h2 className="font-semibold text-base" style={{ color: "var(--color-ink-900)" }}>
            Publish Settings
          </h2>

          {publishError && (
            <div
              className="px-4 py-3 rounded-lg text-sm"
              role="alert"
              style={{ background: "#FFEBEE", color: "var(--color-error)", border: "1px solid var(--color-error)" }}
            >
              {publishError}
              <button
                type="button"
                className="ml-2 font-semibold underline"
                onClick={() => setPublishError("")}
              >
                Retry
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            {/* Price */}
            <div className="space-y-1">
              <label htmlFor="price" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                Price (USD) <span aria-hidden="true" style={{ color: "var(--color-error)" }}>*</span>
              </label>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}>
                <span style={{ color: "var(--color-ink-600)" }}>$</span>
                <input
                  id="price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                  className="flex-1 outline-none bg-transparent text-sm"
                  placeholder="24.00"
                  aria-required="true"
                />
              </div>
            </div>

            {/* Quantity */}
            <div className="space-y-1">
              <label htmlFor="quantity" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                Quantity <span aria-hidden="true" style={{ color: "var(--color-error)" }}>*</span>
              </label>
              <input
                id="quantity"
                type="number"
                min="1"
                max="999"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}
              />
            </div>
          </div>

          {/* Shipping profile */}
          <div className="space-y-1">
            <label htmlFor="shipping" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
              Shipping Profile <span aria-hidden="true" style={{ color: "var(--color-error)" }}>*</span>
            </label>
            {loadingProfiles ? (
              <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>Loading shipping profiles…</p>
            ) : profilesError ? (
              <p className="text-sm" style={{ color: "var(--color-error)" }}>{profilesError}</p>
            ) : shippingProfiles.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--color-pending)" }}>
                No shipping profiles found. Please{" "}
                <a href="https://www.etsy.com/your/shops/me/shipping" target="_blank" rel="noopener noreferrer" className="underline">
                  create one on Etsy
                </a>{" "}
                first.
              </p>
            ) : (
              <select
                id="shipping"
                value={shippingProfileId}
                onChange={(e) => setShippingProfileId(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}
              >
                {shippingProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}{p.primaryCost ? ` (${p.primaryCost})` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            {/* Who made it */}
            <div className="space-y-1">
              <label htmlFor="whoMade" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                Who made it
              </label>
              <select
                id="whoMade"
                value={whoMade}
                onChange={(e) => setWhoMade(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}
              >
                {WHO_MADE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>

            {/* When made */}
            <div className="space-y-1">
              <label htmlFor="whenMade" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                When made
              </label>
              <select
                id="whenMade"
                value={whenMade}
                onChange={(e) => setWhenMade(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}
              >
                {WHEN_MADE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Hidden taxonomy input with note */}
          <div className="space-y-1">
            <label htmlFor="taxonomyId" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
              Taxonomy ID
            </label>
            <input
              id="taxonomyId"
              type="number"
              value={taxonomyId}
              onChange={(e) => setTaxonomyId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-sm outline-none"
              style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}
              aria-describedby="taxonomy-hint"
            />
            <p id="taxonomy-hint" className="text-xs" style={{ color: "var(--color-ink-600)" }}>
              Default: 2078 (Art &amp; Collectibles › Prints). Find IDs at Etsy seller docs.
            </p>
          </div>

          {/* Actions */}
          <div className="flex gap-3 justify-between pt-2">
            <Link
              href="/upload"
              className="px-6 py-3 rounded-xl font-medium text-sm transition-colors"
              style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
            >
              ← Edit Details
            </Link>
            <button
              type="submit"
              disabled={publishing || !price || !shippingProfileId}
              className="px-8 py-3 rounded-xl font-semibold text-sm text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ background: "var(--color-clay-700)" }}
            >
              {publishing ? "Publishing…" : "Publish to Etsy Store →"}
            </button>
          </div>
        </form>
      </main>
    </>
  );
}
