/**
 * زر 📏 جنب خانة الكمية: حاسبة مساحة للفرش والدهان والأطوال.
 * يقيس الفني بتطبيق «المقياس» في الآيفون أو متر ليزر، ويكتب الأرقام هنا.
 * النتيجة تنكتب في الكمية مقرّبة لأعلى (الكمية رقم صحيح).
 */
import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Props {
  onApply: (quantity: number) => void;
}

export function MeasureButton({ onApply }: Props) {
  const [open, setOpen] = useState(false);
  const apply = (value: number) => {
    if (!(value > 0)) return;
    onApply(Math.max(1, Math.ceil(value)));
    setOpen(false);
  };
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-10 shrink-0 rounded-lg px-3 text-sm"
        title="حاسبة المساحة أو الطول"
      >
        📏 قياس
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle>حاسبة الكمية</DialogTitle>
          </DialogHeader>
          <MeasureGuide />
          <Calculator onApply={apply} />
        </DialogContent>
      </Dialog>
    </>
  );
}


/* ---------- شرح تطبيق «المقياس» بالرسوم ---------- */
const Phone = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 100 160" className="w-full h-auto" aria-hidden="true" style={{ transform: "none" }}>
    <rect x="4" y="2" width="92" height="156" rx="14" fill="#111" />
    <rect x="9" y="12" width="82" height="136" rx="6" fill="#cfd8d3" />
    {children}
  </svg>
);
const STEPS: { title: string; text: string; art: React.ReactNode }[] = [
  {
    title: "افتح «المقياس»",
    text: "اسحب الشاشة لتحت واكتب «مقياس»، وحرّك الجوال ببطء ثواني.",
    art: (
      <Phone>
        <rect x="30" y="50" width="40" height="40" rx="10" fill="#1c1c1e" />
        <rect x="38" y="66" width="24" height="6" rx="1" fill="#f2c94c" />
        <g stroke="#1c1c1e" strokeWidth="1.2">{[42, 47, 52, 57].map((x) => <line key={x} x1={x} y1="66" x2={x} y2="69" />)}</g>
      </Phone>
    ),
  },
  {
    title: "وجّه على الفرش",
    text: "من متر أو مترين. لو ظهر مربع أصفر حول المكان اضغط ➕.",
    art: (
      <Phone>
        <polygon points="20,110 80,110 70,62 30,62" fill="#7b2f2f" opacity=".85" />
        <polygon points="20,110 80,110 70,62 30,62" fill="none" stroke="#f2c94c" strokeWidth="2.5" />
        <circle cx="50" cy="134" r="8" fill="#fff" />
        <text style={{ direction: "ltr" }} x="50" y="137.5" textAnchor="middle" fontSize="11" fill="#111">+</text>
      </Phone>
    ),
  },
  {
    title: "اقرأ المساحة",
    text: "يطلع الطول والعرض والمساحة. اضغط الرقم ثم «نسخ».",
    art: (
      <Phone>
        <polygon points="20,110 80,110 70,62 30,62" fill="#7b2f2f" opacity=".85" />
        <polygon points="20,110 80,110 70,62 30,62" fill="none" stroke="#fff" strokeWidth="1.5" />
        <rect x="30" y="78" width="40" height="14" rx="7" fill="#fff" />
        <text style={{ direction: "ltr" }} x="50" y="88" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#111">24.6 m²</text>
        <rect x="38" y="114" width="24" height="9" rx="4.5" fill="#fff" />
        <text style={{ direction: "ltr" }} x="50" y="120.5" textAnchor="middle" fontSize="5.5" fill="#111">6.1 m</text>
      </Phone>
    ),
  },
  {
    title: "ما رسم مربع؟",
    text: "حط ➕ على زاوية وامشِ للزاوية الثانية ➕ (الطول)، وكذا العرض، واكتبهم تحت.",
    art: (
      <Phone>
        <rect x="14" y="60" width="72" height="56" fill="#e9e2d0" />
        <line x1="20" y1="104" x2="80" y2="104" stroke="#fff" strokeWidth="2" />
        <circle cx="20" cy="104" r="3" fill="#fff" /><circle cx="80" cy="104" r="3" fill="#fff" />
        <rect x="38" y="92" width="24" height="9" rx="4.5" fill="#fff" />
        <text style={{ direction: "ltr" }} x="50" y="98.5" textAnchor="middle" fontSize="5.5" fill="#111">4.20 m</text>
        <circle cx="50" cy="134" r="8" fill="#fff" />
        <text style={{ direction: "ltr" }} x="50" y="137.5" textAnchor="middle" fontSize="11" fill="#111">+</text>
      </Phone>
    ),
  },
];
function MeasureGuide() {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-gray-200">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 text-sm font-semibold"
      >
        <span>📱 طريقة القياس بتطبيق «المقياس» في الآيفون</span>
        <span>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-3 pb-3">
          {STEPS.map((step, i) => (
            <div key={step.title} className="text-center">
              <div className="mx-auto w-20">{step.art}</div>
              <div className="mt-1 text-xs font-bold">{i + 1}. {step.title}</div>
              <div className="text-[11px] leading-snug text-gray-600">{step.text}</div>
            </div>
          ))}
          <div className="col-span-2 sm:col-span-4 rounded-lg bg-gray-50 p-2 text-[11px] text-gray-600">
            المساحة الجاهزة: الصقها في خانة الكمية مباشرة. أكثر من جزء أو جدران فيها أبواب: اكتب الأرقام في الحاسبة تحت.
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- الحاسبة ---------- */
type Row = { label: string; a: string; b: string };
function Calculator({ onApply }: { onApply: (v: number) => void }) {
  const [kind, setKind] = useState<"floor" | "wall" | "length">("floor");
  const [rows, setRows] = useState<Row[]>([{ label: "", a: "", b: "" }]);
  const [openings, setOpenings] = useState<Row[]>([]);
  const n = (v: string) => parseFloat(v.replace(",", ".")) || 0;

  const gross =
    kind === "length"
      ? rows.reduce((s, r) => s + n(r.a), 0)
      : rows.reduce((s, r) => s + n(r.a) * n(r.b), 0);
  const minus = kind === "wall" ? openings.reduce((s, r) => s + n(r.a) * n(r.b) * (n(r.label) || 1), 0) : 0;
  const total = Math.max(0, gross - minus);

  const labels =
    kind === "floor"
      ? ["الطول (م)", "العرض (م)"]
      : kind === "wall"
        ? ["طول الجدار أو المحيط (م)", "الارتفاع (م)"]
        : ["الطول (م)", ""];

  const setRow = (list: Row[], set: (r: Row[]) => void, i: number, key: keyof Row, v: string) => {
    const next = [...list];
    next[i] = { ...next[i], [key]: v };
    set(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {([["floor", "فرش / أرضية"], ["wall", "دهان جدران"], ["length", "طول"]] as const).map(([k, l]) => (
          <Button key={k} type="button" variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)} className="flex-1 text-sm">
            {l}
          </Button>
        ))}
      </div>

      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
          <Input value={r.label} onChange={(e) => setRow(rows, setRows, i, "label", e.target.value)} placeholder={`جزء ${i + 1}`} className="h-10" />
          <Input inputMode="decimal" value={r.a} onChange={(e) => setRow(rows, setRows, i, "a", e.target.value)} placeholder={labels[0]} className="h-10" />
          {kind !== "length" ? (
            <Input inputMode="decimal" value={r.b} onChange={(e) => setRow(rows, setRows, i, "b", e.target.value)} placeholder={labels[1]} className="h-10" />
          ) : (
            <span />
          )}
          <Button type="button" variant="ghost" onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : rows)} className="h-10 px-2">✕</Button>
        </div>
      ))}
      <Button type="button" variant="outline" onClick={() => setRows([...rows, { label: "", a: "", b: "" }])} className="w-full">
        + إضافة جزء
      </Button>

      {kind === "wall" && (
        <div className="space-y-2 rounded-xl bg-gray-50 p-2">
          <div className="text-sm font-semibold">ينقص منها: أبواب ونوافذ</div>
          {openings.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
              <Input inputMode="numeric" value={r.label} onChange={(e) => setRow(openings, setOpenings, i, "label", e.target.value)} placeholder="العدد" className="h-10" />
              <Input inputMode="decimal" value={r.a} onChange={(e) => setRow(openings, setOpenings, i, "a", e.target.value)} placeholder="العرض (م)" className="h-10" />
              <Input inputMode="decimal" value={r.b} onChange={(e) => setRow(openings, setOpenings, i, "b", e.target.value)} placeholder="الارتفاع (م)" className="h-10" />
              <Button type="button" variant="ghost" onClick={() => setOpenings(openings.filter((_, j) => j !== i))} className="h-10 px-2">✕</Button>
            </div>
          ))}
          <Button type="button" variant="outline" onClick={() => setOpenings([...openings, { label: "1", a: "1", b: "2.2" }])} className="w-full text-sm">
            + باب أو نافذة
          </Button>
        </div>
      )}

      <div className="rounded-xl bg-emerald-50 p-3 text-center">
        <div className="text-sm text-emerald-800">المجموع</div>
        <div className="text-3xl font-extrabold text-emerald-900">
          {total.toFixed(2)} {kind === "length" ? "م" : "م²"}
        </div>
        {minus > 0 && <div className="text-xs text-emerald-800">بعد خصم {minus.toFixed(2)} م² فتحات</div>}
        <Button type="button" onClick={() => onApply(total)} disabled={!(total > 0)} className="mt-2 w-full">
          اعتماد ({Math.max(1, Math.ceil(total))}) في الكمية
        </Button>
      </div>
    </div>
  );
}

export default MeasureButton;
