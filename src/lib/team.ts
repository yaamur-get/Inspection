/**
 * الفرق: الفنيين (yaamur) و مدارة (madara).
 * المسجد وبيانات التقرير مشتركة، والملاحظات لكل فريق لحاله (محمية في قاعدة البيانات).
 * المدير يشوف الفريقين ويتنقل بينهم بتبويبات.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type Team = "yaamur" | "madara";
export const TEAM_LABEL: Record<Team, string> = { yaamur: "الفني", madara: "مدارة" };
export const TEAMS: Team[] = ["yaamur", "madara"];

const cache = new Map<string, Team>();

export async function fetchMyTeam(userId: string): Promise<Team> {
  const hit = cache.get(userId);
  if (hit) return hit;
  try {
    const { data } = await supabase.from("profiles").select("team" as never).eq("id", userId).single();
    const t: Team = (data as { team?: string } | null)?.team === "madara" ? "madara" : "yaamur";
    cache.set(userId, t);
    return t;
  } catch {
    return "yaamur";
  }
}

export function useMyTeam(userId?: string | null): Team | null {
  const [team, setTeam] = useState<Team | null>(userId ? cache.get(userId) ?? null : null);
  useEffect(() => {
    if (!userId) { setTeam(null); return; }
    let alive = true;
    fetchMyTeam(userId).then((t) => alive && setTeam(t));
    return () => { alive = false; };
  }, [userId]);
  return team;
}

/** حالة التقرير لفريق معيّن */
export function teamStatus(report: { status?: string | null; madara_status?: string | null } | null | undefined, team: Team): string {
  if (!report) return "draft";
  return team === "madara" ? report.madara_status || "draft" : report.status || "draft";
}

/** اسم حقل الحالة ووقت الاكتمال حسب الفريق */
export function teamStatusFields(team: Team) {
  return team === "madara"
    ? { status: "madara_status", completedAt: "madara_completed_at" }
    : { status: "status", completedAt: "completed_at" };
}
