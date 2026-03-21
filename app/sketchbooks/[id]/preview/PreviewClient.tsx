"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useWizardDone, WizardBanner } from "@/app/components/FirstListingWizard";
import { useProgressMessages } from "@/app/components/useProgressMessages";

const PUBLISH_PHRASES = [
  "Sending to Etsy…",
  "Creating your listing…",
  "Going live…",
  "Almost there…",
];

const MAX_TAGS = 13;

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

interface ListingTemplate {
  id: string;
  name: string;
  price: number | null;
  quantity: number;
  shippingProfileId: number | null;
  taxonomyId: number;
  whoMade: string;
  whenMade: string;
  tags: string[];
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
  hasPublishedListing,
}: {
  sketchbook: Sketchbook;
  shopName: string;
  hasPublishedListing: boolean;
}) {
  const router = useRouter();
  const [wizardDone, markWizardDone] = useWizardDone();
  const [wizardPreviewStep, setWizardPreviewStep] = useState<2 | 3>(2);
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

  // Tags state
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [tagSuggestions, setTagSuggestions] = useState<{ tag: string; usageCount: number }[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const publishMessage = useProgressMessages(PUBLISH_PHRASES, publishing);

  // Template state
  const [templates, setTemplates] = useState<ListingTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateSaveError, setTemplateSaveError] = useState("");
  const [templateSaveSuccess, setTemplateSaveSuccess] = useState(false);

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

  useEffect(() => {
    if (!hasPublishedListing) return;
    setLoadingTemplates(true);
    fetch("/api/templates")
      .then((r) => r.ok ? r.json() : { templates: [] })
      .then((d) => setTemplates(d.templates ?? []))
      .catch(() => {})
      .finally(() => setLoadingTemplates(false));
  }, [hasPublishedListing]);

  // Fetch tag suggestions when input changes
  const fetchSuggestions = useCallback(async (query: string) => {
    if (tags.length >= MAX_TAGS) {
      setTagSuggestions([]);
      return;
    }
    try {
      const url = query ? `/api/tags?q=${encodeURIComponent(query)}&limit=5` : "/api/tags?limit=5";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        // Filter out tags already added
        const filtered = (data.tags as { tag: string; usageCount: number }[]).filter(
          (s) => !tags.includes(s.tag)
        );
        setTagSuggestions(filtered);
      }
    } catch {
      // Non-critical — silently ignore
    }
  }, [tags]);

  useEffect(() => {
    if (tagInput.length >= 2 || (tagInput.length === 0 && showSuggestions)) {
      fetchSuggestions(tagInput);
    } else if (tagInput.length < 2) {
      setTagSuggestions([]);
    }
  }, [tagInput, fetchSuggestions, showSuggestions]);

  function applyTemplate(templateId: string) {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setSelectedTemplateId(templateId);
    if (tpl.price != null) setPrice(String(tpl.price));
    setQuantity(String(tpl.quantity));
    if (tpl.shippingProfileId != null) setShippingProfileId(String(tpl.shippingProfileId));
    setTaxonomyId(String(tpl.taxonomyId));
    setWhoMade(tpl.whoMade);
    setWhenMade(tpl.whenMade);
    setTags(tpl.tags);
  }

  async function handleSaveTemplate() {
    if (!templateName.trim()) {
      setTemplateSaveError("Template name is required.");
      return;
    }
    setSavingTemplate(true);
    setTemplateSaveError("");
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: templateName.trim(),
          price: price ? parseFloat(price) : undefined,
          quantity: parseInt(quantity) || 1,
          shippingProfileId: shippingProfileId ? parseInt(shippingProfileId) : undefined,
          taxonomyId: parseInt(taxonomyId) || 2078,
          whoMade,
          whenMade,
          tags,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTemplateSaveError(data.error ?? "Failed to save template.");
        return;
      }
      setTemplates((prev) => [data.template, ...prev]);
      setTemplateSaveSuccess(true);
      setTimeout(() => {
        setShowSaveModal(false);
        setTemplateName("");
        setTemplateSaveSuccess(false);
      }, 1500);
    } catch {
      setTemplateSaveError("Network error. Please try again.");
    } finally {
      setSavingTemplate(false);
    }
  }

  function addTag(tag: string) {
    const cleaned = tag.trim().toLowerCase();
    if (!cleaned || tags.includes(cleaned) || tags.length >= MAX_TAGS) return;
    setTags((prev) => [...prev, cleaned]);
    setTagInput("");
    setTagSuggestions([]);
    setShowSuggestions(false);
    setActiveSuggestionIndex(-1);
    tagInputRef.current?.focus();
  }

  function removeTag(tag: string) {
    setTags((prev) => prev.filter((t) => t !== tag));
  }

  function handleTagKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      if (activeSuggestionIndex >= 0 && tagSuggestions[activeSuggestionIndex]) {
        addTag(tagSuggestions[activeSuggestionIndex].tag);
      } else if (tagInput.trim()) {
        addTag(tagInput);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveSuggestionIndex((i) => Math.min(i + 1, tagSuggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveSuggestionIndex((i) => Math.max(i - 1, -1));
    } else if (e.key === "Escape") {
      setShowSuggestions(false);
      setActiveSuggestionIndex(-1);
    } else if (e.key === "Backspace" && !tagInput && tags.length > 0) {
      removeTag(tags[tags.length - 1]);
    }
  }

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
          tags,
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
        {!wizardDone && wizardPreviewStep === 2 && (
          <WizardBanner
            step={2}
            title="AI-powered listing drafts — coming soon"
            body="Soon, SketchPublish will automatically generate your listing title, description, and tags using AI — so you can focus on creating. For now, your details are pulled from what you entered on the previous step."
            onSkip={markWizardDone}
            onNext={() => setWizardPreviewStep(3)}
            nextLabel="Next: Review listing →"
          />
        )}
        {!wizardDone && wizardPreviewStep === 3 && (
          <WizardBanner
            step={3}
            title="Review your listing details"
            body="Walk through each field below — set your price, shipping profile, who made it, and add up to 13 tags. When everything looks good, click Publish to Etsy Store."
            onSkip={markWizardDone}
          />
        )}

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
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-base" style={{ color: "var(--color-ink-900)" }}>
              Publish Settings
            </h2>
            {hasPublishedListing && !loadingTemplates && templates.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="template-select" className="text-xs font-medium" style={{ color: "var(--color-ink-600)" }}>
                  Use template:
                </label>
                <select
                  id="template-select"
                  value={selectedTemplateId}
                  onChange={(e) => applyTemplate(e.target.value)}
                  className="text-xs px-2 py-1.5 rounded-lg outline-none"
                  style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)", color: "var(--color-ink-900)" }}
                  aria-label="Load a saved template"
                >
                  <option value="">— Select template —</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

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

          {/* Tags */}
          <div className="space-y-2">
            <label className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
              Tags{" "}
              <span className="font-normal text-xs" style={{ color: "var(--color-ink-600)" }}>
                ({tags.length}/{MAX_TAGS})
              </span>
            </label>

            {/* Chip input area */}
            <div
              className="flex flex-wrap gap-1.5 px-3 py-2 rounded-lg min-h-[44px] cursor-text"
              style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}
              onClick={() => tagInputRef.current?.focus()}
            >
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
                  style={{ background: "var(--color-clay-700)", color: "white" }}
                >
                  {tag}
                  <button
                    type="button"
                    aria-label={`Remove tag ${tag}`}
                    onClick={(e) => { e.stopPropagation(); removeTag(tag); }}
                    className="leading-none opacity-80 hover:opacity-100"
                  >
                    ×
                  </button>
                </span>
              ))}
              {tags.length < MAX_TAGS && (
                <input
                  ref={tagInputRef}
                  type="text"
                  value={tagInput}
                  onChange={(e) => {
                    setTagInput(e.target.value);
                    setShowSuggestions(true);
                    setActiveSuggestionIndex(-1);
                  }}
                  onFocus={() => { setShowSuggestions(true); fetchSuggestions(tagInput); }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  onKeyDown={handleTagKeyDown}
                  placeholder={tags.length === 0 ? "Type a tag and press Enter…" : ""}
                  className="flex-1 min-w-[120px] outline-none bg-transparent text-sm"
                  aria-label="Add tag"
                  aria-autocomplete="list"
                  aria-expanded={showSuggestions && tagSuggestions.length > 0}
                  maxLength={45}
                />
              )}
            </div>

            {/* Suggestion chips */}
            {showSuggestions && tagSuggestions.length > 0 && (
              <div
                ref={suggestionsRef}
                className="flex gap-1.5 flex-wrap"
                role="listbox"
                aria-label="Tag suggestions"
              >
                {tagSuggestions.slice(0, 5).map((s, i) => (
                  <button
                    key={s.tag}
                    type="button"
                    role="option"
                    aria-selected={activeSuggestionIndex === i}
                    onMouseDown={(e) => { e.preventDefault(); addTag(s.tag); }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors"
                    style={{
                      background: activeSuggestionIndex === i ? "var(--color-clay-700)" : "var(--color-ink-200)",
                      color: activeSuggestionIndex === i ? "white" : "var(--color-ink-900)",
                    }}
                  >
                    {s.tag}
                    <span
                      className="opacity-60 text-[10px]"
                      aria-label={`used ${s.usageCount} times`}
                    >
                      · {s.usageCount}×
                    </span>
                  </button>
                ))}
              </div>
            )}

            <p className="text-xs" style={{ color: "var(--color-ink-600)" }}>
              Up to 13 tags. Press Enter or comma to add. Suggestions drawn from your tag history.
            </p>
          </div>

          {/* Actions */}
          <div className="flex gap-3 justify-between pt-2 flex-wrap">
            <Link
              href="/upload"
              className="px-6 py-3 rounded-xl font-medium text-sm transition-colors"
              style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
            >
              ← Edit Details
            </Link>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => { setShowSaveModal(true); setTemplateSaveError(""); setTemplateName(""); setTemplateSaveSuccess(false); }}
                className="px-5 py-3 rounded-xl font-medium text-sm transition-colors"
                style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
              >
                Save as Template
              </button>
              <button
                type="submit"
                disabled={publishing || !price || !shippingProfileId}
                className="px-8 py-3 rounded-xl font-semibold text-sm text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ background: "var(--color-clay-700)" }}
              >
                {publishing ? (publishMessage ?? "Publishing…") : "Publish to Etsy Store →"}
              </button>
            </div>
          </div>
        </form>
      </main>

      {/* Save as Template modal */}
      {showSaveModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.4)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowSaveModal(false); }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
        >
          <div
            className="w-full max-w-sm rounded-2xl p-6 space-y-4"
            style={{ background: "white" }}
          >
            <h2 id="modal-title" className="font-semibold text-base" style={{ color: "var(--color-ink-900)" }}>
              Save as Template
            </h2>
            <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
              Give this template a name so you can reuse these settings on future listings.
            </p>
            <div className="space-y-1">
              <label htmlFor="template-name" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                Template name
              </label>
              <input
                id="template-name"
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSaveTemplate(); } }}
                maxLength={100}
                placeholder="e.g. Watercolor 8x10 Print"
                className="w-full px-4 py-2 rounded-lg text-sm outline-none focus:ring-2"
                style={{ border: "1px solid var(--color-ink-200)", background: "white" }}
                autoFocus
              />
            </div>
            {templateSaveError && (
              <p className="text-xs" style={{ color: "var(--color-error)" }} role="alert">
                {templateSaveError}
              </p>
            )}
            {templateSaveSuccess && (
              <p className="text-xs font-medium" style={{ color: "var(--color-published)" }} role="status">
                ✓ Template saved!
              </p>
            )}
            <div className="flex gap-3 justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowSaveModal(false)}
                className="px-4 py-2 rounded-lg text-sm font-medium"
                style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveTemplate}
                disabled={savingTemplate || !templateName.trim()}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50"
                style={{ background: "var(--color-clay-700)" }}
              >
                {savingTemplate ? "Saving…" : "Save Template"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
