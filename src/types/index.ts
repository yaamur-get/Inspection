import type { Database } from "@/integrations/supabase/types";

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Mosque = Database["public"]["Tables"]["mosques"]["Row"];
export type Cause = Database["public"]["Tables"]["causes"]["Row"];
export type Spec = Database["public"]["Tables"]["specs"]["Row"];
export type MainItem = Database["public"]["Tables"]["main_items"]["Row"] & {
  sub_items: SubItem[];
};
export type SubItem = Database["public"]["Tables"]["sub_items"]["Row"];
export type Report = Database["public"]["Tables"]["reports"]["Row"] & {
  map_photo_url?: string | null;
  rq_number?: string | null;
  report_type?: "general" | "linked";
  /** inspection = تقرير معاينة، final = تقرير ختامي (نسخة من المعاينة + صور بعد التنفيذ) */
  report_kind?: "inspection" | "final";
  /** للتقرير الختامي: تقرير المعاينة اللي انبنى منه */
  source_report_id?: string | null;
  /** ختم/شعار اختياري يظهر في رأس صفحات التقرير */
  stamp_url?: string | null;
  /** وقت آخر اكتمال (التعديلات بعده تنرسل للمدير) */
  completed_at?: string | null;
  mosques: Mosque;
  report_issues: Issue[];
};
export type IssuePhoto = Database["public"]["Tables"]["issue_photos"]["Row"];
export type Issue = Omit<Database["public"]["Tables"]["report_issues"]["Row"], 'notes'> & {
  notes?: string | null;
  main_items: MainItem;
  issue_items: IssueItem[];
  /** صور «قبل» (كل صور المعاينة) */
  issue_photos: IssuePhoto[];
  /** صور «بعد التنفيذ» — في التقرير الختامي فقط، مرتبة بنفس ترتيب صور «قبل» */
  issue_after_photos?: IssuePhoto[];
  /** صور «أثناء التنفيذ» (اختيارية) — بنفس ترتيب صور «قبل» */
  issue_during_photos?: IssuePhoto[];
};
export type IssueItemInclusion = Database["public"]["Tables"]["issue_item_inclusions"]["Row"] & {
  sub_items: SubItem | null;
};
export type IssueItem = Database["public"]["Tables"]["issue_items"]["Row"] & {
  sub_items: SubItem;
  causes?: Cause | null;
  specs?: Spec | null;
  unit_price?: number | null;
  cause_id?: string | null;
  spec_id?: string | null;
  /** وقت أرشفة البند: يبقى محفوظاً في التقرير ويُستثنى من كل مخرجاته */
  archived_at?: string | null;
  /** بنود فرعية متضمّنة تُعرض داخل نفس صف البند بدون تسعير مستقل */
  inclusions?: IssueItemInclusion[];
  /** صياغة يكتبها الفني تظهر في التقرير بدل «البند + المسبب» */
  custom_label?: string | null;
  /** كتابة حرة بدل اختيار القائمة */
  custom_sub_name?: string | null;
  custom_unit?: string | null;
  custom_cause?: string | null;
  custom_spec?: string | null;
};

export interface User {
    id: string;
    email?: string;
    fullName?: string;
    phoneNumber?: string;
  role: "admin" | "tech" | "technician";
    status: "active" | "inactive";
    createdAt: Date;
    updatedAt: Date;
}
