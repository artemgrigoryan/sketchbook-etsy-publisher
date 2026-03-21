"use client";

import { useState, useEffect, useRef, useCallback } from "react";

interface TaxonomyNode {
  id: number;
  level: number;
  name: string;
  parent_id: number | null;
  children?: TaxonomyNode[];
}

interface FlatEntry {
  id: number;
  path: string;
  isLeaf: boolean;
}

function flattenTree(nodes: TaxonomyNode[], parentPath = ""): FlatEntry[] {
  const result: FlatEntry[] = [];
  for (const node of nodes) {
    const path = parentPath ? `${parentPath} > ${node.name}` : node.name;
    const isLeaf = !node.children || node.children.length === 0;
    result.push({ id: node.id, path, isLeaf });
    if (node.children && node.children.length > 0) {
      result.push(...flattenTree(node.children, path));
    }
  }
  return result;
}

interface TaxonomyPickerProps {
  value: string;
  onChange: (id: string) => void;
  onValidChange?: (valid: boolean) => void;
}

export function TaxonomyPicker({ value, onChange, onValidChange }: TaxonomyPickerProps) {
  const [leafNodes, setLeafNodes] = useState<FlatEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load taxonomy once
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/taxonomy");
        if (!res.ok) throw new Error(`${res.status}`);
        const data = await res.json();
        const flat = flattenTree(data.results ?? []);
        const leaves = flat.filter((n) => n.isLeaf);
        setLeafNodes(leaves);

        // Validate initial value
        const match = leaves.find((n) => String(n.id) === value);
        if (match) {
          setQuery(match.path);
          onValidChange?.(true);
        } else if (value) {
          onValidChange?.(false);
        }
      } catch {
        setFetchError("Could not load categories from Etsy.");
        onValidChange?.(true); // Don't block publish on API failure
      } finally {
        setLoading(false);
      }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = query.length >= 2
    ? leafNodes.filter((n) => n.path.toLowerCase().includes(query.toLowerCase())).slice(0, 20)
    : leafNodes.slice(0, 20);

  const selectedEntry = leafNodes.find((n) => String(n.id) === value);

  function handleSelect(entry: FlatEntry) {
    onChange(String(entry.id));
    setQuery(entry.path);
    setIsOpen(false);
    setActiveIndex(-1);
    onValidChange?.(true);
  }

  function handleBlur() {
    setTimeout(() => {
      setIsOpen(false);
      setActiveIndex(-1);
      // If query doesn't match selected entry, revert or mark invalid
      if (selectedEntry && query !== selectedEntry.path) {
        const match = leafNodes.find(
          (n) => n.path.toLowerCase() === query.toLowerCase()
        );
        if (match) {
          handleSelect(match);
        } else {
          // Revert to current valid selection
          setQuery(selectedEntry.path);
        }
      }
    }, 150);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0 && filtered[activeIndex]) {
        handleSelect(filtered[activeIndex]);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
      if (selectedEntry) setQuery(selectedEntry.path);
    }
  }

  if (loading) {
    return (
      <div
        className="w-full px-3 py-2 rounded-lg text-sm"
        style={{
          border: "1px solid var(--color-ink-200)",
          background: "var(--color-ink-50)",
          color: "var(--color-ink-600)",
        }}
        aria-busy="true"
      >
        Loading categories…
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="space-y-1">
        <p className="text-sm" style={{ color: "var(--color-error)" }}>
          {fetchError}
        </p>
        <p className="text-xs" style={{ color: "var(--color-ink-600)" }}>
          Default category (ID 2078: Art & Collectibles › Prints) will be used.
        </p>
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIsOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder="Search categories e.g. Prints, Watercolor…"
        className="w-full px-3 py-2 rounded-lg text-sm outline-none"
        style={{ border: "1px solid var(--color-ink-200)", background: "var(--color-ink-50)" }}
        aria-label="Select Etsy category"
        aria-autocomplete="list"
        aria-expanded={isOpen && filtered.length > 0}
        role="combobox"
        autoComplete="off"
      />
      {selectedEntry && (
        <p className="mt-1 text-xs" style={{ color: "var(--color-ink-600)" }}>
          Selected ID: {selectedEntry.id}
        </p>
      )}
      {isOpen && filtered.length > 0 && (
        <ul
          className="absolute z-20 w-full mt-1 rounded-lg shadow-lg overflow-y-auto max-h-60 text-sm"
          style={{ background: "white", border: "1px solid var(--color-ink-200)" }}
          role="listbox"
          aria-label="Category options"
        >
          {filtered.map((entry, i) => (
            <li
              key={entry.id}
              role="option"
              aria-selected={activeIndex === i}
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelect(entry);
              }}
              className="px-3 py-2 cursor-pointer"
              style={{
                background: activeIndex === i ? "var(--color-clay-100)" : undefined,
                borderBottom:
                  i < filtered.length - 1
                    ? "1px solid var(--color-ink-50)"
                    : undefined,
              }}
            >
              {entry.path}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
