"use client";

import { useState, useEffect } from "react";

const SLOW_THRESHOLD_TICKS = 15; // 15 × 2s = 30s
const SLOW_MESSAGE = "Still working — Etsy is a bit slow today.";

export function useProgressMessages(
  phrases: string[],
  isActive: boolean
): string | null {
  const [index, setIndex] = useState(0);
  const [ticks, setTicks] = useState(0);

  useEffect(() => {
    if (!isActive) {
      setIndex(0);
      setTicks(0);
      return;
    }
    const interval = setInterval(() => {
      setTicks((t) => t + 1);
      setIndex((i) => (i + 1) % phrases.length);
    }, 2000);
    return () => clearInterval(interval);
  }, [isActive, phrases.length]);

  if (!isActive) return null;
  if (ticks >= SLOW_THRESHOLD_TICKS) return SLOW_MESSAGE;
  return phrases[index];
}
