// وظيفة الذكاء الاصطناعي لبرنامج المعاينة (Gemini - الخطة المجانية)
// المفتاح محفوظ في أسرار Supabase باسم GEMINI_API_KEY ولا يظهر في الكود.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest", "gemini-4-hydrogen"];

const BASE = `أنت مساعد لفنيي صيانة المساجد في جمعية يعمر بالسعودية.
الفني يكتب بند صيانة في تقرير معاينة رسمي. اكتب بالعربية الفصحى المختصرة المستخدمة في تقارير الصيانة
(مثل: "توريد وتركيب مغاسل جديدة"، "بسبب تسرب المياه"، "دهان الجدران بسبب الرطوبة").
صحّح الأخطاء الإملائية. لا تضف معلومات أو أرقام أو مقاسات ما ذكرها الفني. لا تستخدم علامات تنسيق أو نجوم أو تشكيل.`;

function prompt(mode: string, text: string, field: string) {
  const f = field ? `\nالخانة: ${field}` : "";
  if (mode === "suggest")
    return `${BASE}${f}\nاكتب 3 صياغات مختلفة ومختصرة لنفس المعنى، كل صياغة في سطر، بدون ترقيم أو شرح.\nنص الفني: ${text}`;
  if (mode === "summarize")
    return `${BASE}${f}\nلخّص النص التالي في جملة واحدة قصيرة مناسبة للتقرير. أرجع الجملة فقط.\nنص الفني: ${text}`;
  return `${BASE}${f}\nأعد صياغة النص التالي بجملة رسمية واضحة ومختصرة مناسبة للتقرير. أرجع الجملة فقط.\nنص الفني: ${text}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    // لازم يكون مستخدم مسجل دخول في البرنامج
    const auth = req.headers.get("Authorization") || "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: u } = await sb.auth.getUser();
    if (!u?.user) return json({ error: "سجّل دخول أولاً" }, 401);

    const key = Deno.env.get("GEMINI_API_KEY");
    if (!key) return json({ error: "مفتاح الذكاء غير محفوظ" }, 500);

    const { mode = "improve", text = "", field = "" } = await req.json();
    const t = String(text).trim().slice(0, 1500);
    if (!t) return json({ error: "اكتب نص أول" }, 400);

    let lastErr = "";
    const call = (model: string, thinking: boolean) => {
      const gc: Record<string, unknown> = { temperature: mode === "suggest" ? 0.8 : 0.3, maxOutputTokens: 2048 };
      if (thinking) gc.thinkingConfig = model.startsWith("gemini-2") ? { thinkingBudget: 0 } : { thinkingLevel: "low" };
      return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt(mode, t, String(field).slice(0, 100)) }] }],
          generationConfig: gc,
        }),
      });
    };
    for (const model of MODELS) {
      const t0 = Date.now();
      let r: Response;
      try {
        r = await call(model, true);
        if (r.status === 400) r = await call(model, false);
      } catch (e) {
        console.log("ai-write", model, "timeout/err", Date.now() - t0, String(e));
        lastErr = `${model}:timeout`;
        continue;
      }
      console.log("ai-write", model, r.status, Date.now() - t0);
      if (r.status === 429) return json({ error: "الذكاء مشغول، جرّب بعد دقيقة" }, 429);
      if (!r.ok) { lastErr = `${model}:${r.status}`; console.log((await r.text()).slice(0, 300)); continue; }
      const d = await r.json();
      const out = (d?.candidates?.[0]?.content?.parts || []).filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text || "").join("").trim();
      if (!out) { lastErr = `${model}:empty`; continue; }
      const clean = (s: string) => s.replace(/[*#`"]/g, "").replace(/^\s*(\d+[.)-]|[-•])\s*/, "").replace(/[\u064B-\u0652]/g, "").trim();
      const results = mode === "suggest"
        ? out.split("\n").map(clean).filter(Boolean).slice(0, 3)
        : [clean(out.split("\n").find((l: string) => l.trim()) || out)];
      return json({ results, model });
    }
    return json({ error: "تعذر الاتصال بالذكاء", detail: lastErr }, 502);
  } catch (e) {
    return json({ error: "خطأ", detail: String(e) }, 500);
  }
});
