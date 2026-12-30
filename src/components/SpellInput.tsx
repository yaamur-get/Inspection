/**
 * خانة كتابة حرة مع تصحيح إملائي مجاني:
 * - تصحيح لوحة المفاتيح (الآيفون/المتصفح) مفعّل.
 * - يشيك تلقائياً لما يطلع الفني من الخانة، أو بزر «✨ صحّح»، ويعرض التصحيح قبل اعتماده.
 */
import React, { useRef, useState } from "react";
import { Input } from "@/components/ui/input";

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

export function SpellInput({ value, onChange, placeholder, className }: Props) {
  const [checking, setChecking] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const lastChecked = useRef("");

  const check = async (auto = false) => {
    const text = value.trim();
    if (!text) return;
    if (auto && (text === lastChecked.current || text.length < 4)) return;
    lastChecked.current = text;
    setChecking(true);
    setNote("");
    setSuggestion(null);
    try {
      const res = await fetch("/api/spellcheck", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = (await res.json()) as { corrected?: string; error?: string };
      if (!res.ok || !data.corrected) throw new Error(data.error || "تعذر التصحيح");
      if (data.corrected === text) setNote(auto ? "" : "✓ ما فيه أخطاء واضحة");
      else setSuggestion(data.corrected);
    } catch {
      if (!auto) setNote("تعذر التصحيح الحين، جرّب بعد شوي");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <Input
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setSuggestion(null);
            setNote("");
          }}
          onBlur={() => check(true)}
          placeholder={placeholder}
          className={className || "rounded-xl"}
          spellCheck
          autoCorrect="on"
          autoCapitalize="sentences"
          lang="ar"
          dir="rtl"
        />
        <button
          type="button"
          onClick={() => check(false)}
          disabled={checking || !value.trim()}
          className="shrink-0 rounded-lg border px-3 text-sm disabled:opacity-40"
          title="تصحيح إملائي"
        >
          {checking ? "…" : "✨ صحّح"}
        </button>
      </div>
      {suggestion && (
        <div className="rounded-lg bg-emerald-50 p-2 text-sm">
          <div className="text-xs text-emerald-800">التصحيح المقترح:</div>
          <div className="font-semibold text-emerald-900">{suggestion}</div>
          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onChange(suggestion);
                lastChecked.current = suggestion;
                setSuggestion(null);
                setNote("✓ تم التصحيح");
              }}
              className="rounded-md bg-emerald-700 px-3 py-1 text-xs text-white"
            >
              اعتماد التصحيح
            </button>
            <button type="button" onClick={() => setSuggestion(null)} className="rounded-md border px-3 py-1 text-xs">
              تجاهل
            </button>
          </div>
        </div>
      )}
      {note && <div className="text-xs text-gray-500">{note}</div>}
    </div>
  );
}

/** خيار «✏️ اكتب بنفسك» تحت أي قائمة اختيار */
export function CustomTextToggle({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(!!value);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-yaamur-primary underline">
        ✏️ {label}
      </button>
    );
  }
  return (
    <div className="space-y-1 rounded-lg border border-dashed p-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold">✏️ {label}</span>
        <button
          type="button"
          onClick={() => {
            onChange("");
            setOpen(false);
          }}
          className="text-red-600"
        >
          إلغاء
        </button>
      </div>
      <SpellInput value={value} onChange={onChange} placeholder={placeholder} className="h-10 rounded-lg text-sm" />
    </div>
  );
}

export default SpellInput;
