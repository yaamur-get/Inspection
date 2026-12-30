/**
 * زر 📏 جنب خانة الكمية: قياس بالكاميرا (AR) أو حاسبة مساحة.
 * - الكاميرا: WebXR (يشتغل في Chrome على أجهزة أندرويد الداعمة لـ ARCore).
 * - الحاسبة: تشتغل على كل الأجهزة (مع متر ليزر أو تطبيق «المقياس» في الآيفون).
 * النتيجة تنكتب في الكمية مقرّبة لأعلى (الكمية رقم صحيح).
 */
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Vec = { x: number; y: number; z: number };
type Mode = "area" | "dist";

/* ---------- حسابات ---------- */
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: Vec) => Math.hypot(a.x, a.y, a.z);
/** مساحة مضلع مستوٍ في الفراغ (طريقة Newell) — تصلح للأرض والجدار */
const polygonArea = (pts: Vec[]) => {
  if (pts.length < 3) return 0;
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  return Math.hypot(nx, ny, nz) / 2;
};
const pathLength = (pts: Vec[]) =>
  pts.slice(1).reduce((s, p, i) => s + len(sub(p, pts[i])), 0);

/* ---------- أنواع WebXR المختصرة ---------- */
type XRPose = { transform: { position: { x: number; y: number; z: number } } };
type XRHit = { getPose: (space: unknown) => XRPose | undefined };
type XRFrameLike = { getHitTestResults: (src: unknown) => XRHit[] };
type XRSessionLike = {
  requestReferenceSpace: (t: string) => Promise<unknown>;
  requestHitTestSource: (o: { space: unknown }) => Promise<unknown>;
  requestAnimationFrame: (cb: (t: number, f: XRFrameLike) => void) => number;
  updateRenderState: (s: { baseLayer: unknown }) => void;
  renderState: { baseLayer: { framebuffer: WebGLFramebuffer | null } };
  addEventListener: (e: string, cb: () => void) => void;
  end: () => Promise<void>;
};
type XRSystemLike = {
  isSessionSupported: (m: string) => Promise<boolean>;
  requestSession: (m: string, o: unknown) => Promise<XRSessionLike>;
};
const getXR = () =>
  typeof navigator !== "undefined"
    ? (navigator as unknown as { xr?: XRSystemLike }).xr
    : undefined;

interface Props {
  onApply: (quantity: number) => void;
}

export function MeasureButton({ onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"camera" | "calc">("camera");
  const [arSupported, setArSupported] = useState<boolean | null>(null);

  useEffect(() => {
    if (!open) return;
    const xr = getXR();
    if (!xr) {
      setArSupported(false);
      setTab("calc");
      return;
    }
    xr.isSessionSupported("immersive-ar")
      .then((ok) => {
        setArSupported(ok);
        if (!ok) setTab("calc");
      })
      .catch(() => {
        setArSupported(false);
        setTab("calc");
      });
  }, [open]);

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
        title="قياس المساحة أو الطول"
      >
        📏 قياس
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle>قياس الكمية</DialogTitle>
          </DialogHeader>
          <div className="flex gap-2">
            <Button
              type="button"
              variant={tab === "camera" ? "default" : "outline"}
              onClick={() => setTab("camera")}
              className="flex-1"
            >
              📷 بالكاميرا
            </Button>
            <Button
              type="button"
              variant={tab === "calc" ? "default" : "outline"}
              onClick={() => setTab("calc")}
              className="flex-1"
            >
              🧮 حاسبة
            </Button>
          </div>
          {tab === "camera" ? (
            <CameraMeasure supported={arSupported} onApply={apply} onUseCalc={() => setTab("calc")} />
          ) : (
            <Calculator onApply={apply} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ---------- القياس بالكاميرا ---------- */
function CameraMeasure({
  supported,
  onApply,
  onUseCalc,
}: {
  supported: boolean | null;
  onApply: (v: number) => void;
  onUseCalc: () => void;
}) {
  const [mode, setMode] = useState<Mode>("area");
  const [active, setActive] = useState(false);
  const [points, setPoints] = useState<Vec[]>([]);
  const [hasHit, setHasHit] = useState(false);
  const [live, setLive] = useState<Vec | null>(null);
  const [error, setError] = useState("");
  const [mounted, setMounted] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<XRSessionLike | null>(null);
  const hitRef = useRef<Vec | null>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => () => {
    sessionRef.current?.end().catch(() => undefined);
  }, []);

  const result =
    mode === "area" ? polygonArea(points) : pathLength(points);

  const start = async () => {
    setError("");
    const xr = getXR();
    if (!xr || !overlayRef.current) return;
    try {
      const session = await xr.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["dom-overlay"],
        domOverlay: { root: overlayRef.current },
      });
      sessionRef.current = session;
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl", { xrCompatible: true } as WebGLContextAttributes) as WebGLRenderingContext;
      const XRWebGLLayerCtor = (window as unknown as { XRWebGLLayer: new (s: unknown, g: unknown) => unknown }).XRWebGLLayer;
      session.updateRenderState({ baseLayer: new XRWebGLLayerCtor(session, gl) });
      const refSpace = await session.requestReferenceSpace("local");
      const viewerSpace = await session.requestReferenceSpace("viewer");
      const hitSource = await session.requestHitTestSource({ space: viewerSpace });
      setPoints([]);
      setActive(true);
      session.addEventListener("end", () => {
        sessionRef.current = null;
        setActive(false);
        setHasHit(false);
        setLive(null);
      });
      const onFrame = (_t: number, frame: XRFrameLike) => {
        if (!sessionRef.current) return;
        session.requestAnimationFrame(onFrame);
        gl.bindFramebuffer(gl.FRAMEBUFFER, session.renderState.baseLayer.framebuffer);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const hits = frame.getHitTestResults(hitSource);
        const pose = hits[0]?.getPose(refSpace);
        if (pose) {
          const p = pose.transform.position;
          hitRef.current = { x: p.x, y: p.y, z: p.z };
          setHasHit(true);
          setLive({ x: p.x, y: p.y, z: p.z });
        } else {
          hitRef.current = null;
          setHasHit(false);
        }
      };
      session.requestAnimationFrame(onFrame);
    } catch (e) {
      console.error("AR start failed", e);
      setError("تعذر تشغيل الكاميرا للقياس. تأكد من السماح للكاميرا، أو استخدم الحاسبة.");
    }
  };

  const addPoint = () => {
    if (hitRef.current) setPoints((prev) => [...prev, hitRef.current as Vec]);
  };
  const finish = () => {
    sessionRef.current?.end().catch(() => undefined);
  };

  const liveSegment =
    active && live && points.length > 0 ? len(sub(live, points[points.length - 1])) : null;

  if (supported === null) {
    return <p className="text-sm text-gray-500">جاري التحقق من الجهاز…</p>;
  }

  return (
    <div className="space-y-3">
      {!supported ? (
        <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
          <p>
            جهازك أو متصفحك ما يدعم القياس بالكاميرا داخل البرنامج. يشتغل على جوالات أندرويد الحديثة في متصفح Chrome.
          </p>
          <p>
            في الآيفون: افتح تطبيق <b>«المقياس» (Measure)</b> اللي في الجوال، قِس الطول والعرض، واكتبهم في الحاسبة.
          </p>
          <Button type="button" onClick={onUseCalc} className="w-full">
            افتح الحاسبة
          </Button>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <Button type="button" variant={mode === "area" ? "default" : "outline"} onClick={() => { setMode("area"); setPoints([]); }} className="flex-1">
              مساحة (م²)
            </Button>
            <Button type="button" variant={mode === "dist" ? "default" : "outline"} onClick={() => { setMode("dist"); setPoints([]); }} className="flex-1">
              طول (م)
            </Button>
          </div>
          <p className="text-sm text-gray-600">
            حرّك الجوال ببطء على الأرض أو الجدار لين تصير العلامة خضراء، ووجّهها على كل زاوية واضغط «حط نقطة».
            {mode === "area" ? " للمساحة: حط نقطة على كل زاوية بالترتيب." : " للطول: نقطة البداية ثم النهاية."}
          </p>
          <Button type="button" onClick={start} className="w-full h-12">
            ابدأ القياس بالكاميرا
          </Button>
          {points.length > 0 && !active && (
            <div className="rounded-xl bg-emerald-50 p-3 text-center">
              <div className="text-sm text-emerald-800">{mode === "area" ? "المساحة" : "الطول"}</div>
              <div className="text-3xl font-extrabold text-emerald-900">
                {result.toFixed(2)} {mode === "area" ? "م²" : "م"}
              </div>
              <Button type="button" onClick={() => onApply(result)} className="mt-2 w-full" disabled={!(result > 0)}>
                اعتماد ({Math.max(1, Math.ceil(result))}) في الكمية
              </Button>
            </div>
          )}
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {mounted &&
        createPortal(
          <div
            ref={overlayRef}
            dir="rtl"
            style={{ pointerEvents: "auto", display: active ? "block" : "none", position: "fixed", inset: 0, zIndex: 9999 }}
          >
            <div style={{ position: "absolute", top: "50%", left: "50%", width: 36, height: 36, marginTop: -18, marginLeft: -18, borderRadius: "50%", border: `3px solid ${hasHit ? "#2ee59d" : "#ff5a5a"}`, boxShadow: "0 0 0 2px #0006" }}>
              <div style={{ position: "absolute", top: "50%", left: "50%", width: 6, height: 6, marginTop: -3, marginLeft: -3, borderRadius: "50%", background: hasHit ? "#2ee59d" : "#ff5a5a" }} />
            </div>
            <div style={{ position: "absolute", top: 16, left: 16, right: 16, background: "#000a", color: "#fff", borderRadius: 14, padding: "10px 14px", textAlign: "center", fontFamily: "inherit" }}>
              <div style={{ fontSize: 13, opacity: 0.85 }}>
                {hasHit ? `النقاط: ${points.length}` : "حرّك الجوال ببطء على السطح…"}
              </div>
              <div style={{ fontSize: 28, fontWeight: 800 }}>
                {mode === "area"
                  ? `${polygonArea(points).toFixed(2)} م²`
                  : `${pathLength(points).toFixed(2)} م`}
              </div>
              {liveSegment != null && (
                <div style={{ fontSize: 13, opacity: 0.85 }}>من آخر نقطة: {liveSegment.toFixed(2)} م</div>
              )}
            </div>
            <div style={{ position: "absolute", bottom: 24, left: 16, right: 16, display: "flex", gap: 10 }}>
              <button type="button" onClick={() => setPoints((p) => p.slice(0, -1))} style={btn("#ffffffdd", "#111")}>تراجع</button>
              <button type="button" onClick={addPoint} disabled={!hasHit} style={{ ...btn("#0e5a3e", "#fff"), flex: 2, opacity: hasHit ? 1 : 0.5 }}>حط نقطة</button>
              <button type="button" onClick={finish} style={btn("#ffffffdd", "#111")}>إنهاء</button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

const btn = (bg: string, color: string): React.CSSProperties => ({
  flex: 1,
  height: 56,
  borderRadius: 14,
  border: "none",
  background: bg,
  color,
  fontSize: 17,
  fontWeight: 700,
});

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
