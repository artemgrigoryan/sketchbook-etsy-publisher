"use client";

import { useState, useRef, useCallback, useEffect } from "react";

const CROP_DISMISS_KEY = "skp_crop_helper_dismissed";

export function useCropHelperDismissed(): [boolean, () => void] {
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const stored = localStorage.getItem(CROP_DISMISS_KEY);
    setDismissed(stored === "true");
  }, []);

  function dismiss() {
    localStorage.setItem(CROP_DISMISS_KEY, "true");
    setDismissed(true);
  }

  return [dismissed, dismiss];
}

interface CropHelperProps {
  file: File;
  onConfirm: () => void;
  onDismissForever: () => void;
}

export function CropHelper({ file, onConfirm, onDismissForever }: CropHelperProps) {
  const imageUrl = URL.createObjectURL(file);
  const containerRef = useRef<HTMLDivElement>(null);
  const [cropPos, setCropPos] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [reframing, setReframing] = useState(false);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const dragStart = useRef<{ mx: number; my: number; cx: number; cy: number } | null>(null);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => URL.revokeObjectURL(imageUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    const img = e.currentTarget;
    const w = img.clientWidth;
    const h = img.clientHeight;
    setImgSize({ w, h });
    // Center the square crop overlay
    const size = Math.min(w, h);
    setCropPos({ x: (w - size) / 2, y: (h - size) / 2 });
  }

  const cropSize = imgSize.w > 0 ? Math.min(imgSize.w, imgSize.h) : 0;

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (!reframing) return;
    e.preventDefault();
    dragStart.current = { mx: e.clientX, my: e.clientY, cx: cropPos.x, cy: cropPos.y };
    setIsDragging(true);
  }, [reframing, cropPos]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging || !dragStart.current || !imgSize.w) return;
    const dx = e.clientX - dragStart.current.mx;
    const dy = e.clientY - dragStart.current.my;
    const maxX = imgSize.w - cropSize;
    const maxY = imgSize.h - cropSize;
    setCropPos({
      x: Math.max(0, Math.min(maxX, dragStart.current.cx + dx)),
      y: Math.max(0, Math.min(maxY, dragStart.current.cy + dy)),
    });
  }, [isDragging, imgSize, cropSize]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
    dragStart.current = null;
  }, []);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="crop-helper-title"
    >
      <div
        className="w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl"
        style={{ background: "white" }}
      >
        {/* Header */}
        <div className="px-5 py-4" style={{ borderBottom: "1px solid var(--color-ink-200)" }}>
          <h2 id="crop-helper-title" className="font-semibold text-sm" style={{ color: "var(--color-ink-900)" }}>
            How it looks on Etsy
          </h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-600)" }}>
            Etsy crops listing images to a square in search results. The highlighted area shows what buyers will see.
          </p>
        </div>

        {/* Image with crop overlay */}
        <div
          ref={containerRef}
          className="relative overflow-hidden select-none"
          style={{ background: "var(--color-ink-900)", maxHeight: "360px" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl}
            alt="Preview of how your image will appear on Etsy"
            className="w-full h-full object-contain"
            onLoad={onImageLoad}
            draggable={false}
            style={{ maxHeight: "360px" }}
          />
          {cropSize > 0 && (
            <>
              {/* Dark overlay outside crop */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{ background: "rgba(0,0,0,0.45)" }}
              />
              {/* Crop window */}
              <div
                className="absolute"
                style={{
                  left: cropPos.x,
                  top: cropPos.y,
                  width: cropSize,
                  height: cropSize,
                  boxShadow: "0 0 0 9999px rgba(0,0,0,0.45)",
                  cursor: reframing ? (isDragging ? "grabbing" : "grab") : "default",
                  border: "2px solid white",
                }}
                onMouseDown={handleMouseDown}
                aria-label={reframing ? "Drag to reposition crop" : "Crop preview area"}
              />
            </>
          )}
        </div>

        {/* Actions */}
        <div className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap" style={{ borderTop: "1px solid var(--color-ink-200)" }}>
          <button
            type="button"
            onClick={onDismissForever}
            className="text-xs underline"
            style={{ color: "var(--color-ink-600)" }}
          >
            Don&apos;t show again
          </button>
          <div className="flex gap-2">
            {reframing ? (
              <button
                type="button"
                onClick={() => setReframing(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                style={{ background: "var(--color-clay-700)" }}
              >
                Done reframing
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setReframing(true)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold"
                  style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
                >
                  Reframe
                </button>
                <button
                  type="button"
                  onClick={onConfirm}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                  style={{ background: "var(--color-clay-700)" }}
                >
                  Looks good
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
