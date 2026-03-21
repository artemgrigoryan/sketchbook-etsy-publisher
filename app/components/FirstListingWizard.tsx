"use client";

import { useEffect, useState } from "react";

const WIZARD_DONE_KEY = "skp_wizard_done";

export function useWizardDone(): [boolean, () => void] {
  // Default true to prevent flash of wizard for returning users
  const [done, setDone] = useState(true);

  useEffect(() => {
    const stored = localStorage.getItem(WIZARD_DONE_KEY);
    setDone(stored === "true");
  }, []);

  function markDone() {
    localStorage.setItem(WIZARD_DONE_KEY, "true");
    setDone(true);
  }

  return [done, markDone];
}

interface WizardBannerProps {
  step: number;
  title: string;
  body: string;
  onSkip: () => void;
  onNext?: () => void;
  nextLabel?: string;
}

export function WizardBanner({
  step,
  title,
  body,
  onSkip,
  onNext,
  nextLabel = "Got it →",
}: WizardBannerProps) {
  return (
    <div
      className="rounded-xl p-5 mb-6 shadow-sm"
      style={{
        background: "var(--color-clay-100)",
        border: "1.5px solid var(--color-ink-200)",
      }}
      role="region"
      aria-label={`Onboarding wizard step ${step} of 4`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1.5">
            <span
              className="text-xs font-bold px-2 py-0.5 rounded-full"
              style={{ background: "var(--color-clay-700)", color: "white" }}
            >
              Step {step} / 4
            </span>
            <span className="text-xs font-medium" style={{ color: "var(--color-ink-600)" }}>
              First listing walkthrough
            </span>
          </div>
          <p className="font-semibold text-sm mb-1" style={{ color: "var(--color-ink-900)" }}>
            {title}
          </p>
          <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            {body}
          </p>
        </div>
        <button
          type="button"
          onClick={onSkip}
          className="text-xs font-medium shrink-0 underline"
          style={{ color: "var(--color-ink-600)" }}
          aria-label="Skip tutorial"
        >
          Skip tutorial
        </button>
      </div>
      {onNext && (
        <div className="flex justify-end mt-3">
          <button
            type="button"
            onClick={onNext}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
            style={{ background: "var(--color-clay-700)" }}
          >
            {nextLabel}
          </button>
        </div>
      )}
    </div>
  );
}
