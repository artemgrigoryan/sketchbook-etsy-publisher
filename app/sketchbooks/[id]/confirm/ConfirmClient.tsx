"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useWizardDone, WizardBanner } from "@/app/components/FirstListingWizard";

interface Props {
  sketchbook: {
    id: string;
    title: string;
    images: string[];
    price: number | null;
    etsyListingId: string | null;
  };
}

export default function ConfirmClient({ sketchbook }: Props) {
  const [wizardDone, markWizardDone] = useWizardDone();
  const [copied, setCopied] = useState(false);
  const etsyUrl = sketchbook.etsyListingId
    ? `https://www.etsy.com/listing/${sketchbook.etsyListingId}`
    : null;

  // Brief confetti effect — hidden if prefers-reduced-motion
  const [showConfetti, setShowConfetti] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) {
      setShowConfetti(false);
      return;
    }
    const t = setTimeout(() => setShowConfetti(false), 3000);
    return () => clearTimeout(t);
  }, []);

  // Mark wizard complete after first publish
  useEffect(() => {
    markWizardDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function copyLink() {
    if (!etsyUrl) return;
    try {
      await navigator.clipboard.writeText(etsyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // Silently fail — clipboard API may not be available in all contexts
    }
  }

  const cover = sketchbook.images[0] ?? null;

  return (
    <>
      {/* Confetti overlay */}
      {showConfetti && (
        <div
          className="fixed inset-0 pointer-events-none z-50 flex items-start justify-center pt-12 text-6xl"
          aria-hidden="true"
          style={{ animation: "fadeOut 3s forwards" }}
        >
          <style>{`@keyframes fadeOut { 0%{opacity:1} 80%{opacity:1} 100%{opacity:0} }`}</style>
          <span>🎉</span>
        </div>
      )}

      {/* Nav */}
      <header
        className="flex items-center justify-between px-8 py-4"
        style={{ background: "var(--color-parchment)", borderBottom: "1px solid var(--color-ink-200)" }}
      >
        <span
          className="text-xl font-bold tracking-tight"
          style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-clay-700)" }}
        >
          SketchPublish
        </span>
        <span className="text-sm font-medium" style={{ color: "var(--color-ink-600)" }}>
          Step 3 / 3
        </span>
      </header>

      {/* Progress bar — complete */}
      <div className="h-1" style={{ background: "var(--color-published)" }} />

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-16 gap-8 max-w-lg mx-auto w-full">
        {!wizardDone && (
          <WizardBanner
            step={4}
            title="You did it — your first listing is live!"
            body="Congratulations on publishing your first sketchbook to Etsy! From here you can view it on Etsy, share it, or head back to your gallery to create another. The wizard won't appear again."
            onSkip={markWizardDone}
          />
        )}

        {/* Success icon */}
        <div className="text-center space-y-2">
          <p className="text-6xl" role="img" aria-label="Success checkmark">✅</p>
          <h1
            className="text-3xl font-bold"
            style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-ink-900)" }}
          >
            Your sketchbook is live on Etsy!
          </h1>
        </div>

        {/* Listing card */}
        <div
          className="w-full flex items-center gap-4 p-4 rounded-xl shadow-sm"
          style={{ background: "white", border: "1px solid var(--color-ink-200)" }}
        >
          <div
            className="w-16 h-16 rounded-lg overflow-hidden flex items-center justify-center flex-shrink-0 text-2xl"
            style={{ background: "var(--color-parchment)" }}
          >
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={cover}
                alt={`Cover of ${sketchbook.title}`}
                className="w-full h-full object-cover"
              />
            ) : (
              <span aria-hidden="true">📓</span>
            )}
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <p className="font-semibold text-sm leading-snug truncate" style={{ color: "var(--color-ink-900)" }}>
              {sketchbook.title}
            </p>
            {sketchbook.price != null && (
              <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
                ${sketchbook.price.toFixed(2)} · Published just now
              </p>
            )}
            <span
              className="inline-flex items-center gap-1 text-xs font-semibold"
              style={{ color: "var(--color-published)" }}
            >
              ● Active on Etsy
            </span>
          </div>
        </div>

        {/* CTAs */}
        <div className="flex gap-3 w-full flex-wrap justify-center">
          {etsyUrl ? (
            <a
              href={etsyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm text-white transition-colors"
              style={{ background: "var(--color-clay-700)" }}
            >
              🔗 View on Etsy ↗
            </a>
          ) : null}
          {etsyUrl && (
            <button
              type="button"
              onClick={copyLink}
              className="flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm transition-colors"
              style={{
                background: copied ? "#E8F5E9" : "var(--color-ink-200)",
                color: copied ? "var(--color-published)" : "var(--color-ink-900)",
              }}
              aria-live="polite"
            >
              {copied ? "✓ Copied!" : "📋 Share listing"}
            </button>
          )}
        </div>

        <hr className="w-full" style={{ borderColor: "var(--color-ink-200)" }} />

        {/* What's next */}
        <div className="w-full space-y-3">
          <h2 className="font-semibold text-sm" style={{ color: "var(--color-ink-900)" }}>
            What&apos;s next?
          </h2>
          <ul className="space-y-2 text-sm" style={{ color: "var(--color-ink-600)" }}>
            {etsyUrl && (
              <li>
                •{" "}
                <a href={etsyUrl} target="_blank" rel="noopener noreferrer" className="underline">
                  Add more photos to your listing on Etsy
                </a>{" "}
                for better reach
              </li>
            )}
            <li>• Share on social: Instagram, Pinterest</li>
            <li>
              •{" "}
              <Link href="/upload" className="underline" style={{ color: "var(--color-clay-700)" }}>
                Create your next sketchbook →
              </Link>
            </li>
          </ul>
        </div>

        <Link
          href="/dashboard"
          className="mt-2 text-sm font-medium flex items-center gap-1"
          style={{ color: "var(--color-ink-600)" }}
        >
          ← Back to Gallery
        </Link>
      </main>
    </>
  );
}
