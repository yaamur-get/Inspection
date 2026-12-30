/**
 * تصحيح إملائي مجاني (بدون أي تكلفة):
 * 1) قاموس البرنامج نفسه: كلمات البنود والمسببات والمواصفات المحفوظة
 *    (يصحح مثل: صيانه ← صيانة، مصلي ← مصلى، اناره ← إنارة).
 * 2) مصحح LanguageTool المجاني للعربية لباقي الكلمات.
 */
import type { NextApiRequest, NextApiResponse } from "next";
import { supabase } from "@/integrations/supabase/client";

type LTMatch = { offset: number; length: number; replacements: { value: string }[]; rule?: { issueType?: string } };

const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;
const norm = (w: string) =>
  w.replace(DIACRITICS, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const PREFIXES = ["وال", "بال", "لل", "فال", "كال", "ال", "و", "ب", "ل", "ف"];

type Vocab = { map: Map<string, string>; freq: Map<string, number>; pairs: Map<string, number> };
let vocabCache: (Vocab & { at: number }) | null = null;

/** المسافة بين كلمتين (عدد الحروف المختلفة/الناقصة/الزايدة) */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 9;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

async function vocab(): Promise<Vocab> {
  if (vocabCache && Date.now() - vocabCache.at < 10 * 60 * 1000) return vocabCache;
  const map = new Map<string, string>();
  const freq = new Map<string, number>();
  const pairs = new Map<string, number>(); // كلمتين ورا بعض (للسياق)
  const add = (text?: string | null) => {
    let prev = "";
    (text || "").split(/[^\u0600-\u06FF]+/).forEach((w) => {
      const clean = w.replace(DIACRITICS, "");
      if (clean.length < 2) return;
      const k = norm(clean);
      if (prev) pairs.set(prev + " " + k, (pairs.get(prev + " " + k) || 0) + 1);
      prev = k;
      if (clean.length < 3) return;
      if (!map.has(k)) map.set(k, clean);
      freq.set(k, (freq.get(k) || 0) + 1);
    });
  };
  const tables: [string, string][] = [
    ["sub_items", "name_ar"],
    ["main_items", "name_ar"],
    ["causes", "name_ar"],
    ["specs", "name"],
  ];
  await Promise.all(
    tables.map(async ([table, col]) => {
      const { data } = await supabase.from(table as never).select(col).limit(2000);
      ((data || []) as unknown as Record<string, string>[]).forEach((row) => add(row[col]));
    })
  );
  // كلمات شائعة في تقارير الصيانة
  ["مصلى", "صيانة", "إنارة", "دورة", "دورات", "المياه", "تسريب", "تهالك", "استبدال", "توريد", "تركيب", "الرجال", "النساء", "سجاد", "فرش", "مكيفات", "دهان", "جدران", "أسقف", "عازل", "خزان", "سخان", "مضخة", "كهرباء", "تمديدات", "واجهة", "مئذنة", "منبر", "محراب", "ساحة", "خارجية", "داخلية", "ضعيفة", "تالفة", "مكسورة", "متهالكة", "قديمة", "جديدة", "تسرب", "تسريب", "الرطوبة", "رطوبة", "تشققات", "صدأ", "انسداد", "تهريب", "أعطال", "عطل"].forEach(
    (w) => { map.set(norm(w), w); freq.set(norm(w), (freq.get(norm(w)) || 0) + 5); }
  );
  // عبارات شائعة في تقارير الصيانة (تعطي سياق للتصحيح)
  [
    "توريد وتركيب", "توريد وتركيب مغاسل", "توريد وتركيب خلاطات", "توريد سجاد جديد", "تسريب المياه", "تسرب المياه",
    "دورات المياه", "صيانة دورات المياه", "مصلى الرجال", "مصلى النساء", "دهان الجدران", "دهان الأسقف",
    "بسبب الرطوبة", "بسبب التسريب", "بسبب تهالك القديم", "استبدال الخلاطات", "صيانة الإنارة", "صيانة المكيفات",
  ].forEach(add);
  vocabCache = { at: Date.now(), map, freq, pairs };
  return vocabCache;
}

/** أقرب كلمة في القاموس بفرق حرف واحد (مثل: توريب ← توريد).
 *  لو فيه أكثر من احتمال: نختار اللي تجي عادة مع الكلمة اللي قبلها أو بعدها (مثل «تسريب المياه») */
function nearest(word: string, v: Vocab, prev = "", next = ""): string | null {
  const k = norm(word);
  if (k.length < 4) return null;
  const cands: { orig: string; ctx: number; f: number }[] = [];
  v.map.forEach((orig, key) => {
    if (distance(k, key) !== 1) return;
    const ctx = (prev ? v.pairs.get(prev + " " + key) || 0 : 0) + (next ? v.pairs.get(key + " " + next) || 0 : 0);
    cands.push({ orig, ctx, f: v.freq.get(key) || 1 });
  });
  if (!cands.length) return null;
  cands.sort((a, b) => b.ctx - a.ctx || b.f - a.f);
  const [a, b] = cands;
  if (!b) return a.orig;                                   // احتمال واحد
  if (a.ctx > b.ctx) return a.orig;                         // السياق يرجّح
  if (a.ctx === 0 && a.f >= 3 * b.f) return a.orig;         // كلمة أشهر بكثير
  return null;                                              // غير واضح ← ما نغيّر
}

/** يصحح الكلمة من قاموس البرنامج:
 *  1) نفس الكلمة بفرق ة/ه أو ى/ي أو الهمزات
 *  2) لو الكلمة مو موجودة: أقرب كلمة بفرق حرف واحد (توريب ← توريد) */
function fixWord(word: string, v: Vocab, prev = "", next = ""): string {
  const map = v.map;
  if (!/[\u0600-\u06FF]/.test(word)) return word;
  const direct = map.get(norm(word));
  if (direct) return direct;
  for (const p of PREFIXES) {
    if (word.startsWith(p) && word.length - p.length >= 3) {
      const hit = map.get(norm(word.slice(p.length)));
      if (hit) return p + hit;
    }
  }
  const near = nearest(word, v, prev, next);
  if (near) return near;
  for (const p of PREFIXES) {
    if (word.startsWith(p) && word.length - p.length >= 4) {
      const n2 = nearest(word.slice(p.length), v, prev, next);
      if (n2) return p + n2;
    }
  }
  return word;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const text = String((req.body && req.body.text) || "").slice(0, 2000);
  if (!text.trim()) return res.status(400).json({ error: "النص فاضي" });

  // 1) قاموس البرنامج
  let corrected = text;
  try {
    const v = await vocab();
    // نصحح كلمة كلمة مع السياق (الكلمة قبلها وبعدها)
    const parts = text.split(/([\u0600-\u06FF]+)/);
    const words = parts.map((p, i) => (i % 2 === 1 ? p : null));
    const normed = words.map((w) => (w ? norm(w.replace(DIACRITICS, "")) : ""));
    const prevOf = (i: number) => { for (let j = i - 2; j >= 1; j -= 2) if (normed[j]) return normed[j]; return ""; };
    const nextOf = (i: number) => { for (let j = i + 2; j < parts.length; j += 2) if (normed[j]) return normed[j]; return ""; };
    corrected = parts.map((p, i) => (i % 2 === 1 ? fixWord(p, v, prevOf(i), nextOf(i)) : p)).join("");
  } catch (e) {
    console.error("vocab failed", e);
  }

  // 2) LanguageTool (لو ما ردّ، نكتفي بالقاموس)
  try {
    const r = await fetch("https://api.languagetool.org/v2/check", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ text: corrected, language: "ar" }).toString(),
    });
    if (r.ok) {
      const data = (await r.json()) as { matches?: LTMatch[] };
      const matches = (data.matches || [])
        // الأخطاء الإملائية بس (مو اقتراحات القواعد/الأسلوب)
        .filter((m) => m.replacements && m.replacements.length > 0 && m.rule?.issueType === "misspelling")
        .sort((a, b) => b.offset - a.offset);
      let lastStart = Infinity;
      for (const m of matches) {
        if (m.offset + m.length > lastStart) continue;
        corrected = corrected.slice(0, m.offset) + m.replacements[0].value.replace(DIACRITICS, "") + corrected.slice(m.offset + m.length);
        lastStart = m.offset;
      }
    }
  } catch (e) {
    console.error("languagetool failed", e);
  }

  return res.status(200).json({ corrected });
}
