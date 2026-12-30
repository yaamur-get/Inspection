/**
 * خانة كتابة حرة مع مساعد ذكاء اصطناعي (Gemini المجاني عبر وظيفة ai-write في Supabase):
 * - ✨ حسّن الصياغة: جملة رسمية للتقرير
 * - 💡 اقتراحات: 3 صياغات يختار منها
 * - ✂️ لخّص: سطر واحد مختصر
 * ما يتغير النص إلا إذا ضغط الفني على الاقتراح.
 */
import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

type Mode = "improve" | "suggest" | "summarize";
const MODES: { mode: Mode; label: string }[] = [
  { mode: "improve", label: "✨ حسّن الصياغة" },
  { mode: "suggest", label: "💡 اقتراحات" },
  { mode: "summarize", label: "✂️ لخّص" },
];

export function SpellInput({ value, onChange, placeholder, className }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Mode | null>(null);
  const [results, setResults] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const run = async (mode: Mode) => {
    const text = value.trim();
    if (!text) { setNote("اكتب شي أول"); return; }
    setBusy(mode); setNote(""); setResults([]);
    try {
      const { data, error } = await supabase.functions.invoke("ai-write", {
        body: { mode, text, field: placeholder || "" },
      });
      if (error) {
        let msg = "تعذر الاتصال بالذكاء، جرّب بعد شوي";
        try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* */ }
        throw new Error(msg);
      }
      const list = ((data as { results?: string[] })?.results || []).filter((r) => r && r !== text);
      if (!list.length) setNote("✓ النص مناسب كذا");
      else setResults(list);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <Input
          value={value}
          onChange={(e) => { onChange(e.target.value); setResults([]); setNote(""); }}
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
          onClick={() => setOpen((o) => !o)}
          disabled={!value.trim()}
          className={`shrink-0 rounded-lg border px-3 text-sm disabled:opacity-40 ${open ? "border-violet-400 bg-violet-50 text-violet-800" : ""}`}
          title="مساعد الذكاء الاصطناعي"
        >
          ✨ ذكاء
        </button>
      </div>
      {open && value.trim() && (
        <div className="flex flex-wrap gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.mode}
              type="button"
              onClick={() => run(m.mode)}
              disabled={!!busy}
              className="rounded-full border border-violet-200 bg-white px-3 py-1 text-xs text-violet-800 disabled:opacity-50"
            >
              {busy === m.mode ? "… جاري" : m.label}
            </button>
          ))}
        </div>
      )}
      {results.length > 0 && (
        <div className="space-y-1 rounded-lg bg-violet-50 p-2 text-sm">
          <div className="text-xs text-violet-800">اضغط على الصياغة اللي تبيها:</div>
          {results.map((r, i) => (
            <button
              key={i}
              type="button"
              onClick={() => { onChange(r); setResults([]); setOpen(false); setNote("✓ تم الاعتماد"); }}
              className="block w-full rounded-md border border-violet-200 bg-white px-2 py-1.5 text-right font-medium text-violet-950 hover:bg-violet-100"
            >
              {r}
            </button>
          ))}
          <button type="button" onClick={() => setResults([])} className="text-xs text-gray-500 underline">
            تجاهل
          </button>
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
