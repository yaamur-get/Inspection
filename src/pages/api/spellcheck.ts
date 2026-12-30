/**
 * تصحيح إملائي مجاني (بدون أي تكلفة):
 * 1) قاموس البرنامج نفسه: كلمات البنود والمسببات والمواصفات المحفوظة
 *    (يصحح مثل: صيانه ← صيانة، مصلي ← مصلى، اناره ← إنارة).
 * 2) مصحح LanguageTool المجاني للعربية لباقي الكلمات.
 */
import type { NextApiRequest, NextApiResponse } from "next";
import { supabase } from "@/integrations/supabase/client";

type LTMatch = { offset: number; length: number; replacements: { value: string }[] };

const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;
const norm = (w: string) =>
  w.replace(DIACRITICS, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const PREFIXES = ["وال", "بال", "لل", "فال", "كال", "ال", "و", "ب", "ل", "ف"];

let vocabCache: { at: number; map: Map<string, string> } | null = null;

async function vocab(): Promise<Map<string, string>> {
  if (vocabCache && Date.now() - vocabCache.at < 10 * 60 * 1000) return vocabCache.map;
  const map = new Map<string, string>();
  const add = (text?: string | null) =>
    (text || "").split(/[^\u0600-\u06FF]+/).forEach((w) => {
      const clean = w.replace(DIACRITICS, "");
      if (clean.length >= 3 && !map.has(norm(clean))) map.set(norm(clean), clean);
    });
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
  ["مصلى", "صيانة", "إنارة", "دورة", "دورات", "المياه", "تسريب", "تهالك", "استبدال", "توريد", "تركيب", "الرجال", "النساء", "سجاد", "فرش", "مكيفات", "دهان", "جدران", "أسقف", "عازل", "خزان", "سخان", "مضخة", "كهرباء", "تمديدات", "واجهة", "مئذنة", "منبر", "محراب", "ساحة", "خارجية", "داخلية", "ضعيفة", "تالفة", "مكسورة", "متهالكة", "قديمة", "جديدة"].forEach(
    (w) => map.set(norm(w), w)
  );
  vocabCache = { at: Date.now(), map };
  return map;
}

/** يصحح الكلمة من قاموس البرنامج (نفس الكلمة بفرق ة/ه أو ى/ي أو الهمزات) */
function fixWord(word: string, map: Map<string, string>): string {
  if (!/[\u0600-\u06FF]/.test(word)) return word;
  const direct = map.get(norm(word));
  if (direct) return direct;
  for (const p of PREFIXES) {
    if (word.startsWith(p) && word.length - p.length >= 3) {
      const hit = map.get(norm(word.slice(p.length)));
      if (hit) return p + hit;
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
    const map = await vocab();
    corrected = text.replace(/[\u0600-\u06FF]+/g, (w) => fixWord(w, map));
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
        .filter((m) => m.replacements && m.replacements.length > 0)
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
