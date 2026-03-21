"use client";

import { useState } from "react";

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

function TemplateRow({ template, onRenamed, onDeleted }: {
  template: ListingTemplate;
  onRenamed: (id: string, name: string) => void;
  onDeleted: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState(template.name);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function handleRename() {
    const trimmed = nameValue.trim();
    if (!trimmed || trimmed === template.name) { setEditing(false); return; }
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/templates/${template.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error ?? "Failed to rename.");
        return;
      }
      onRenamed(template.id, trimmed);
      setEditing(false);
    } catch {
      setError("Network error.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Delete template "${template.name}"?`)) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/templates/${template.id}`, { method: "DELETE" });
      if (res.ok) {
        onDeleted(template.id);
      } else {
        setError("Failed to delete.");
        setDeleting(false);
      }
    } catch {
      setError("Network error.");
      setDeleting(false);
    }
  }

  return (
    <div
      className="flex items-center gap-3 p-4 rounded-xl"
      style={{ background: "white", border: "1px solid var(--color-ink-200)" }}
    >
      <div className="flex-1 min-w-0">
        {editing ? (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleRename();
                if (e.key === "Escape") { setEditing(false); setNameValue(template.name); }
              }}
              className="flex-1 px-3 py-1.5 rounded-lg text-sm outline-none focus:ring-2"
              style={{ border: "1px solid var(--color-ink-200)" }}
              autoFocus
              maxLength={100}
            />
            <button
              type="button"
              onClick={handleRename}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white"
              style={{ background: "var(--color-clay-700)" }}
            >
              {saving ? "…" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => { setEditing(false); setNameValue(template.name); }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium"
              style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <p className="font-medium text-sm truncate" style={{ color: "var(--color-ink-900)" }}>
            {template.name}
          </p>
        )}
        <div className="flex gap-3 mt-1 flex-wrap">
          {template.price != null && (
            <span className="text-xs" style={{ color: "var(--color-ink-600)" }}>${template.price.toFixed(2)}</span>
          )}
          {template.tags.length > 0 && (
            <span className="text-xs" style={{ color: "var(--color-ink-600)" }}>{template.tags.length} tag{template.tags.length !== 1 ? "s" : ""}</span>
          )}
        </div>
        {error && <p className="text-xs mt-1" style={{ color: "var(--color-error)" }}>{error}</p>}
      </div>
      <div className="flex gap-2 flex-shrink-0">
        <button
          type="button"
          onClick={() => setEditing(true)}
          disabled={editing || deleting}
          className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
          style={{ background: "var(--color-ink-200)", color: "var(--color-ink-900)" }}
          aria-label={`Rename template ${template.name}`}
        >
          Rename
        </button>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
          style={{ background: "#FFEBEE", color: "var(--color-error)" }}
          aria-label={`Delete template ${template.name}`}
        >
          {deleting ? "…" : "Delete"}
        </button>
      </div>
    </div>
  );
}

export default function TemplatesClient({ initialTemplates }: { initialTemplates: ListingTemplate[] }) {
  const [templates, setTemplates] = useState(initialTemplates);

  function handleRenamed(id: string, name: string) {
    setTemplates((prev) => prev.map((t) => t.id === id ? { ...t, name } : t));
  }

  function handleDeleted(id: string) {
    setTemplates((prev) => prev.filter((t) => t.id !== id));
  }

  return (
    <div className="space-y-4">
      {templates.length === 0 ? (
        <div className="text-center py-16 space-y-2">
          <p className="text-4xl" aria-hidden="true">📋</p>
          <p className="font-semibold" style={{ color: "var(--color-ink-900)" }}>No templates yet</p>
          <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
            After publishing your first listing, use "Save as Template" on the publish form to save your settings.
          </p>
        </div>
      ) : (
        <ul className="space-y-3" role="list">
          {templates.map((t) => (
            <li key={t.id} role="listitem">
              <TemplateRow template={t} onRenamed={handleRenamed} onDeleted={handleDeleted} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
