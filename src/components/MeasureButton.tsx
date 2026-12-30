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
          <p className="text-xs text-gray-500">
            قِس بتطبيق «المقياس» في الآيفون أو بمتر ليزر، واكتب الأرقام هنا.
          </p>
          <Calculator onApply={apply} />
        </DialogContent>
      </Dialog>
    </>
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
