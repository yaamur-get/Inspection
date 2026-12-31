import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { Report } from "@/types";

type ReportInsert = Database["public"]["Tables"]["reports"]["Insert"] & {
  map_photo_url?: string | null;
  rq_number?: string | null;
  report_type?: "general" | "linked";
};
type ReportUpdate = Database["public"]["Tables"]["reports"]["Update"] & {
  map_photo_url?: string | null;
  stamp_url?: string | null;
  completed_at?: string | null;
  rq_number?: string | null;
  report_type?: "general" | "linked";
};

type SupabaseLikeError = {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
  status?: number;
};

const shouldTraceReportFetch = (): boolean => {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("trace") === "1";
};

const logReportTrace = (step: string, payload?: unknown) => {
  if (!shouldTraceReportFetch()) return;
  if (payload === undefined) {
    console.info(`[ReportTrace] ${step}`);
    return;
  }
  console.info(`[ReportTrace] ${step}`, payload);
};

const toTraceError = (error: SupabaseLikeError | null) => {
  if (!error) return null;
  return {
    message: error.message,
    code: error.code,
    details: error.details,
    hint: error.hint,
    status: error.status,
  };
};

export const reportService = {
  async getAllReports(): Promise<Report[]> {
    const { data, error } = await supabase
      .from("reports")
      .select(`
        *,
        mosques (*)
      `)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching reports:", error);
      throw error;
    }
    return (data as Report[]) || [];
  },

  async getReportById(id: string): Promise<Report | null> {
    const start = Date.now();
    logReportTrace("getReportById:start", { reportId: id });

    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    logReportTrace("auth:session", {
      hasSession: !!sessionData?.session,
      userId: sessionData?.session?.user?.id ?? null,
      sessionError: toTraceError(sessionError as SupabaseLikeError),
    });

    const { data: report, error: reportError } = await supabase
      .from("reports")
      .select(`
        *,
        mosques (*)
      `)
      .eq("id", id)
      .single();

    logReportTrace("query:reports", {
      ok: !reportError,
      reportFound: !!report,
      error: toTraceError(reportError as SupabaseLikeError),
    });

    if (reportError) {
      console.error("Error fetching report:", reportError);
      throw reportError;
    }

    const { data: issues, error: issuesError } = await supabase
      .from("report_issues")
      .select(`
        *,
        main_items (*)
      `)
      .eq("report_id", id);

    logReportTrace("query:report_issues", {
      ok: !issuesError,
      issuesCount: issues?.length ?? 0,
      error: toTraceError(issuesError as SupabaseLikeError),
    });

    if (issuesError) {
      console.error("Error fetching issues:", issuesError);
      throw issuesError;
    }

    const enrichedIssues = await Promise.all(
      (issues || []).map(async (issue) => {
        const [itemsData, photosData] = await Promise.all([
          supabase
            .from("issue_items")
            .select(`
              *,
              sub_items (*),
              causes (*),
              specs (*),
              inclusions:issue_item_inclusions (
                *,
                sub_items (*)
              )
            `)
            .eq("issue_id", issue.id),
          supabase
            .from("issue_photos")
            .select("*")
            .eq("issue_id", issue.id)
        ]);

        // صور «بعد التنفيذ» تنفصل عن صور «قبل» عشان باقي الشاشات تشتغل مثل ما هي
        const allPhotos = (photosData.data || []) as Array<{ phase?: string | null }>;
        return {
          ...issue,
          issue_items: itemsData.data || [],
          issue_photos: allPhotos.filter(
            (photo) => photo.phase !== "after" && photo.phase !== "during"
          ),
          issue_after_photos: allPhotos.filter((photo) => photo.phase === "after"),
          issue_during_photos: allPhotos.filter((photo) => photo.phase === "during"),
        };
      })
    );

    logReportTrace("getReportById:done", {
      durationMs: Date.now() - start,
      reportId: id,
      enrichedIssuesCount: enrichedIssues.length,
    });

    return {
      ...report,
      report_issues: enrichedIssues
    } as Report;
  },

  async createReport(report: ReportInsert): Promise<Report> {
    const { data, error } = await supabase
      .from("reports")
      .insert([report])
      .select()
      .single();

    if (error) {
      console.error("Error creating report:", error);
      throw error;
    }
    return data as Report;
  },

  async updateReport(id: string, updates: ReportUpdate): Promise<Report> {
    const { data, error } = await supabase
      .from("reports")
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("Error updating report:", error);
      throw error;
    }
    return data as Report;
  },

  /** التقرير الختامي المبني من تقرير معاينة (إن وُجد) */
  async getFinalReportIdForSource(sourceReportId: string, team: "yaamur" | "madara" = "yaamur"): Promise<string | null> {
    const { data, error } = await supabase
      .from("reports")
      .select("id")
      .eq("source_report_id" as never, sourceReportId)
      .eq("report_kind" as never, "final")
      .eq("team" as never, team)
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) {
      console.error("Error fetching final report:", error);
      throw error;
    }
    return (data && data[0]?.id) || null;
  },

  /**
   * ينشئ التقرير الختامي كنسخة كاملة من تقرير المعاينة: نفس المسجد والملاحظات
   * والبنود والكميات والأسعار، وصور المعاينة تصير صور «قبل».
   * إذا كان له تقرير ختامي من قبل يرجّع نفسه بدل ما يكرر.
   */
  async createFinalFromInspection(
    sourceReportId: string,
    technicianId: string,
    team: "yaamur" | "madara" = "yaamur"
  ): Promise<string> {
    const existingId = await this.getFinalReportIdForSource(sourceReportId, team);
    if (existingId) return existingId;

    const source = await this.getReportById(sourceReportId);
    if (!source) throw new Error("تقرير المعاينة غير موجود");

    const { data: created, error: createError } = await supabase
      .from("reports")
      .insert([{
        mosque_id: source.mosque_id,
        technician_id: technicianId,
        status: "draft",
        report_date: new Date().toISOString(),
        map_photo_url: source.map_photo_url ?? null,
        rq_number: source.rq_number ?? null,
        report_type: source.report_type ?? "general",
        report_kind: "final",
        source_report_id: source.id,
        stamp_url: source.stamp_url ?? null,
        team,
      } as never])
      .select("id")
      .single();

    if (createError || !created) {
      console.error("Error creating final report:", createError);
      throw createError || new Error("تعذر إنشاء التقرير الختامي");
    }

    const finalId = (created as { id: string }).id;

    try {
      // ملاحظات نفس الفريق بس
      const teamIssues = (source.report_issues || []).filter(
        (issue) => ((issue as { team?: string | null }).team === "madara" ? "madara" : "yaamur") === team
      );
      for (const issue of teamIssues) {
        const { data: newIssue, error: issueError } = await supabase
          .from("report_issues")
          .insert([{
            report_id: finalId,
            main_item_id: issue.main_item_id,
            issue_type: issue.issue_type,
            notes: issue.notes ?? null,
            team,
          } as never])
          .select("id")
          .single();
        if (issueError || !newIssue) throw issueError || new Error("تعذر نسخ الملاحظة");

        // البنود بنفس ترتيبها (ترتيب البند يحدد أي صورة تقابله في حالة 2)
        const items = [...(issue.issue_items || [])].sort(
          (a, b) =>
            (a.created_at || "").localeCompare(b.created_at || "") ||
            a.id.localeCompare(b.id)
        );
        for (const item of items) {
          const { data: newItem, error: itemError } = await supabase
            .from("issue_items")
            .insert([{
              issue_id: newIssue.id,
              sub_item_id: item.sub_item_id,
              quantity: item.quantity,
              unit_price: item.unit_price ?? null,
              cause_id: item.cause_id ?? null,
              spec_id: item.spec_id ?? null,
              archived_at: item.archived_at ?? null,
              custom_label: item.custom_label ?? null,
              custom_sub_name: item.custom_sub_name ?? null,
              custom_unit: item.custom_unit ?? null,
              custom_cause: item.custom_cause ?? null,
              custom_spec: item.custom_spec ?? null,
            } as never])
            .select("id")
            .single();
          if (itemError || !newItem) throw itemError || new Error("تعذر نسخ البند");

          const inclusions = item.inclusions || [];
          if (inclusions.length > 0) {
            const { error: incError } = await supabase.from("issue_item_inclusions").insert(
              inclusions.map((inc) => ({
                issue_item_id: (newItem as { id: string }).id,
                sub_item_id: inc.sub_item_id,
                sort_order: inc.sort_order,
              }))
            );
            if (incError) throw incError;
          }
        }

        const photos = issue.issue_photos || [];
        if (photos.length > 0) {
          const { error: photoError } = await supabase.from("issue_photos").insert(
            photos.map((photo) => ({
              issue_id: newIssue.id,
              photo_url: photo.photo_url,
              photo_order: photo.photo_order,
            }))
          );
          if (photoError) throw photoError;
        }
      }
    } catch (error) {
      // النسخ ما اكتمل: نحذف التقرير الناقص بكل ما نُسخ منه عشان ما يبقى نصفه
      try {
        const { data: copiedIssues } = await supabase
          .from("report_issues")
          .select("id")
          .eq("report_id", finalId);
        const issueIds = (copiedIssues || []).map((row) => row.id);
        if (issueIds.length > 0) {
          const { data: copiedItems } = await supabase
            .from("issue_items")
            .select("id")
            .in("issue_id", issueIds);
          const itemIds = (copiedItems || []).map((row) => row.id);
          if (itemIds.length > 0) {
            await supabase.from("issue_item_inclusions").delete().in("issue_item_id", itemIds);
          }
          await supabase.from("issue_items").delete().in("issue_id", issueIds);
          await supabase.from("issue_photos").delete().in("issue_id", issueIds);
          await supabase.from("report_issues").delete().in("id", issueIds);
        }
        await supabase.from("reports").delete().eq("id", finalId);
      } catch (cleanupError) {
        console.error("Final report cleanup failed:", cleanupError);
      }
      throw error;
    }

    return finalId;
  },

  /** يحفظ صورة «بعد» أو «أثناء» في مكانها (نفس ترتيب صورة «قبل») ويستبدل القديمة */
  async setAfterPhoto(
    issueId: string,
    photoOrder: number,
    photoUrl: string,
    phase: "after" | "during" = "after"
  ) {
    const { error: deleteError } = await supabase
      .from("issue_photos")
      .delete()
      .eq("issue_id", issueId)
      .eq("phase" as never, phase)
      .eq("photo_order", photoOrder);
    if (deleteError) throw deleteError;

    const { error } = await supabase.from("issue_photos").insert([{
      issue_id: issueId,
      photo_url: photoUrl,
      photo_order: photoOrder,
      phase,
    } as never]);
    if (error) throw error;
  },

  /** يحذف صورة «أثناء» (اختيارية) */
  async removePhasePhoto(issueId: string, photoOrder: number, phase: "after" | "during") {
    const { error } = await supabase
      .from("issue_photos")
      .delete()
      .eq("issue_id", issueId)
      .eq("phase" as never, phase)
      .eq("photo_order", photoOrder);
    if (error) throw error;
  },

  /**
   * يسجّل تعديل على التقرير. إذا كان مكتمل يرجع «جاري العمل»
   * لين يُعاد اكتماله، وقتها تنرسل التعديلات للمدير.
   */
  async logChange(
    report: { id: string; status?: string | null; completed_at?: string | null; statusFields?: "main" | "madara" },
    description: string,
    user: { id: string; label: string } | null
  ): Promise<{ reopened: boolean; completedAt: string | null }> {
    let reopened = false;
    let completedAt = report.completed_at ?? null;
    if (report.status === "completed") {
      // تقارير قديمة اكتملت قبل السجل: نعتبر وقت الاكتمال الحين
      completedAt = completedAt || new Date(Date.now() - 1000).toISOString();
      const { error } = await supabase
        .from("reports")
        .update(
          (report.statusFields === "madara"
            ? { madara_status: "draft", madara_completed_at: completedAt }
            : { status: "draft", completed_at: completedAt }) as never
        )
        .eq("id", report.id);
      if (error) throw error;
      reopened = true;
    }
    const { error: logError } = await supabase.from("report_changes" as never).insert([{
      report_id: report.id,
      user_id: user?.id ?? null,
      user_label: user?.label ?? null,
      description,
    }] as never);
    if (logError) console.error("Change log insert failed:", logError);
    return { reopened, completedAt };
  },

  /** التعديلات بعد آخر اكتمال */
  async getChangesSince(reportId: string, sinceIso: string) {
    const { data, error } = await supabase
      .from("report_changes" as never)
      .select("description, user_label, created_at")
      .eq("report_id", reportId)
      .gt("created_at", sinceIso)
      .order("created_at", { ascending: true });
    if (error) {
      console.error("Fetch changes failed:", error);
      return [] as Array<{ description: string; user_label: string | null; created_at: string }>;
    }
    return (data || []) as Array<{ description: string; user_label: string | null; created_at: string }>;
  },

  async listStamps() {
    const { data, error } = await supabase
      .from("stamps" as never)
      .select("id, name, url")
      .order("created_at", { ascending: true });
    if (error) {
      console.error("List stamps failed:", error);
      return [] as Array<{ id: string; name: string; url: string }>;
    }
    return (data || []) as Array<{ id: string; name: string; url: string }>;
  },

  async addStamp(name: string, url: string, userId: string | null) {
    const { data, error } = await supabase
      .from("stamps" as never)
      .insert([{ name, url, created_by: userId }] as never)
      .select("id, name, url")
      .single();
    if (error) throw error;
    return data as unknown as { id: string; name: string; url: string };
  },

  async deleteStamp(id: string) {
    const { error } = await supabase.from("stamps" as never).delete().eq("id", id);
    if (error) throw error;
  },

  async deleteReport(id: string) {
    const { error } = await supabase
      .from("reports")
      .delete()
      .eq("id", id);

    if (error) {
      console.error("Error deleting report:", error);
      throw error;
    }
    return true;
  },

  async getReportStats() {
    const { data: allReports, error: allError } = await supabase
      .from("reports")
      .select("status");

    if (allError) throw allError;

    const totalReports = allReports?.length || 0;
    const completedReports = allReports?.filter(r => r.status === "completed").length || 0;
    const pendingReports = allReports?.filter(r => r.status === "pending").length || 0;

    const { data: mosquesData, error: mosquesError } = await supabase
      .from("mosques")
      .select("id");

    if (mosquesError) throw mosquesError;

    return {
      totalMosques: mosquesData?.length || 0,
      totalReports,
      completedReports,
      pendingReports
    };
  }
};
