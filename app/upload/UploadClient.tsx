"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useWizardDone, WizardBanner } from "@/app/components/FirstListingWizard";
import { useProgressMessages } from "@/app/components/useProgressMessages";
import { CropHelper, useCropHelperDismissed } from "@/app/components/CropHelper";

const UPLOAD_PHRASES = [
  "Uploading your artwork…",
  "Saving your sketchbook…",
  "Almost there…",
  "Preparing your files…",
];

const TITLE_MAX = 140;
const DESC_MAX = 2000;
const TAGS_MAX = 13;
const MAX_IMAGES = 10;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export default function UploadClient() {
  const router = useRouter();
  const [wizardDone, markWizardDone] = useWizardDone();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const uploadMessage = useProgressMessages(UPLOAD_PHRASES, submitting);
  const [cropHelperDismissed, dismissCropHelperForever] = useCropHelperDismissed();
  const [cropPreviewFile, setCropPreviewFile] = useState<File | null>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    setFileError("");
    for (const file of files) {
      if (!ALLOWED_TYPES.has(file.type)) {
        setFileError("Only JPEG, PNG, and WebP images are supported");
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        setFileError("Each image must be 10 MB or smaller");
        return;
      }
    }
    const combined = [...selectedFiles, ...files];
    if (combined.length > MAX_IMAGES) {
      setFileError(`Maximum ${MAX_IMAGES} images per sketchbook`);
      return;
    }
    setSelectedFiles(combined);
    if (fileInputRef.current) fileInputRef.current.value = "";
    // Show crop helper for the first newly added image (if not dismissed)
    if (!cropHelperDismissed && files.length > 0) {
      setCropPreviewFile(files[0]);
    }
  }

  function removeFile(index: number) {
    setSelectedFiles(selectedFiles.filter((_, i) => i !== index));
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
      // Step 1: create sketchbook
      const res = await fetch("/api/sketchbooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        setServerError(data.error ?? "Failed to create sketchbook. Please try again.");
        return;
      }
      const sketchbook = await res.json();

      // Step 2: upload each selected file
      for (const file of selectedFiles) {
        const formData = new FormData();
        formData.append("image", file);
        const imgRes = await fetch(`/api/sketchbooks/${sketchbook.id}/images`, {
          method: "POST",
          body: formData,
        });
        if (!imgRes.ok) {
          const data = await imgRes.json();
          setServerError(data.error ?? "Failed to upload image. Please try again.");
          return;
        }
      }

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
      {cropPreviewFile && (
        <CropHelper
          file={cropPreviewFile}
          onConfirm={() => setCropPreviewFile(null)}
          onDismissForever={() => {
            dismissCropHelperForever();
            setCropPreviewFile(null);
          }}
        />
      )}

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

        {!wizardDone && (
          <WizardBanner
            step={1}
            title="Upload your sketchbook photos"
            body="Start by selecting up to 10 photos of your sketchbook. Then give it a title, a short description, and a few tags to help buyers find it. When you're ready, click Preview Listing."
            onSkip={markWizardDone}
          />
        )}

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
              Upload up to {MAX_IMAGES} images (JPEG, PNG, or WebP, max 10 MB each).
            </p>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handleFileChange}
                disabled={selectedFiles.length >= MAX_IMAGES}
                className="block w-full text-sm file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:cursor-pointer cursor-pointer"
                style={{
                  color: "var(--color-ink-600)",
                }}
                aria-label="Upload images"
                aria-describedby={fileError ? "file-error" : undefined}
                aria-invalid={!!fileError}
              />
            </div>
            {fileError && (
              <p id="file-error" className="text-xs" style={{ color: "var(--color-error)" }} role="alert">
                {fileError}
              </p>
            )}
            {selectedFiles.length > 0 && (
              <ul className="flex gap-3 flex-wrap" role="list" aria-label="Selected images">
                {selectedFiles.map((file, i) => (
                  <li key={`${file.name}-${i}`} className="relative" role="listitem">
                    <div
                      className="w-20 h-20 rounded-lg overflow-hidden flex items-center justify-center"
                      style={{ background: "var(--color-parchment)", border: "1px solid var(--color-ink-200)" }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={URL.createObjectURL(file)}
                        alt={`Image ${i + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(i)}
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
              {submitting ? (uploadMessage ?? "Saving…") : "Preview Listing →"}
            </button>
          </div>
        </form>
      </main>
    </>
  );
}
