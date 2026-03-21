"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const TITLE_MAX = 140;
const DESC_MAX = 2000;
const TAGS_MAX = 13;

export default function UploadClient() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [urlInput, setUrlInput] = useState("");
  const [urlError, setUrlError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const tagInputRef = useRef<HTMLInputElement>(null);

  function addTag() {
    const t = tagInput.trim();
    if (!t) return;
    if (tags.length >= TAGS_MAX) return;
    if (tags.includes(t)) {
      setTagInput("");
      return;
    }
    setTags([...tags, t]);
    setTagInput("");
  }

  function removeTag(tag: string) {
    setTags(tags.filter((t) => t !== tag));
  }

  function addImageUrl() {
    const url = urlInput.trim();
    if (!url) return;
    try {
      new URL(url);
    } catch {
      setUrlError("Please enter a valid URL");
      return;
    }
    if (imageUrls.includes(url)) {
      setUrlError("This URL has already been added");
      return;
    }
    setImageUrls([...imageUrls, url]);
    setUrlInput("");
    setUrlError("");
  }

  function removeImage(url: string) {
    setImageUrls(imageUrls.filter((u) => u !== url));
  }

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = "Title is required";
    if (title.length > TITLE_MAX) e.title = `Title must be ${TITLE_MAX} characters or fewer`;
    if (description.length > DESC_MAX) e.description = `Description must be ${DESC_MAX} characters or fewer`;
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    setServerError("");
    try {
      const res = await fetch("/api/sketchbooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
          images: imageUrls,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        setServerError(data.error ?? "Failed to create sketchbook. Please try again.");
        return;
      }
      const sketchbook = await res.json();
      router.push(`/sketchbooks/${sketchbook.id}/preview`);
    } catch {
      setServerError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const canPreview = title.trim().length > 0;

  return (
    <>
      {/* Nav */}
      <header
        className="flex items-center gap-4 px-8 py-4"
        style={{ background: "var(--color-parchment)", borderBottom: "1px solid var(--color-ink-200)" }}
      >
        <Link
          href="/dashboard"
          className="text-sm font-medium flex items-center gap-1"
          style={{ color: "var(--color-ink-600)" }}
        >
          ← Back to Gallery
        </Link>
        <span className="ml-auto text-sm font-medium" style={{ color: "var(--color-ink-600)" }}>
          Step 1 / 3
        </span>
      </header>

      {/* Progress bar */}
      <div className="h-1" style={{ background: "var(--color-ink-200)" }}>
        <div className="h-full transition-all" style={{ background: "var(--color-clay-700)", width: "33%" }} />
      </div>

      <main className="flex-1 max-w-2xl w-full mx-auto px-6 py-10">
        <h1 className="text-2xl font-bold mb-8" style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-ink-900)" }}>
          New Sketchbook
        </h1>

        {serverError && (
          <div
            className="mb-6 px-4 py-3 rounded-lg text-sm"
            role="alert"
            style={{ background: "#FFEBEE", color: "var(--color-error)", border: "1px solid var(--color-error)" }}
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8" noValidate>
          {/* Image section */}
          <section className="space-y-4">
            <h2 className="font-semibold text-base" style={{ color: "var(--color-ink-900)" }}>
              Images
            </h2>
            <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
              Add images by URL. Direct file upload coming soon.
            </p>
            <div className="flex gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => { setUrlInput(e.target.value); setUrlError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addImageUrl(); } }}
                placeholder="https://example.com/image.jpg"
                className="flex-1 px-4 py-2 rounded-lg text-sm border outline-none focus:ring-2"
                style={{
                  border: urlError ? "1px solid var(--color-error)" : "1px solid var(--color-ink-200)",
                  background: "white",
                }}
                aria-label="Image URL"
                aria-describedby={urlError ? "url-error" : undefined}
                aria-invalid={!!urlError}
              />
              <button
                type="button"
                onClick={addImageUrl}
                className="px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                style={{ background: "var(--color-clay-100)", color: "var(--color-clay-700)" }}
              >
                + Add
              </button>
            </div>
            {urlError && (
              <p id="url-error" className="text-xs" style={{ color: "var(--color-error)" }}>
                {urlError}
              </p>
            )}
            {imageUrls.length > 0 && (
              <ul className="flex gap-3 flex-wrap" role="list" aria-label="Added images">
                {imageUrls.map((url, i) => (
                  <li key={url} className="relative" role="listitem">
                    <div
                      className="w-20 h-20 rounded-lg overflow-hidden flex items-center justify-center"
                      style={{ background: "var(--color-parchment)", border: "1px solid var(--color-ink-200)" }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={`Image ${i + 1}`}
                        className="w-full h-full object-cover"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeImage(url)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold text-white"
                      style={{ background: "var(--color-error)" }}
                      aria-label={`Remove image ${i + 1}`}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Listing details */}
          <section className="space-y-6">
            <h2 className="font-semibold text-base pb-2" style={{ color: "var(--color-ink-900)", borderBottom: "1px solid var(--color-ink-200)" }}>
              Listing Details
            </h2>

            {/* Title */}
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <label htmlFor="title" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                  Title <span aria-hidden="true" style={{ color: "var(--color-error)" }}>*</span>
                </label>
                <span className="text-xs" style={{ color: title.length > TITLE_MAX ? "var(--color-error)" : "var(--color-ink-600)" }}>
                  {TITLE_MAX - title.length} remaining
                </span>
              </div>
              <input
                id="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={validate}
                maxLength={TITLE_MAX + 10}
                required
                className="w-full px-4 py-3 rounded-lg text-sm outline-none focus:ring-2"
                style={{
                  border: errors.title ? "1px solid var(--color-error)" : "1px solid var(--color-ink-200)",
                  background: "white",
                }}
                aria-describedby={errors.title ? "title-error" : undefined}
                aria-invalid={!!errors.title}
                aria-required="true"
                placeholder="e.g. Urban Sketchbook Vol.3 — Architecture & Street Life"
              />
              {errors.title && (
                <p id="title-error" className="text-xs" style={{ color: "var(--color-error)" }} role="alert">
                  {errors.title}
                </p>
              )}
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <label htmlFor="description" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                  Description
                </label>
                <span className="text-xs" style={{ color: description.length > DESC_MAX ? "var(--color-error)" : "var(--color-ink-600)" }}>
                  {DESC_MAX - description.length} remaining
                </span>
              </div>
              <textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                className="w-full px-4 py-3 rounded-lg text-sm outline-none focus:ring-2 resize-y"
                style={{
                  border: errors.description ? "1px solid var(--color-error)" : "1px solid var(--color-ink-200)",
                  background: "white",
                }}
                aria-describedby={errors.description ? "desc-error" : undefined}
                aria-invalid={!!errors.description}
                placeholder="Describe your sketchbook — materials used, inspiration, number of pages…"
              />
              {errors.description && (
                <p id="desc-error" className="text-xs" style={{ color: "var(--color-error)" }} role="alert">
                  {errors.description}
                </p>
              )}
            </div>

            {/* Tags */}
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <label htmlFor="tag-input" className="text-sm font-medium" style={{ color: "var(--color-ink-900)" }}>
                  Tags
                </label>
                <span className="text-xs" style={{ color: tags.length >= TAGS_MAX ? "var(--color-pending)" : "var(--color-ink-600)" }}>
                  {tags.length} / {TAGS_MAX}
                </span>
              </div>
              <div
                className="flex flex-wrap gap-2 p-3 rounded-lg min-h-12"
                style={{ border: "1px solid var(--color-ink-200)", background: "white" }}
                onClick={() => tagInputRef.current?.focus()}
              >
                {tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium"
                    style={{ background: "var(--color-clay-100)", color: "var(--color-clay-700)" }}
                  >
                    {t}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); removeTag(t); }}
                      aria-label={`Remove tag ${t}`}
                      className="hover:opacity-70"
                    >
                      ✕
                    </button>
                  </span>
                ))}
                {tags.length < TAGS_MAX && (
                  <input
                    ref={tagInputRef}
                    id="tag-input"
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(); }
                    }}
                    placeholder={tags.length === 0 ? "Type and press Enter to add tags" : ""}
                    className="flex-1 min-w-24 outline-none text-xs bg-transparent"
                    aria-label="Add tag"
                  />
                )}
              </div>
            </div>
          </section>

          {/* Submit */}
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={!canPreview || submitting}
              className="px-8 py-3 rounded-xl font-semibold text-sm text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ background: canPreview && !submitting ? "var(--color-clay-700)" : "var(--color-draft)" }}
              aria-disabled={!canPreview}
            >
              {submitting ? "Saving…" : "Preview Listing →"}
            </button>
          </div>
        </form>
      </main>
    </>
  );
}
