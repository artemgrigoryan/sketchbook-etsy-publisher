"use client";

import { useState, useCallback } from "react";
import Link from "next/link";

interface Sketchbook {
  id: string;
  title: string;
  description: string | null;
  images: string[];
  createdAt: string;
  status: string;
  price: number | null;
  etsyListingId: string | null;
}

const STATUS_LABELS: Record<string, { label: string; color: string; bg: string; icon: string }> = {
  published: { label: "Published", color: "var(--color-published)", bg: "#E8F5E9", icon: "●" },
  draft:     { label: "Draft",     color: "var(--color-draft)",     bg: "#ECEFF1", icon: "○" },
  pending:   { label: "Pending",   color: "var(--color-pending)",   bg: "#FFF3E0", icon: "◐" },
  failed:    { label: "Error",     color: "var(--color-error)",     bg: "#FFEBEE", icon: "✕" },
};

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_LABELS[status] ?? STATUS_LABELS.draft;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold"
      role="status"
      style={{ color: s.color, background: s.bg }}
    >
      <span aria-hidden="true">{s.icon}</span>
      {s.label}
    </span>
  );
}

function SketchCard({ s }: { s: Sketchbook }) {
  const cover = s.images[0] ?? null;
  const isPublished = s.status === "published";

  return (
    <div
      className="flex flex-col rounded-xl overflow-hidden transition-shadow hover:shadow-lg"
      style={{ background: "white", border: "1px solid var(--color-ink-200)" }}
    >
      {/* Thumbnail */}
      <div
        className="aspect-square flex items-center justify-center text-5xl"
        style={{ background: "var(--color-parchment)" }}
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt={`Cover image of ${s.title}`}
            className="w-full h-full object-cover"
          />
        ) : (
          <span aria-hidden="true">📓</span>
        )}
      </div>

      {/* Info */}
      <div className="flex flex-col gap-2 p-4 flex-1">
        <h2 className="font-semibold text-sm leading-snug line-clamp-2" style={{ color: "var(--color-ink-900)" }}>
          {s.title}
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <StatusBadge status={s.status} />
          {s.price != null && (
            <span className="text-xs font-medium" style={{ color: "var(--color-ink-600)" }}>
              ${s.price.toFixed(2)}
            </span>
          )}
        </div>
        <div className="mt-auto pt-2 flex gap-2">
          {isPublished && s.etsyListingId ? (
            <a
              href={`https://www.etsy.com/listing/${s.etsyListingId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 text-center text-xs font-semibold py-2 rounded-lg transition-colors"
              style={{ background: "var(--color-clay-100)", color: "var(--color-clay-700)" }}
            >
              View Etsy ↗
            </a>
          ) : (
            <Link
              href={`/sketchbooks/${s.id}/preview`}
              className="flex-1 text-center text-xs font-semibold py-2 rounded-lg transition-colors"
              style={{ background: "var(--color-clay-700)", color: "white" }}
            >
              {s.status === "draft" ? "Continue →" : "Open"}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

const FILTERS = ["all", "published", "draft", "pending"] as const;
type Filter = typeof FILTERS[number];

export default function DashboardClient({
  initialSketchbooks,
  initialNextCursor,
  initialHasMore,
  userName,
}: {
  initialSketchbooks: Sketchbook[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  userName: string;
}) {
  const [sketchbooks, setSketchbooks] = useState<Sketchbook[]>(initialSketchbooks);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadError("");
    try {
      const res = await fetch(`/api/sketchbooks?cursor=${encodeURIComponent(nextCursor)}`);
      if (!res.ok) throw new Error(`${res.status}`);
      const json = await res.json();
      const newItems: Sketchbook[] = (json.data ?? []).map((s: {
        id: string; title: string; description: string | null;
        images: { url: string }[]; createdAt: string;
        listings: { status: string; price: number | null; etsyListingId: string | null }[];
      }) => {
        const listing = s.listings?.[0] ?? null;
        return {
          id: s.id,
          title: s.title,
          description: s.description,
          images: s.images.map((img) => img.url),
          createdAt: s.createdAt,
          status: listing?.status ?? "draft",
          price: listing?.price ?? null,
          etsyListingId: listing?.etsyListingId ?? null,
        };
      });
      setSketchbooks((prev) => [...prev, ...newItems]);
      setNextCursor(json.nextCursor ?? null);
      setHasMore(json.hasMore ?? false);
    } catch {
      setLoadError("Failed to load more sketchbooks. Please try again.");
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore]);

  const visible = filter === "all"
    ? sketchbooks
    : sketchbooks.filter((s) => s.status === filter);

  return (
    <div className="space-y-6">
      {/* Filter tabs */}
      <nav className="flex gap-2 flex-wrap" aria-label="Filter sketchbooks by status">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className="px-4 py-1.5 rounded-full text-sm font-medium capitalize transition-colors"
            style={
              filter === f
                ? { background: "var(--color-clay-700)", color: "white" }
                : { background: "var(--color-ink-200)", color: "var(--color-ink-600)" }
            }
            aria-current={filter === f ? "page" : undefined}
          >
            {f === "all" ? `All (${sketchbooks.length})` : f}
          </button>
        ))}
      </nav>

      {visible.length === 0 ? (
        <div className="text-center py-20 space-y-4">
          <p className="text-5xl" aria-hidden="true">📓</p>
          <p className="text-lg font-semibold" style={{ color: "var(--color-ink-900)" }}>
            {filter === "all"
              ? `Welcome, ${userName}! Create your first sketchbook.`
              : `No ${filter} sketchbooks.`}
          </p>
          {filter === "all" && (
            <Link
              href="/upload"
              className="inline-block mt-2 px-6 py-3 rounded-xl text-white font-semibold"
              style={{ background: "var(--color-clay-700)" }}
            >
              + New Sketchbook
            </Link>
          )}
        </div>
      ) : (
        <ul
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
          role="list"
          aria-label="Sketchbook gallery"
        >
          {visible.map((s) => (
            <li key={s.id} role="listitem">
              <SketchCard s={s} />
            </li>
          ))}
          {/* Add new card */}
          <li role="listitem">
            <Link
              href="/upload"
              className="flex flex-col items-center justify-center rounded-xl h-full min-h-48 gap-3 transition-colors"
              style={{
                border: "2px dashed var(--color-ink-200)",
                color: "var(--color-ink-600)",
                background: "transparent",
              }}
              aria-label="Add new sketchbook"
            >
              <span className="text-3xl font-light" aria-hidden="true">+</span>
              <span className="text-sm font-medium">Add New Book</span>
            </Link>
          </li>
        </ul>
      )}

      {/* Load more */}
      {hasMore && filter === "all" && (
        <div className="flex flex-col items-center gap-2 pt-4">
          {loadError && (
            <p className="text-sm" style={{ color: "var(--color-error)" }} role="alert">
              {loadError}
            </p>
          )}
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="px-6 py-2.5 rounded-xl font-semibold text-sm transition-colors disabled:opacity-50"
            style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}
