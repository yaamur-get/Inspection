import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useMyTeam, useSeesAll, TEAM_LABEL, TEAMS, type Team } from "@/lib/team";
import { useAuth } from "@/contexts/AuthContext";
import { useRouter } from "next/router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Archive, ArchiveRestore, ArrowLeft, Download, Save, Edit2, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { Report, MainItem, SubItem, Issue, IssueItem, Cause, Spec } from "@/types";
import { reportService } from "@/services/reportService";
import { mosqueService } from "@/services/mosqueService";
import { itemService } from "@/services/itemService";
import { issueService, type IssueItemInput } from "@/services/issueService";
import { supabase } from "@/integrations/supabase/client";
import { ReportTemplate } from "@/components/pdf/ReportTemplate";
import {
  activeIssueItems,
  archivedPhotoIds,
  isIssueFullyArchived,
  isItemArchived,
  orderedIssueItems,
  orderedIssuePhotos,
  subItemCaption,
} from "@/lib/reportTables";
import { generatePdfFromHtml } from "@/lib/html2pdfGenerator";
import { MeasureButton } from "@/components/MeasureButton";
import { SpellInput } from "@/components/SpellInput";
import { WriteOrSelect, isRegularSubItem } from "@/components/WriteOrSelect";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import Image from "next/image";
import type { Database } from "@/integrations/supabase/types";

type IssueCase = "case1" | "case2";

interface IssueFormData {
  caseType: IssueCase;
  main_item_id: string;
  notes: string;
  case1Data: {
    sub_item_id: string;
    cause_id: string;
    spec_id: string;
    quantity: number | "";
    unit_price: number | "";
    photos: string[];
    /** بنود فرعية متضمّنة تحت البند الفرعي (بدون تسعير مستقل) */
    inclusion_sub_item_ids: string[];
    /** صياغة الفني للبند في التقرير (اختيارية) */
    custom_label?: string;
    custom_sub_name?: string;
    custom_unit?: string;
    custom_cause?: string;
    custom_spec?: string;
  };
  case2Data: {
    items: {
      sub_item_id: string;
      cause_id: string;
      spec_id: string;
      quantity: number | "";
      unit_price: number | "";
      photo: string;
      inclusion_sub_item_ids: string[];
      custom_label?: string;
      custom_sub_name?: string;
      custom_unit?: string;
      custom_cause?: string;
      custom_spec?: string;
    }[];
  };
}

type IssueInsert = Database["public"]["Tables"]["report_issues"]["Insert"];
type IssueUpdate = Database["public"]["Tables"]["report_issues"]["Update"];

const ACCEPTED_IMAGE_INPUT = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";

/** خانات صور الحالة 1: 3 على الأقل، وخانة فاضية زيادة بعد آخر صورة حتى 9 */
const MAX_CASE1_PHOTOS = 9;
const case1PhotoSlots = (photos: string[]) => {
  let last = -1;
  photos.forEach((photo, index) => {
    if (photo) last = index;
  });
  const count = Math.min(MAX_CASE1_PHOTOS, Math.max(3, last + 2));
  return Array.from({ length: count }, (_, index) => index);
};

const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const sortedInclusions = (item?: IssueItem | null) =>
  [...(item?.inclusions || [])].sort(
    (a, b) => (a.sort_order || 0) - (b.sort_order || 0)
  );

const getInclusionIds = (item?: IssueItem | null) =>
  sortedInclusions(item).map((inclusion) => inclusion.sub_item_id);

export default function EditReport() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const router = useRouter();
  const { id } = router.query;
  const { toast } = useToast();
  const reportTemplateRef = useRef<HTMLDivElement>(null);
  const mosquePhotoInputRef = useRef<HTMLInputElement>(null);
  const mapPhotoInputRef = useRef<HTMLInputElement>(null);

  // التقرير الكامل (كل الفرق) — الصفحة تشتغل على «عرض» فيه ملاحظات الفريق الحالي بس وحالته
  const [rawReport, setRawReport] = useState<Report | null>(null);
  const myTeam = useMyTeam(user?.id);
  const seesAllTeams = useSeesAll(user?.id);
  const isAdminUser = user?.role === "admin" && seesAllTeams; // يشوف الفريقين (أنت وأبو مجاهد)
  const [adminTeam, setAdminTeam] = useState<Team>("yaamur");
  const activeTeam: Team = rawReport && rawReport.report_kind === "final"
    ? ((rawReport as { team?: string | null }).team === "madara" ? "madara" : "yaamur")
    : isAdminUser ? adminTeam : myTeam || "yaamur";
  // ?team=madara يفتح تبويب مدارة مباشرة
  useEffect(() => {
    const q = router.query.team;
    if (q === "madara" || q === "yaamur") setAdminTeam(q);
  }, [router.query.team]);
  /** تنقل المدير: فريق × (معاينة / ختامي) */
  const switchView = async (team: Team, kind: "inspection" | "final") => {
    if (!rawReport) return;
    const inspectionId =
      rawReport.report_kind === "final"
        ? (rawReport as { source_report_id?: string | null }).source_report_id || null
        : rawReport.id;
    if (kind === "inspection") {
      if (rawReport.report_kind !== "final") { setAdminTeam(team); return; }
      if (inspectionId) router.push(`/field/report/${inspectionId}?team=${team}`);
      return;
    }
    if (rawReport.report_kind === "final" && activeTeam === team) return;
    const finalId = inspectionId ? await reportService.getFinalReportIdForSource(inspectionId, team).catch(() => null) : null;
    if (finalId) router.push(`/field/report/${finalId}`);
    else {
      if (rawReport.report_kind !== "final") setAdminTeam(team);
      else if (inspectionId) router.push(`/field/report/${inspectionId}?team=${team}`);
      toast({ title: `${TEAM_LABEL[team]} ما سوّى تقرير ختامي لهذا المسجد للحين` });
    }
  };
  const teamRef = useRef<Team>(activeTeam);
  teamRef.current = activeTeam;
  const issueTeam = (issue: { team?: string | null }): Team => (issue.team === "madara" ? "madara" : "yaamur");
  const usesMadaraFields = (r: Report | null, team: Team) => team === "madara" && !!r && r.report_kind !== "final";
  const toView = (raw: Report | null, team: Team): Report | null => {
    if (!raw) return raw;
    const r = raw as Report & { madara_status?: string | null; madara_completed_at?: string | null };
    return {
      ...raw,
      report_issues: (raw.report_issues || []).filter((issue) => issueTeam(issue as { team?: string | null }) === team),
      ...(usesMadaraFields(raw, team)
        ? { status: r.madara_status || "draft", completed_at: r.madara_completed_at ?? null }
        : {}),
    } as Report;
  };
  const report = useMemo(() => toView(rawReport, activeTeam), [rawReport, activeTeam]); // eslint-disable-line react-hooks/exhaustive-deps
  const setReport = useCallback((value: Report | null | ((prev: Report | null) => Report | null)) => {
    setRawReport((raw) => {
      const team = teamRef.current;
      const view = toView(raw, team);
      const next = typeof value === "function" ? value(view) : value;
      if (!next || !raw) return next;
      const others = (raw.report_issues || []).filter((issue) => issueTeam(issue as { team?: string | null }) !== team);
      const merged = { ...next, report_issues: [...others, ...(next.report_issues || [])] } as Report & Record<string, unknown>;
      if (usesMadaraFields(raw, team)) {
        merged.madara_status = next.status;
        merged.madara_completed_at = next.completed_at ?? null;
        merged.status = raw.status;
        merged.completed_at = raw.completed_at ?? null;
      }
      return merged as Report;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** حقول الحالة في قاعدة البيانات حسب الفريق */
  const statusPatch = (status: string, completedAt: string | null) =>
    usesMadaraFields(rawReport, activeTeam)
      ? ({ madara_status: status, madara_completed_at: completedAt } as never)
      : ({ status, completed_at: completedAt } as never);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
  const [isMarkingReportCompleted, setIsMarkingReportCompleted] = useState(false);
  const [isOpeningFinalReport, setIsOpeningFinalReport] = useState(false);
  const [finalReportId, setFinalReportId] = useState<string | null>(null);
  const [uploadingAfterKey, setUploadingAfterKey] = useState<string | null>(null);
  const [isUploadingStamp, setIsUploadingStamp] = useState(false);
  const [savedStamps, setSavedStamps] = useState<Array<{ id: string; name: string; url: string }>>([]);
  const [newStampName, setNewStampName] = useState("");
  const stampInputRef = useRef<HTMLInputElement>(null);
  const [includeTerms, setIncludeTerms] = useState(true);
  const [hideCostDetails, setHideCostDetails] = useState(false);
  // بعض الجهات لا تقبل احتساب نسبة تشغيلية، فيُخفى الصف ويُحسب الإجمالي بدونه
  const [hideOperationalExpense, setHideOperationalExpense] = useState(false);
  const [isUploadingMosquePhoto, setIsUploadingMosquePhoto] = useState(false);
  const [isUploadingMapPhoto, setIsUploadingMapPhoto] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [archivingItemId, setArchivingItemId] = useState<string | null>(null);
  const [archivingIssueId, setArchivingIssueId] = useState<string | null>(null);
  const [isFetchingMap, setIsFetchingMap] = useState(false);
  const mapFetchAttempted = useRef(false);
  const [mainItems, setMainItems] = useState<MainItem[]>([]);
  const [subItems, setSubItems] = useState<SubItem[]>([]);
  const [causes, setCauses] = useState<Cause[]>([]);
  const [specs, setSpecs] = useState<Spec[]>([]);
  const [isIssueDialogOpen, setIsIssueDialogOpen] = useState(false);
  const [issueDialogMode, setIssueDialogMode] = useState<"create" | "edit">("create");
  const [currentIssue, setCurrentIssue] = useState<IssueFormData>({
    caseType: "case1",
    main_item_id: "",
    notes: "",
    case1Data: {
      sub_item_id: "",
      cause_id: "",
      spec_id: "",
      quantity: "",
      unit_price: "",
      photos: [],
      inclusion_sub_item_ids: []
    },
    case2Data: {
      items: [
        { sub_item_id: "", cause_id: "", spec_id: "", quantity: "", unit_price: "", photo: "", inclusion_sub_item_ids: [] },
        { sub_item_id: "", cause_id: "", spec_id: "", quantity: "", unit_price: "", photo: "", inclusion_sub_item_ids: [] },
        { sub_item_id: "", cause_id: "", spec_id: "", quantity: "", unit_price: "", photo: "", inclusion_sub_item_ids: [] }
      ]
    }
  });
  const [editingIssueId, setEditingIssueId] = useState<string | null>(null);
  const [pendingUploads, setPendingUploads] = useState(0);
  const [isSavingIssue, setIsSavingIssue] = useState(false);

  const isTraceEnabled = useCallback(() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    return params.get("trace") === "1";
  }, []);

  const logTrace = useCallback((step: string, payload?: unknown) => {
    if (!isTraceEnabled()) return;
    if (payload === undefined) {
      console.info(`[ReportTrace] ${step}`);
      return;
    }
    console.info(`[ReportTrace] ${step}`, payload);
  }, [isTraceEnabled]);

  useEffect(() => {
    const autoFetchMap = async () => {
      if (mapFetchAttempted.current || isFetchingMap || !report || report.map_photo_url) return;
      const { mosques } = report;
      if (!mosques?.latitude || !mosques?.longitude) return;

      try {
        setIsFetchingMap(true);
        mapFetchAttempted.current = true;
        const resp = await fetch("/api/map-photo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lat: mosques.latitude,
            lng: mosques.longitude,
            reportId: report.id,
            userId: user?.id,
          }),
        });
        const mapJson = (await resp.json().catch(() => null)) as
          | { url?: string; error?: string }
          | null;
        if (resp.ok && mapJson.url) {
          await reportService.updateReport(report.id, {
            map_photo_url: mapJson.url,
          });
          setReport((prev) => (prev ? { ...prev, map_photo_url: mapJson.url } : prev));
        } else {
          console.warn("map-photo API failed", mapJson?.error);
        }
      } catch (err) {
        console.warn("map-photo fetch error", err);
      } finally {
        setIsFetchingMap(false);
      }
    };

    autoFetchMap();
  }, [report, user, isFetchingMap]);
 	
  const compressImage = async (
    file: File,
    maxDimension = 1400,
    targetSizeKb = 900
  ): Promise<File> => {
    // Avoid running in SSR or environments without Image/canvas
    if (typeof window === "undefined" || typeof window.Image === "undefined") {
      return file;
    }

    const targetBytes = targetSizeKb * 1024;
    if (file.size <= targetBytes) return file;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const imgEl = new window.Image();
      imgEl.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(imgEl);
      };
      imgEl.onerror = (err) => {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      };
      imgEl.src = objectUrl;
    });

    let { width, height } = img;
    if (width > height && width > maxDimension) {
      height = (height * maxDimension) / width;
      width = maxDimension;
    } else if (height >= width && height > maxDimension) {
      width = (width * maxDimension) / height;
      height = maxDimension;
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to get canvas context");
    ctx.drawImage(img, 0, 0, width, height);

    const toBlob = (quality: number) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error("Image compression failed"));
            resolve(blob);
          },
          "image/jpeg",
          quality
        );
      });

    let quality = 0.72;
    let blob = await toBlob(quality);
    while (blob.size > targetBytes && quality > 0.58) {
      quality -= 0.08;
      blob = await toBlob(quality);
    }

    return new File([blob], `${Date.now()}.jpg`, { type: "image/jpeg" });
  };

  const loadReport = useCallback(async (reportId: string) => {
    setIsLoading(true);
    logTrace("page:loadReport:start", { reportId, userId: user?.id ?? null });
    try {
      const data = await reportService.getReportById(reportId);
      setRawReport(data);
      logTrace("page:loadReport:success", {
        reportLoaded: !!data,
        reportIssuesCount: data?.report_issues?.length ?? 0,
      });
    } catch(error) {
      console.error("Failed to load report", error);
      const errorObj = error as {
        message?: string;
        code?: string;
        details?: string;
        hint?: string;
        status?: number;
      };
      logTrace("page:loadReport:error", {
        message: errorObj?.message,
        code: errorObj?.code,
        status: errorObj?.status,
        details: errorObj?.details,
        hint: errorObj?.hint,
      });
      toast({
        title: "خطأ في تحميل التقرير",
        description: errorObj?.message
          ? `فشل الجلب: ${errorObj.message}${errorObj?.status ? ` (status: ${errorObj.status})` : ""}`
          : "لم نتمكن من العثور على التقرير المطلوب.",
        variant: "destructive",
      });
      setRawReport(null);
    } finally {
      setIsLoading(false);
    }
  }, [logTrace, toast, user?.id]);

  const loadItems = useCallback(async () => {
    try {
      const [main, allCauses, allSpecs] = await Promise.all([
        itemService.getAllMainItems(),
        itemService.getAllCauses(),
        itemService.getAllSpecs()
      ]);
      const allSubItems = main.flatMap((m) => m.sub_items || []);
      setMainItems(main);
      setSubItems(allSubItems);
      setCauses(allCauses);
      setSpecs(allSpecs);
    } catch (error) {
      console.error("Failed to load items for issues", error);
    }
  }, []);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      logTrace("auth:redirect", { reason: "no-user", path: "/" });
      router.push("/");
    }
  }, [user, isAuthLoading, logTrace, router]);

  useEffect(() => {
    if (id && typeof id === "string") {
      logTrace("route:id-ready", { id, isAuthLoading, hasUser: !!user });
      loadReport(id);
    }
  }, [id, isAuthLoading, loadReport, logTrace, user]);

  // التقرير الختامي يبدأ مثل نموذجهم اليدوي: كميات بدون أسعار وبدون شروط (يقدر يغيرها)
  useEffect(() => {
    if (report?.report_kind === "final") {
      setHideCostDetails(true);
      setIncludeTerms(false);
    }
  }, [report?.id, report?.report_kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // هل لتقرير المعاينة هذا تقرير ختامي من قبل؟ (عشان الزر يفتحه بدل ما ينشئ جديد)
  useEffect(() => {
    setFinalReportId(null);
    if (!report || report.report_kind === "final" || report.status !== "completed") return;
    let cancelled = false;
    reportService
      .getFinalReportIdForSource(report.id, activeTeam)
      .then((foundId) => {
        if (!cancelled) setFinalReportId(foundId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [report?.id, report?.status, report?.report_kind, activeTeam]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user) {
      loadItems();
    }
  }, [user, loadItems]);

  const handleMosqueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!report) return;
    const { name, value } = e.target;
    setReport({
      ...report,
      mosques: {
        ...report.mosques,
        [name]: value,
      },
    });
  };

  /** يسجّل التعديل، ولو التقرير مكتمل يرجعه «جاري العمل» لين يُعاد اكتماله */
  const recordChange = async (description: string) => {
    if (!report) return;
    try {
      const { reopened, completedAt } = await reportService.logChange(
        { ...report, statusFields: usesMadaraFields(rawReport, activeTeam) ? "madara" : "main" },
        description,
        user ? { id: user.id, label: user.fullName || user.email || "" } : null
      );
      if (reopened) {
        setReport((prev) => (prev ? { ...prev, status: "draft", completed_at: completedAt } : prev));
        toast({
          title: "تم تسجيل التعديل",
          description: "التقرير رجع «جاري العمل». اضغط «اعتماد التعديلات» عشان يوصل الإيميل بالتعديلات.",
        });
      }
    } catch (error) {
      console.error("Record change failed:", error);
    }
  };

  const handleSaveChanges = async () => {
    if (!report || isSaving) return;
    setIsSaving(true);
    try {
      await mosqueService.updateMosque(report.mosques.id, report.mosques);
      await reportService.updateReport(report.id, {});
      await recordChange("تعديل بيانات المسجد (الاسم/المشرف/الجوال/الحي/المدينة)");

      toast({
        title: "تم الحفظ بنجاح",
        description: "تم تحديث بيانات التقرير والمسجد.",
      });
    } catch (error) {
      console.error("Failed to save changes", error);
      toast({
        title: "خطأ في الحفظ",
        description: "لم نتمكن من حفظ التغييرات. يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const isSupportedImageFile = (file: File): boolean => {
    const mimeType = file.type?.toLowerCase() || "";
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    return ALLOWED_IMAGE_MIME_TYPES.has(mimeType) || ALLOWED_IMAGE_EXTENSIONS.has(extension);
  };

  const showUnsupportedImageToast = () => {
    toast({
      title: "صيغة غير مدعومة",
      description: "الرجاء رفع JPG أو PNG أو WEBP فقط.",
      variant: "destructive",
    });
  };

  const handleMosquePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !report) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageToast();
      e.target.value = "";
      return;
    }
    setIsUploadingMosquePhoto(true);
    try {
      const photoUrl = await uploadPhoto(file);
      await mosqueService.updateMosque(report.mosques.id, { main_photo_url: photoUrl });
      setReport((prev) =>
        prev ? { ...prev, mosques: { ...prev.mosques, main_photo_url: photoUrl } } : prev
      );
      await recordChange("تغيير صورة المسجد الرئيسية");
      toast({ title: "تم تحديث صورة المسجد بنجاح" });
    } catch (error) {
      console.error("Mosque photo upload error:", error);
      toast({
        title: "فشل تحديث الصورة",
        description: "حدث خطأ أثناء رفع الصورة. يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    } finally {
      setIsUploadingMosquePhoto(false);
      e.target.value = "";
    }
  };

  const handleMapPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !report) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageToast();
      e.target.value = "";
      return;
    }

    setIsUploadingMapPhoto(true);
    try {
      const photoUrl = await uploadPhoto(file);
      await reportService.updateReport(report.id, { map_photo_url: photoUrl });
      setReport((prev) =>
        prev ? { ...prev, map_photo_url: photoUrl } : prev
      );
      await recordChange("تغيير صورة الموقع الجوية");
      toast({ title: "تم تحديث صورة الموقع الجوية بنجاح" });
    } catch (error) {
      console.error("Map photo upload error:", error);
      toast({
        title: "فشل تحديث صورة الموقع",
        description: "حدث خطأ أثناء رفع الصورة. يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    } finally {
      setIsUploadingMapPhoto(false);
      e.target.value = "";
    }
  };

  const handlePrintPdf = async () => {
    if (!report || !reportTemplateRef.current || isGeneratingPDF) return;
    
    setIsGeneratingPDF(true);
    try {
      const fileName = `${report.mosques.name || "تقرير"}_${new Date().toLocaleDateString("ar-SA")}.pdf`;
      await generatePdfFromHtml(reportTemplateRef.current, fileName, {
        report,
        reportDate,
        hybridTables: true,
        hideCostDetails,
        hideOperationalExpense,
      });

      toast({
        title: "تم إنشاء التقرير بنجاح",
        description: "تم تنزيل ملف PDF بنجاح",
      });

    } catch (error) {
      console.error("Error generating PDF:", error);
      toast({
        title: "خطأ في إنشاء التقرير",
        description: "حدث خطأ أثناء محاولة إنشاء ملف PDF. يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const handleMarkReportCompleted = async () => {
    if (!report || isMarkingReportCompleted || report.status === "completed") return;

    // المدير يعتمد بدون إيميل (هو اللي يستقبل الإيميلات)
    const sendEmail = user?.role !== "admin";
    const gmailTab = sendEmail ? window.open("", "_blank") : null;

    setIsMarkingReportCompleted(true);
    try {
      const previousCompletion = report.completed_at || null;
      const changes = previousCompletion
        ? await reportService.getChangesSince(report.id, previousCompletion)
        : [];
      const nowIso = new Date().toISOString();
      await reportService.updateReport(report.id, statusPatch("completed", nowIso));
      setReport((prev) => (prev ? { ...prev, status: "completed", completed_at: nowIso } : prev));
      const isUpdate = !!previousCompletion;

      const completionTime = new Date().toLocaleString("ar-SA", {
        timeZone: "Asia/Riyadh",
        dateStyle: "long",
        timeStyle: "short",
      });

      const kindLabel = report.report_kind === "final" ? "التقرير الختامي" : "تقرير المعاينة";
      const subject =
        (isUpdate ? "تعديل - " : "") +
        (report.report_kind === "final" ? `التقرير الختامي - ${report.mosques.name}` : report.mosques.name);
      const changeLines = changes.map((change) => {
        const time = new Date(change.created_at).toLocaleString("ar-SA", {
          timeZone: "Asia/Riyadh",
          dateStyle: "short",
          timeStyle: "short",
        });
        return `- ${change.description} (${change.user_label || "مستخدم"} — ${time})`;
      });
      const bodyLines = [
        isUpdate ? `تم تعديل ${kindLabel} بعد اعتماده، وهو جاهز.` : `تم الانتهاء من ${kindLabel} وهو جاهز.`,
        ...(isUpdate
          ? ["", "التعديلات:", ...(changeLines.length ? changeLines : ["- (تعديلات بدون تفاصيل مسجلة)"])]
          : []),
        "",
        `اسم المسجد: ${report.mosques.name}`,
        `المدينة: ${report.mosques.city || "غير متوفر"}`,
        `الحي: ${report.mosques.district || "غير متوفر"}`,
        `رقم التقرير: ${report.id}`,
        `وقت الانتهاء: ${completionTime}`,
      ];

      const gmailUrl =
        "https://mail.google.com/mail/?view=cm&fs=1" +
        "&to=" + encodeURIComponent("M.alkarri@yaamur.org.sa") +
        "&su=" + encodeURIComponent(subject) +
        "&body=" + encodeURIComponent(bodyLines.join("\n"));

      if (gmailTab) {
        gmailTab.location.href = gmailUrl;
      }

      toast({
        title: isUpdate ? "تم اعتماد التعديلات" : "تم إنهاء التقرير",
        description: sendEmail ? "تم الاعتماد وفتح Gmail لإرسال الإشعار." : "تم الاعتماد.",
      });
    } catch (error) {
      gmailTab?.close();
      console.error("Mark report completed error:", error);
      const message =
        error instanceof Error ? error.message : "حدث خطأ أثناء تحديث حالة التقرير";
      toast({
        title: "تعذر تحديث التقرير",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsMarkingReportCompleted(false);
    }
  };

  /** يفتح التقرير الختامي لتقرير المعاينة المكتمل (ينشئه أول مرة كنسخة منه) */
  const handleOpenFinalReport = async () => {
    if (!report || !user || isOpeningFinalReport) return;
    setIsOpeningFinalReport(true);
    try {
      const id = await reportService.createFinalFromInspection(report.id, user.id, activeTeam);
      setFinalReportId(id);
      router.push(`/field/report/${id}`);
    } catch (error) {
      console.error("Open final report error:", error);
      toast({
        title: "تعذر فتح التقرير الختامي",
        description: error instanceof Error ? error.message : "حدث خطأ غير متوقع",
        variant: "destructive",
      });
    } finally {
      setIsOpeningFinalReport(false);
    }
  };

  /** رفع صورة «بعد التنفيذ» لنفس مكان صورة «قبل» */
  const handleAfterPhotoChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    issueId: string,
    photoOrder: number,
    phase: "after" | "during" = "after"
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageToast();
      return;
    }
    const key = `${issueId}:${photoOrder}:${phase}`;
    const listKey = phase === "after" ? "issue_after_photos" : "issue_during_photos";
    setUploadingAfterKey(key);
    try {
      const url = await uploadPhoto(file);
      await reportService.setAfterPhoto(issueId, photoOrder, url, phase);
      setReport((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          report_issues: prev.report_issues.map((issue) => {
            if (issue.id !== issueId) return issue;
            const others = (issue[listKey] || []).filter(
              (photo) => photo.photo_order !== photoOrder
            );
            return {
              ...issue,
              [listKey]: [
                ...others,
                {
                  id: `local-${key}`,
                  issue_id: issueId,
                  issue_item_id: null,
                  photo_url: url,
                  photo_order: photoOrder,
                  created_at: new Date().toISOString(),
                },
              ],
            };
          }),
        };
      });
      const issueName =
        report?.report_issues.find((issue) => issue.id === issueId)?.main_items?.name_ar || "ملاحظة";
      await recordChange(
        `رفع صورة ${phase === "after" ? "بعد" : "أثناء"} التنفيذ — ${issueName} (صورة ${photoOrder + 1})`
      );
      toast({ title: phase === "after" ? "تم رفع صورة بعد التنفيذ" : "تم رفع صورة أثناء التنفيذ" });
    } catch (error) {
      console.error("After photo upload error:", error);
      toast({
        title: "تعذر رفع الصورة",
        description: error instanceof Error ? error.message : "حدث خطأ أثناء رفع الصورة",
        variant: "destructive",
      });
    } finally {
      setUploadingAfterKey(null);
    }
  };

  useEffect(() => {
    reportService.listStamps().then(setSavedStamps).catch(() => undefined);
  }, []);

  /** يطبّق ختم محفوظ على التقرير */
  const applyStamp = async (url: string | null, label: string) => {
    if (!report) return;
    try {
      await reportService.updateReport(report.id, { stamp_url: url });
      setReport((prev) => (prev ? { ...prev, stamp_url: url } : prev));
      await recordChange(url ? `إضافة ختم: ${label}` : "إزالة الختم");
    } catch (error) {
      console.error("Apply stamp error:", error);
      toast({ title: "تعذر تحديث الختم", variant: "destructive" });
    }
  };

  /** ختم جديد: ينحفظ في المكتبة وينطبق على التقرير */
  const handleStampChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !report) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageToast();
      return;
    }
    setIsUploadingStamp(true);
    try {
      const url = await uploadPhoto(file);
      const name = newStampName.trim() || "ختم";
      try {
        const saved = await reportService.addStamp(name, url, user?.id ?? null);
        setSavedStamps((prev) => [...prev, saved]);
      } catch (libError) {
        console.error("Save stamp to library failed:", libError);
      }
      setNewStampName("");
      await applyStamp(url, name);
      toast({ title: "تم حفظ الختم وإضافته" });
    } catch (error) {
      console.error("Stamp upload error:", error);
      toast({ title: "تعذر رفع الختم", variant: "destructive" });
    } finally {
      setIsUploadingStamp(false);
    }
  };

  const handleRemoveStamp = () => applyStamp(null, "");

  const handleDeleteSavedStamp = async (stampId: string) => {
    try {
      await reportService.deleteStamp(stampId);
      setSavedStamps((prev) => prev.filter((stamp) => stamp.id !== stampId));
    } catch (error) {
      console.error("Delete stamp error:", error);
      toast({ title: "تعذر حذف الختم", variant: "destructive" });
    }
  };

  /** حذف صورة «أثناء» (اختيارية) */
  const handleRemoveDuringPhoto = async (issueId: string, photoOrder: number) => {
    try {
      await reportService.removePhasePhoto(issueId, photoOrder, "during");
      setReport((prev) =>
        prev
          ? {
              ...prev,
              report_issues: prev.report_issues.map((issue) =>
                issue.id !== issueId
                  ? issue
                  : {
                      ...issue,
                      issue_during_photos: (issue.issue_during_photos || []).filter(
                        (photo) => photo.photo_order !== photoOrder
                      ),
                    }
              ),
            }
          : prev
      );
    } catch (error) {
      console.error("Remove during photo error:", error);
      toast({ title: "تعذر حذف الصورة", variant: "destructive" });
    }
  };

const uploadPhoto = async (file: File): Promise<string> => {
  if (!user) throw new Error("User not authenticated");
  if (!isSupportedImageFile(file)) throw new Error("Unsupported image format");

  let fileToUpload: File = file;
  try {
    const compressionTimeoutMs = 3500;
    const compressed = await Promise.race<File | null>([
      compressImage(file),
      new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), compressionTimeoutMs)
      ),
    ]);
    if (compressed && compressed.size > 0) {
      fileToUpload = compressed;
    }
  } catch (error) {
    console.warn("Image compression failed, uploading original", error);
  }

  const typeExt =
    fileToUpload.type.split("/")[1] ||
    fileToUpload.name.split(".").pop() ||
    "jpg";
  const safeExt = typeExt.replace(/[^a-zA-Z0-9]/g, "") || "jpg";
  const fileName = `${user.id}/${Date.now()}_${Math.random()
    .toString(36)
    .substring(7)}.${safeExt}`;

  const { data, error } = await supabase.storage.from("mosque-photos").upload(fileName, fileToUpload);

    if (error) throw error;

    const {
      data: { publicUrl },
    } = supabase.storage.from("mosque-photos").getPublicUrl(data.path);

    return publicUrl;
  };

  const handleCase1PhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageToast();
      e.target.value = "";
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setCurrentIssue((prev) => {
      const newPhotos = [...prev.case1Data.photos];
      newPhotos[index] = previewUrl;
      return { ...prev, case1Data: { ...prev.case1Data, photos: newPhotos } };
    });
    setPendingUploads((count) => count + 1);

    try {
      const photoUrl = await uploadPhoto(file);
      setCurrentIssue((prev) => {
        if (prev.case1Data.photos[index] !== previewUrl) return prev;
        const newPhotos = [...prev.case1Data.photos];
        newPhotos[index] = photoUrl;
        return { ...prev, case1Data: { ...prev.case1Data, photos: newPhotos } };
      });
    } catch (error) {
      console.error("Upload error:", error);
      alert("حدث خطأ أثناء رفع الصورة");
      setCurrentIssue((prev) => {
        if (prev.case1Data.photos[index] !== previewUrl) return prev;
        const newPhotos = [...prev.case1Data.photos];
        newPhotos[index] = "";
        return { ...prev, case1Data: { ...prev.case1Data, photos: newPhotos } };
      });
    } finally {
      setPendingUploads((count) => Math.max(0, count - 1));
      URL.revokeObjectURL(previewUrl);
    }
  };

  const handleCase2PhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, itemIndex: number) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageToast();
      e.target.value = "";
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setCurrentIssue((prev) => {
      const newItems = [...prev.case2Data.items];
      newItems[itemIndex] = { ...newItems[itemIndex], photo: previewUrl };
      return { ...prev, case2Data: { items: newItems } };
    });
    setPendingUploads((count) => count + 1);

    try {
      const photoUrl = await uploadPhoto(file);
      setCurrentIssue((prev) => {
        if (prev.case2Data.items[itemIndex]?.photo !== previewUrl) return prev;
        const newItems = [...prev.case2Data.items];
        newItems[itemIndex] = { ...newItems[itemIndex], photo: photoUrl };
        return { ...prev, case2Data: { items: newItems } };
      });
    } catch (error) {
      console.error("Upload error:", error);
      alert("حدث خطأ أثناء رفع الصورة");
      setCurrentIssue((prev) => {
        if (prev.case2Data.items[itemIndex]?.photo !== previewUrl) return prev;
        const newItems = [...prev.case2Data.items];
        newItems[itemIndex] = { ...newItems[itemIndex], photo: "" };
        return { ...prev, case2Data: { items: newItems } };
      });
    } finally {
      setPendingUploads((count) => Math.max(0, count - 1));
      URL.revokeObjectURL(previewUrl);
    }
  };

  const validateIssue = (): boolean => {
    if (!currentIssue.main_item_id) {
      alert("يرجى اختيار البند الرئيسي للمشكلة");
      return false;
    }

    if (currentIssue.caseType === "case1") {
      if (!currentIssue.case1Data.sub_item_id) {
        alert("يرجى اختيار البند الفرعي للمشكلة");
        return false;
      }
      const case1Causes = getAvailableCauses(currentIssue.case1Data.sub_item_id);
      if (case1Causes.length > 0 && !normalizeOptionalId(currentIssue.case1Data.cause_id) && !currentIssue.case1Data.custom_cause?.trim()) {
        alert("يرجى اختيار المسبب للمشكلة");
        return false;
      }
      const case1Specs = getAvailableSpecs(currentIssue.case1Data.sub_item_id);
      if (case1Specs.length > 0 && !normalizeOptionalId(currentIssue.case1Data.spec_id) && !currentIssue.case1Data.custom_spec?.trim()) {
        alert("يرجى اختيار المواصفة للمشكلة");
        return false;
      }
      if (currentIssue.case1Data.photos.filter((p) => p).length < 3) {
        alert("يرجى رفع 3 صور على الأقل للمشكلة");
        return false;
      }
      const case1Qty = Number(currentIssue.case1Data.quantity);
      if (!Number.isFinite(case1Qty) || case1Qty <= 0) {
        alert("يرجى إدخال كمية صحيحة");
        return false;
      }
      const case1Price = Number(currentIssue.case1Data.unit_price);
      if (!Number.isFinite(case1Price) || case1Price <= 0) {
        alert("يرجى إدخال سعر صحيح");
        return false;
      }
    } else {
      const isValid = currentIssue.case2Data.items.every((item) => {
        const qty = Number(item.quantity);
        const price = Number(item.unit_price);
        if (!item.sub_item_id || !item.photo || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
          return false;
        }
        const itemCauses = getAvailableCauses(item.sub_item_id);
        if (itemCauses.length > 0 && !normalizeOptionalId(item.cause_id) && !item.custom_cause?.trim()) {
          return false;
        }
        const itemSpecs = getAvailableSpecs(item.sub_item_id);
        if (itemSpecs.length > 0 && !normalizeOptionalId(item.spec_id) && !item.custom_spec?.trim()) {
          return false;
        }
        return true;
      });
      if (!isValid) {
        alert("يرجى استكمال بيانات البنود الثلاثة (البند، الكمية، وصورة لكل بند)");
        return false;
      }
    }

    return true;
  };

  const resetIssueForm = () => {
    setCurrentIssue({
      caseType: "case1",
      main_item_id: "",
      notes: "",
      case1Data: {
        sub_item_id: "",
        cause_id: "",
        spec_id: "",
        quantity: "",
        unit_price: "",
        photos: [],
        inclusion_sub_item_ids: [],
      },
      case2Data: {
        items: [
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: "", unit_price: "", photo: "", inclusion_sub_item_ids: [] },
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: "", unit_price: "", photo: "", inclusion_sub_item_ids: [] },
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: "", unit_price: "", photo: "", inclusion_sub_item_ids: [] },
        ],
      },
    });
    setEditingIssueId(null);
  };

  const openAddIssueDialog = () => {
    resetIssueForm();
    setIssueDialogMode("create");
    setIsIssueDialogOpen(true);
  };

  const openEditIssueDialog = (issue: Issue) => {
    const caseType: IssueCase = issue.issue_type === "single" ? "case1" : "case2";

    const form: IssueFormData = {
      caseType,
      main_item_id: issue.main_item_id,
      notes: issue.notes || "",
      case1Data: {
        sub_item_id: "",
        cause_id: "",
        spec_id: "",
        quantity: 1,
        unit_price: 0,
        photos: [],
        inclusion_sub_item_ids: [],
      },
      case2Data: {
        items: [
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] },
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] },
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] },
        ],
      },
    };

    if (caseType === "case1") {
      const item = orderedIssueItems(issue)[0];
      const photos = orderedIssuePhotos(issue).map((p) => p.photo_url);
      form.case1Data = {
        sub_item_id: item?.sub_item_id || "",
        cause_id: item?.cause_id || item?.causes?.id || "",
        spec_id: item?.spec_id || item?.specs?.id || "",
        quantity: item?.quantity || 1,
        unit_price: item?.unit_price ?? item?.sub_items?.unit_price ?? 0,
        photos: [...photos, "", "", ""].slice(0, Math.max(3, photos.length)),
        inclusion_sub_item_ids: getInclusionIds(item),
        custom_label: item?.custom_label || "",
        custom_sub_name: item?.custom_sub_name || "",
        custom_unit: item?.custom_unit || "",
        custom_cause: item?.custom_cause || "",
        custom_spec: item?.custom_spec || "",
      };
    } else {
      const items = orderedIssueItems(issue);
      const photos = orderedIssuePhotos(issue);
      form.case2Data = {
        items: [0, 1, 2].map((idx) => ({
          sub_item_id: items[idx]?.sub_item_id || "",
          cause_id: items[idx]?.cause_id || items[idx]?.causes?.id || "",
          spec_id: items[idx]?.spec_id || items[idx]?.specs?.id || "",
          quantity: items[idx]?.quantity || 1,
          unit_price: items[idx]?.unit_price ?? items[idx]?.sub_items?.unit_price ?? 0,
          photo: photos[idx]?.photo_url || "",
          inclusion_sub_item_ids: getInclusionIds(items[idx]),
          custom_label: items[idx]?.custom_label || "",
          custom_sub_name: items[idx]?.custom_sub_name || "",
          custom_unit: items[idx]?.custom_unit || "",
          custom_cause: items[idx]?.custom_cause || "",
          custom_spec: items[idx]?.custom_spec || "",
        })),
      };
    }

    setCurrentIssue(form);
    setEditingIssueId(issue.id);
    setIssueDialogMode("edit");
    setIsIssueDialogOpen(true);
  };

  const buildCase1ItemInput = (): IssueItemInput => ({
    sub_item_id: currentIssue.case1Data.sub_item_id,
    cause_id: normalizeOptionalId(currentIssue.case1Data.cause_id),
    spec_id: normalizeOptionalId(currentIssue.case1Data.spec_id),
    quantity: Number(currentIssue.case1Data.quantity),
    unit_price: Number(currentIssue.case1Data.unit_price),
    inclusion_sub_item_ids: currentIssue.case1Data.inclusion_sub_item_ids,
    custom_label: currentIssue.case1Data.custom_label || null,
    custom_sub_name: currentIssue.case1Data.custom_sub_name || null,
    custom_unit: currentIssue.case1Data.custom_unit || null,
    custom_cause: currentIssue.case1Data.custom_cause || null,
    custom_spec: currentIssue.case1Data.custom_spec || null,
  });

  const buildCase2ItemInputs = (): IssueItemInput[] =>
    currentIssue.case2Data.items.map((item) => ({
      sub_item_id: item.sub_item_id,
      cause_id: normalizeOptionalId(item.cause_id),
      spec_id: normalizeOptionalId(item.spec_id),
      quantity: Number(item.quantity),
      unit_price: Number(item.unit_price),
      inclusion_sub_item_ids: item.inclusion_sub_item_ids,
      custom_label: item.custom_label || null,
      custom_sub_name: item.custom_sub_name || null,
      custom_unit: item.custom_unit || null,
      custom_cause: item.custom_cause || null,
      custom_spec: item.custom_spec || null,
    }));

  const handleSaveIssue = async () => {
    if (isSavingIssue) return;
    if (!report || !id || typeof id !== "string") return;
    if (pendingUploads > 0) {
      alert("يرجى انتظار اكتمال رفع الصور قبل الحفظ");
      return;
    }
    if (!validateIssue()) return;

    try {
      setIsSavingIssue(true);
      if (issueDialogMode === "create") {
        const issueData: IssueInsert = {
          report_id: report.id,
          main_item_id: currentIssue.main_item_id,
          notes: currentIssue.notes || "",
          issue_type: currentIssue.caseType === "case1" ? "single" : "multiple",
          ...({ team: activeTeam } as object),
        };

        const savedIssue = await issueService.createIssue(issueData);

        if (savedIssue) {
        if (currentIssue.caseType === "case1") {
          await issueService.insertIssueItems(savedIssue.id, [buildCase1ItemInput()]);

            await supabase.from("issue_photos").insert(
              currentIssue.case1Data.photos.filter(Boolean).map((photoUrl, photoIndex) => ({
                issue_id: savedIssue.id,
                photo_url: photoUrl,
                photo_order: photoIndex,
              })),
            );
          } else {
          await issueService.insertIssueItems(savedIssue.id, buildCase2ItemInputs());

            await supabase.from("issue_photos").insert(
              currentIssue.case2Data.items.map((item, itemIndex) => ({
                issue_id: savedIssue.id,
                photo_url: item.photo,
                photo_order: itemIndex,
              })),
            );
          }
        }
      } else if (issueDialogMode === "edit" && editingIssueId) {
        const updateData: IssueUpdate = {
          main_item_id: currentIssue.main_item_id,
          notes: currentIssue.notes || "",
          issue_type: currentIssue.caseType === "case1" ? "single" : "multiple",
          report_id: report.id,
        };

        await issueService.updateIssue(editingIssueId, updateData);

        // نحذف صور «قبل» فقط؛ صور «بعد التنفيذ» في التقرير الختامي تبقى
        const beforePhotoIds = (
          report.report_issues.find((issue) => issue.id === editingIssueId)?.issue_photos || []
        ).map((photo) => photo.id);
        if (beforePhotoIds.length > 0) {
          await supabase
            .from("issue_photos")
            .delete()
            .eq("issue_id", editingIssueId)
            .in("id", beforePhotoIds);
        }

        if (currentIssue.caseType === "case1") {
          await issueService.replaceIssueItems(editingIssueId, [buildCase1ItemInput()]);

          await supabase.from("issue_photos").insert(
            currentIssue.case1Data.photos.filter(Boolean).map((photoUrl, photoIndex) => ({
              issue_id: editingIssueId,
              photo_url: photoUrl,
              photo_order: photoIndex,
            })),
          );
        } else {
          await issueService.replaceIssueItems(editingIssueId, buildCase2ItemInputs());

          await supabase.from("issue_photos").insert(
            currentIssue.case2Data.items.map((item, itemIndex) => ({
              issue_id: editingIssueId,
              photo_url: item.photo,
              photo_order: itemIndex,
            })),
          );
        }
      }

      {
        const mainName =
          mainItems.find((m) => m.id === currentIssue.main_item_id)?.name_ar || "ملاحظة";
        await recordChange(editingIssueId ? `تعديل ملاحظة: ${mainName}` : `إضافة ملاحظة جديدة: ${mainName}`);
      }
      // Toggle saving state off before heavy reload to avoid a stuck button if the refresh is slow
      setIsSavingIssue(false);
      await loadReport(id);
      resetIssueForm();
      setIsIssueDialogOpen(false);
    } catch (error) {
      console.error("Failed to save issue", error);
      alert("حدث خطأ أثناء حفظ المشكلة");
    } finally {
      setIsSavingIssue(false);
    }
  };

  /** الأدمن يؤرشف في كل التقارير، والفني في تقاريره وحدها — ونفس القاعدة في RLS */
  const canArchiveItems =
    user?.role === "admin" || (!!report && report.technician_id === user?.id);

  const issueList = report?.report_issues || [];
  const totalItemsCount = issueList.reduce(
    (sum, issue) => sum + (issue.issue_items?.length || 0),
    0
  );
  const activeItemsCount = issueList.reduce(
    (sum, issue) => sum + activeIssueItems(issue).length,
    0
  );
  const archivedItemsCount = totalItemsCount - activeItemsCount;

  /**
   * أرشفة البند أو إرجاعه. تُستخدم حين يطلب المتبرع تقريراً بعدد بنود أقل:
   * البند يبقى محفوظاً بصوره وكمياته ويخرج من التقرير والإجمالي حتى يُرجَع.
   */
  const handleToggleItemArchive = async (item: IssueItem) => {
    if (!id || typeof id !== "string") return;

    if (!canArchiveItems) {
      toast({
        title: "غير مصرح",
        description: "أرشفة البنود متاحة للمدير أو لفني التقرير.",
        variant: "destructive",
      });
      return;
    }

    const archived = isItemArchived(item);
    const itemName = item.custom_sub_name || item.sub_items?.name_ar || "البند";

    try {
      setArchivingItemId(item.id);
      await issueService.setItemArchived(item.id, !archived);
      await recordChange(`${archived ? "إرجاع" : "أرشفة"} بند: ${itemName}`);
      await loadReport(id);
      toast({
        title: archived ? "تم إرجاع البند" : "تم أرشفة البند",
        description: archived
          ? `${itemName} عاد إلى التقرير وإلى الإجمالي.`
          : `${itemName} خرج من التقرير والإجمالي، وبإمكانك إرجاعه في أي وقت.`,
      });
    } catch (error) {
      console.error("Failed to toggle item archive", error);
      toast({
        title: "تعذّر تحديث الأرشفة",
        description: "حاول مرة أخرى.",
        variant: "destructive",
      });
    } finally {
      setArchivingItemId(null);
    }
  };

  /**
   * أرشفة المشكلة بكل بنودها أو إرجاعها. في حالة 1 هي البند الواحد، وفي حالة 2
   * تخرج البنود الثلاثة وصفحة صورها كاملة.
   */
  const handleToggleIssueArchive = async (issue: Issue) => {
    if (!id || typeof id !== "string") return;

    if (!canArchiveItems) {
      toast({
        title: "غير مصرح",
        description: "أرشفة البنود متاحة للمدير أو لفني التقرير.",
        variant: "destructive",
      });
      return;
    }

    const archived = isIssueFullyArchived(issue);
    const issueName = issue.main_items?.name_ar || "المشكلة";

    try {
      setArchivingIssueId(issue.id);
      await issueService.setIssueItemsArchived(issue.id, !archived);
      await recordChange(`${archived ? "إرجاع" : "أرشفة"} ملاحظة كاملة: ${issueName}`);
      await loadReport(id);
      toast({
        title: archived ? "تم إرجاع المشكلة" : "تم أرشفة المشكلة",
        description: archived
          ? `${issueName} عادت إلى التقرير وإلى الإجمالي.`
          : `${issueName} خرجت من التقرير بصورها وإجماليها، وبإمكانك إرجاعها في أي وقت.`,
      });
    } catch (error) {
      console.error("Failed to toggle issue archive", error);
      toast({
        title: "تعذّر تحديث الأرشفة",
        description: "حاول مرة أخرى.",
        variant: "destructive",
      });
    } finally {
      setArchivingIssueId(null);
    }
  };

  const handleDeleteIssue = async (issueId: string) => {
    if (!id || typeof id !== "string") return;
    const confirmDelete = window.confirm("هل أنت متأكد من حذف هذه المشكلة؟");
    if (!confirmDelete) return;

    try {
      console.log("Deleting issue", issueId);
      // Optimistic remove so UI reacts even لو تأخر الطلب
      setReport((prev) =>
        prev
          ? {
              ...prev,
              report_issues: (prev.report_issues || []).filter(
                (issue) => issue.id !== issueId
              ),
            }
          : prev
      );

      // Deleting the parent issue cascades to items/photos in DB
      const deletedName =
        report?.report_issues.find((issue) => issue.id === issueId)?.main_items?.name_ar || "ملاحظة";
      await issueService.deleteIssue(issueId);
      await recordChange(`حذف ملاحظة: ${deletedName}`);
      await loadReport(id);
      toast({
        title: "تم حذف المشكلة",
        description: "تم حذف البند والصور المرتبطة به.",
      });
    } catch (error) {
      console.error("Failed to delete issue", error);
      alert("حدث خطأ أثناء حذف المشكلة");
      // استرجع البيانات في حال فشل الحذف بعد الإزالة المتفائلة
      await loadReport(id);
    }
  };

  const handleDeleteReport = async () => {
    if (user?.role !== "admin") {
      toast({
        title: "غير مصرح",
        description: "حذف التقرير متاح للمدير فقط.",
        variant: "destructive",
      });
      return;
    }

    if (!id || typeof id !== "string") return;
    const confirmDelete = window.confirm("سيتم حذف التقرير بجميع بنوده وصوره، هل أنت متأكد؟");
    if (!confirmDelete) return;
    setIsDeleting(true);

    try {
      const issueIds = (report?.report_issues || []).map((issue) => issue.id);

      if (issueIds.length > 0) {
        await supabase.from("issue_items").delete().in("issue_id", issueIds);
        await supabase.from("issue_photos").delete().in("issue_id", issueIds);
        await supabase.from("report_issues").delete().in("id", issueIds);
      }

      await reportService.deleteReport(id);
      toast({
        title: "تم حذف التقرير",
        description: "تم حذف التقرير مع جميع البنود والصور المرتبطة.",
      });
      router.push("/dashboard");
    } catch (error) {
      console.error("Failed to delete report", error);
      alert("حدث خطأ أثناء حذف التقرير");
    } finally {
      setIsDeleting(false);
    }
  };

  const getSubItemPrice = (subItemId: string) =>
    subItems.find((s) => s.id === subItemId)?.unit_price || 0;
  const getCauseName = (id: string) => causes.find((c) => c.id === id)?.name_ar || "غير محدد";
  const getSpecName = (id: string) => specs.find((s) => s.id === id)?.name || "غير محدد";
  const normalizeOptionalId = (value: string) => (value === "__none__" || !value ? null : value);

  if (isLoading || isAuthLoading || !report) {
    return (
      <div className="flex justify-center items-center h-screen bg-gradient-to-br from-yaamur-secondary via-white to-yaamur-secondary/50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-yaamur-primary mx-auto mb-4"></div>
          <p className="text-yaamur-text-light">جاري التحميل...</p>
        </div>
      </div>
    );
  }

  const reportDate = new Date(report.report_date).toLocaleDateString("ar-SA", {
    year: "numeric",
    month: "long",
    day: "numeric"
  });

  const availableSubItems = subItems.filter((s) => s.main_item_id === currentIssue.main_item_id);
  const getAvailableCauses = (subItemId: string) =>
    causes.filter((c) => c.sub_item_id === subItemId);
  const getAvailableSpecs = (subItemId: string) =>
    specs.filter((s) => s.sub_item_id === subItemId);
  const case1AvailableCauses = getAvailableCauses(currentIssue.case1Data.sub_item_id);
  const case1AvailableSpecs = getAvailableSpecs(currentIssue.case1Data.sub_item_id);
  const isTechnicianUser = user?.role === "technician" || user?.role === "tech";
  const isReportCompleted = report.status === "completed";
  const isFinalReport = report.report_kind === "final";

  return (
    <div className="min-h-screen bg-gradient-to-br from-yaamur-secondary via-white to-yaamur-secondary/50 p-4 md:p-8" dir="rtl">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Hidden Report Template for PDF Generation */}
        <div style={{ position: "absolute", left: "-9999px", top: "-9999px" }}>
          <ReportTemplate
            ref={reportTemplateRef}
            report={report}
            reportDate={reportDate}
            includeTerms={includeTerms}
            hideCostDetails={hideCostDetails}
            hideOperationalExpense={hideOperationalExpense}
          />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="space-y-2">
            <Link href="/dashboard">
              <Button variant="outline" className="rounded-xl">
                <ArrowLeft className="w-4 h-4 ml-2" />
                العودة للتقارير
              </Button>
            </Link>
            <h1 className="text-2xl md:text-4xl font-bold text-yaamur-text">{report.mosques.name}</h1>
            <p className="text-yaamur-text-light">تعديل وطباعة التقرير</p>
          </div>
          <div className="flex gap-2">
            <Button 
              onClick={handlePrintPdf} 
              disabled={isGeneratingPDF}
              className="yaamur-button-primary h-12 px-6 rounded-xl"
            >
              <Download className="w-4 h-4 ml-2" />
              {isGeneratingPDF ? "جاري الإنشاء..." : "طباعة التقرير"}
            </Button>
            <Button 
              onClick={handleSaveChanges} 
              disabled={isSaving}
              variant="outline"
              className="h-12 px-6 rounded-xl"
            >
              <Save className="w-4 h-4 ml-2" />
              {isSaving ? "جاري الحفظ..." : "حفظ التغييرات"}
            </Button>
            {user?.role === "admin" && (
              <Button
                onClick={handleDeleteReport}
                disabled={isDeleting}
                variant="destructive"
                className="h-12 px-6 rounded-xl"
              >
                {isDeleting ? "جارٍ الحذف..." : "حذف التقرير"}
              </Button>
            )}
          </div>
        </div>

        {pendingUploads > 0 && (
          <div className="text-sm text-yaamur-primary bg-yaamur-secondary/40 border border-yaamur-secondary/60 rounded-lg px-3 py-2">
            جاري رفع الصور... ({pendingUploads})
          </div>
        )}

        {/* Main Content */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Mosque Info */}
          <div className="lg:col-span-1">
            <Card className="yaamur-card border-0 shadow-xl">
              <CardHeader>
                <CardTitle className="text-2xl flex items-center gap-2">
                  <Edit2 className="w-5 h-5 text-yaamur-primary" />
                  بيانات المسجد
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-yaamur-text-light">اسم المسجد</label>
                  <Input 
                    name="name" 
                    placeholder="اسم المسجد" 
                    value={report.mosques.name} 
                    onChange={handleMosqueChange}
                    className="h-12 rounded-xl"
                  />
                </div>
                
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-yaamur-text-light">اسم المشرف</label>
                  <Input 
                    name="supervisor_name" 
                    placeholder="اسم المشرف" 
                    value={report.mosques.supervisor_name} 
                    onChange={handleMosqueChange}
                    className="h-12 rounded-xl"
                  />
                </div>
                
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-yaamur-text-light">جوال المشرف</label>
                  <Input 
                    name="supervisor_phone" 
                    placeholder="جوال المشرف" 
                    value={report.mosques.supervisor_phone} 
                    onChange={handleMosqueChange}
                    className="h-12 rounded-xl"
                  />
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-yaamur-text-light">الحي</label>
                    <Input 
                      name="district" 
                      placeholder="الحي" 
                      value={report.mosques.district} 
                      onChange={handleMosqueChange}
                      className="h-12 rounded-xl"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-yaamur-text-light">المدينة</label>
                    <Input 
                      name="city" 
                      placeholder="المدينة" 
                      value={report.mosques.city} 
                      onChange={handleMosqueChange}
                      className="h-12 rounded-xl"
                    />
                  </div>
                </div>

                {report.mosques.main_photo_url && (
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-yaamur-text-light">صورة المسجد</label>
                    <div className="relative w-full h-48 rounded-xl overflow-hidden border-2 border-yaamur-secondary group">
                      <Image
                        src={report.mosques.main_photo_url}
                        alt="Mosque main photo"
                        fill
                        className="object-cover"
                        sizes="(max-width: 1024px) 100vw, 50vw"
                      />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isUploadingMosquePhoto}
                          onClick={() => mosquePhotoInputRef.current?.click()}
                          className="bg-white text-yaamur-primary hover:bg-gray-100 font-semibold"
                        >
                          {isUploadingMosquePhoto ? "جاري الرفع..." : "تغيير الصورة"}
                        </Button>
                      </div>
                    </div>
                    <input
                      ref={mosquePhotoInputRef}
                      type="file"
                      accept={ACCEPTED_IMAGE_INPUT}
                      className="hidden"
                      onChange={handleMosquePhotoChange}
                    />

                    <div className="h-12 px-4 rounded-xl border border-yaamur-secondary/70 bg-white/80 flex items-center justify-between gap-2">
                      <Label htmlFor="include-terms" className="text-sm text-yaamur-text">
                        إضافة الشروط والأحكام
                      </Label>
                      <div className="flex items-center gap-2">
                        <Switch
                          id="include-terms"
                          checked={includeTerms}
                          onCheckedChange={setIncludeTerms}
                          aria-label="إضافة الشروط والأحكام"
                        />
                        <span className="text-xs font-semibold text-yaamur-text-light min-w-[32px] text-center">
                          {includeTerms ? "ON" : "OFF"}
                        </span>
                      </div>
                    </div>

                    <div className="h-12 px-4 rounded-xl border border-yaamur-secondary/70 bg-white/80 flex items-center justify-between gap-2">
                      <Label htmlFor="hide-cost-details" className="text-sm text-yaamur-text">
                        إخفاء تفاصيل التكلفة
                      </Label>
                      <div className="flex items-center gap-2">
                        <Switch
                          id="hide-cost-details"
                          checked={hideCostDetails}
                          onCheckedChange={setHideCostDetails}
                          aria-label="إخفاء تفاصيل التكلفة"
                        />
                        <span className="text-xs font-semibold text-yaamur-text-light min-w-[32px] text-center">
                          {hideCostDetails ? "ON" : "OFF"}
                        </span>
                      </div>
                    </div>

                    <div className="h-12 px-4 rounded-xl border border-yaamur-secondary/70 bg-white/80 flex items-center justify-between gap-2">
                      <Label htmlFor="hide-operational-expense" className="text-sm text-yaamur-text">
                        إخفاء المصروفات التشغيلية
                      </Label>
                      <div className="flex items-center gap-2">
                        <Switch
                          id="hide-operational-expense"
                          checked={hideOperationalExpense}
                          onCheckedChange={setHideOperationalExpense}
                          aria-label="إخفاء المصروفات التشغيلية"
                        />
                        <span className="text-xs font-semibold text-yaamur-text-light min-w-[32px] text-center">
                          {hideOperationalExpense ? "ON" : "OFF"}
                        </span>
                      </div>
                    </div>

                    {(isTechnicianUser || user?.role === "admin") && (
                      <Button
                        type="button"
                        onClick={handleMarkReportCompleted}
                        disabled={isMarkingReportCompleted || isReportCompleted}
                        className={`w-full h-12 rounded-xl ${
                          isReportCompleted
                            ? "bg-green-600 text-white hover:bg-green-600"
                            : "bg-green-600 text-white hover:bg-green-700"
                        }`}
                      >
                        {isMarkingReportCompleted
                          ? "جاري اعتماد التقرير..."
                          : isReportCompleted
                            ? "تم اعتماد التقرير ✓"
                            : report.completed_at
                              ? "اعتماد التعديلات وإرسالها"
                              : isFinalReport
                              ? "تم الانتهاء من التقرير الختامي"
                              : "تم الانتهاء من تقرير المعاينة"}
                      </Button>
                    )}

                    {isReportCompleted && !isFinalReport && (
                      <Button
                        type="button"
                        onClick={handleOpenFinalReport}
                        disabled={isOpeningFinalReport}
                        className="w-full h-12 rounded-xl bg-purple-700 text-white hover:bg-purple-800"
                      >
                        {isOpeningFinalReport
                          ? "جاري تجهيز التقرير الختامي..."
                          : finalReportId
                            ? "فتح التقرير الختامي"
                            : "اذهب إلى التقرير الختامي"}
                      </Button>
                    )}

                    {isFinalReport && report.source_report_id && (
                      <Link href={`/field/report/${report.source_report_id}`} className="block">
                        <Button type="button" variant="outline" className="w-full h-12 rounded-xl">
                          الرجوع لتقرير المعاينة
                        </Button>
                      </Link>
                    )}

                    <div className="rounded-xl border border-yaamur-secondary/70 bg-white/80 p-3 space-y-2">
                      <div className="text-sm text-yaamur-text">ختم / شعار في التقرير (اختياري)</div>
                      {savedStamps.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {savedStamps.map((stamp) => {
                            const selected = report.stamp_url === stamp.url;
                            return (
                              <div key={stamp.id} className="relative">
                                <button
                                  type="button"
                                  onClick={() => (selected ? handleRemoveStamp() : applyStamp(stamp.url, stamp.name))}
                                  className={`flex flex-col items-center gap-1 rounded-lg border-2 bg-white p-1.5 w-20 ${selected ? "border-yaamur-primary" : "border-transparent hover:border-yaamur-secondary-dark"}`}
                                  title={selected ? "إزالة من التقرير" : "إضافة للتقرير"}
                                >
                                  <div className="relative h-10 w-16">
                                    <Image src={stamp.url} alt={stamp.name} fill className="object-contain" sizes="64px" />
                                  </div>
                                  <span className="text-[11px] truncate w-full text-center">{stamp.name}</span>
                                </button>
                                {user?.role === "admin" && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSavedStamp(stamp.id)}
                                    className="absolute -top-1.5 -left-1.5 h-5 w-5 rounded-full bg-red-500 text-white text-xs leading-5"
                                    title="حذف من المحفوظات"
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {report.stamp_url && !savedStamps.some((stamp) => stamp.url === report.stamp_url) && (
                        <div className="flex items-center gap-3">
                          <div className="relative h-12 w-20 rounded border bg-white">
                            <Image src={report.stamp_url} alt="الختم" fill className="object-contain" sizes="80px" />
                          </div>
                          <Button type="button" variant="outline" size="sm" className="text-red-600" onClick={handleRemoveStamp}>
                            إزالة
                          </Button>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <Input
                          value={newStampName}
                          onChange={(e) => setNewStampName(e.target.value)}
                          placeholder="اسم الختم الجديد (مثل إحسان)"
                          className="h-10 rounded-xl text-sm"
                        />
                        <Button type="button" variant="outline" className="h-10 rounded-xl shrink-0" onClick={() => stampInputRef.current?.click()} disabled={isUploadingStamp}>
                          {isUploadingStamp ? "جاري الرفع..." : "رفع ختم"}
                        </Button>
                      </div>
                      <input ref={stampInputRef} type="file" accept={ACCEPTED_IMAGE_INPUT} className="hidden" onChange={handleStampChange} />
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      disabled={isUploadingMapPhoto}
                      onClick={() => mapPhotoInputRef.current?.click()}
                      className="w-full h-12 rounded-xl"
                    >
                      {isUploadingMapPhoto ? "جاري رفع صورة الموقع..." : "تغيير صورة الموقع الجوية"}
                    </Button>
                    <input
                      ref={mapPhotoInputRef}
                      type="file"
                      accept={ACCEPTED_IMAGE_INPUT}
                      className="hidden"
                      onChange={handleMapPhotoChange}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Issues List */}
                  {/* Issues List */}
          <div className="lg:col-span-2">
            {isAdminUser && (
              <div className="mb-3 space-y-2 rounded-2xl bg-white p-2 shadow">
                {/* المستوى الأول: الفريق */}
                <div className="flex gap-2">
                  {TEAMS.map((t) => {
                    const st = t === "madara"
                      ? (rawReport as { madara_status?: string | null } | null)?.madara_status || "draft"
                      : report.report_kind === "final" ? null : rawReport?.status || "draft";
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => switchView(t, report.report_kind === "final" ? "final" : "inspection")}
                        className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                          activeTeam === t ? "bg-yaamur-primary text-white shadow" : "bg-gray-50 text-yaamur-text hover:bg-gray-100"
                        }`}
                      >
                        {t === "madara" ? "🏢 مدارة" : "👷 الفني"}
                        {report.report_kind !== "final" && st && (
                          <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${activeTeam === t ? "bg-white/20" : st === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-orange-50 text-orange-700"}`}>
                            {st === "completed" ? "مكتمل" : "جاري العمل"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {/* المستوى الثاني: نوع التقرير */}
                <div className="flex gap-2">
                  {(["inspection", "final"] as const).map((k) => {
                    const on = (report.report_kind === "final" ? "final" : "inspection") === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => switchView(activeTeam, k)}
                        className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${
                          on ? (k === "final" ? "bg-violet-700 text-white" : "bg-yaamur-primary/90 text-white") : "border border-gray-200 text-yaamur-text hover:bg-gray-50"
                        }`}
                      >
                        {k === "final" ? "التقرير الختامي" : "تقرير المعاينة"} — {TEAM_LABEL[activeTeam]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <Card className="yaamur-card border-0 shadow-xl">
              <CardHeader className="flex items-center justify-between">
                <CardTitle className="text-2xl">
                 الملاحظات ({report.report_issues?.length || 0})
                  {archivedItemsCount > 0 && (
                    <span className="block mt-1 text-sm font-normal text-yaamur-text-light">
                      {activeItemsCount} من {totalItemsCount} بنداً في التقرير — {archivedItemsCount} مؤرشف
                    </span>
                  )}
                </CardTitle>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openAddIssueDialog}
                  className="rounded-xl flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  إضافة مشكلة
                </Button>
              </CardHeader>

              <CardContent className="space-y-4">
                {report.report_issues && report.report_issues.length > 0 ? (
                  report.report_issues.map((issue, index) => (
                    <Card
                      key={issue.id}
                      className={
                        isIssueFullyArchived(issue)
                          ? "border-2 border-dashed border-gray-300 bg-gray-50"
                          : "border-2 border-yaamur-secondary-dark"
                      }
                    >
                      <CardHeader>
                        <div className="flex justify-between items-start">
                          <CardTitle className="flex-1 text-lg">
                            <span className="text-yaamur-primary">مشكلة #{index + 1}:</span>
                            <span className="mr-2">{issue.main_items.name_ar}</span>
                          </CardTitle>
                          <div className="flex items-center gap-2">
                            {isIssueFullyArchived(issue) && (
                              <span className="text-xs bg-gray-200 text-gray-500 px-2 py-1 rounded-full">
                                مؤرشفة
                              </span>
                            )}
                            <span className="text-sm bg-yaamur-secondary px-3 py-1 rounded-full">
                              {issue.issue_type === "single" ? "حالة 1" : "حالة 2"}
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditIssueDialog(issue)}
                              className="rounded-xl"
                            >
                              تعديل
                            </Button>
                            {canArchiveItems && (
                              <Button
                                variant="ghost"
                                size="icon"
                                title={
                                  isIssueFullyArchived(issue)
                                    ? "إرجاع المشكلة إلى التقرير"
                                    : "أرشفة المشكلة: تخرج من التقرير والإجمالي"
                                }
                                disabled={archivingIssueId === issue.id}
                                onClick={() => handleToggleIssueArchive(issue)}
                                className={
                                  isIssueFullyArchived(issue)
                                    ? "text-yaamur-primary hover:bg-yaamur-secondary"
                                    : "text-yaamur-text-light hover:text-yaamur-primary hover:bg-yaamur-secondary"
                                }
                              >
                                {isIssueFullyArchived(issue) ? (
                                  <ArchiveRestore className="w-4 h-4" />
                                ) : (
                                  <Archive className="w-4 h-4" />
                                )}
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDeleteIssue(issue.id)}
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                      </CardHeader>

                      <CardContent className="space-y-4">
                        {issue.notes && (
                          <div>
                            <h5 className="font-semibold text-yaamur-text mb-2">ملاحظات:</h5>
                            <p className="text-yaamur-text-light">{issue.notes}</p>
                          </div>
                        )}

                        <div>
                          <h5 className="font-semibold text-yaamur-text mb-2">البنود الفرعية:</h5>
                          <div className="space-y-2">
                            {orderedIssueItems(issue).map((item) => {
                              const archived = isItemArchived(item);

                              return (
                                <div
                                  key={item.id}
                                  className={`flex justify-between items-center gap-3 rounded-lg ${
                                    archived
                                      ? "bg-gray-100 border border-dashed border-gray-300 px-2.5 py-1.5 text-gray-400"
                                      : "bg-yaamur-secondary p-3"
                                  }`}
                                >
                                  <div className={archived ? "text-xs" : undefined}>
                                    <div className="font-medium flex items-center gap-2">
                                      {subItemCaption(item)}
                                      {archived && (
                                        <span className="text-[10px] bg-gray-200 text-gray-500 px-1.5 py-0.5 rounded-full">
                                          مؤرشف
                                        </span>
                                      )}
                                    </div>
                                    {sortedInclusions(item).length > 0 && (
                                      <ul
                                        className={`mt-1 space-y-0.5 text-xs ${
                                          archived ? "text-gray-400" : "text-yaamur-text-light"
                                        }`}
                                      >
                                        {sortedInclusions(item).map((inclusion) => (
                                          <li key={inclusion.id}>
                                            • {inclusion.sub_items?.name_ar || "بند غير معروف"}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                  <div
                                    className={`flex items-center gap-4 ${
                                      archived
                                        ? "text-xs text-gray-400"
                                        : "text-sm text-yaamur-text-light"
                                    }`}
                                  >
                                    <span>الكمية: {item.quantity}</span>
                                    <span>الوحدة: {item.sub_items.unit_ar}</span>
                                    <span
                                      className={archived ? "font-bold" : "font-bold text-yaamur-primary"}
                                    >
                                      {formatCurrency((item.unit_price ?? item.sub_items.unit_price) ?? 0)} ريال
                                    </span>
                                    {canArchiveItems && issue.issue_items.length > 1 && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        title={
                                          archived
                                            ? "إرجاع البند إلى التقرير"
                                            : "أرشفة البند: يخرج من التقرير والإجمالي"
                                        }
                                        disabled={archivingItemId === item.id}
                                        onClick={() => handleToggleItemArchive(item)}
                                        className={
                                          archived
                                            ? "h-7 w-7 text-gray-500 hover:text-yaamur-primary"
                                            : "h-8 w-8 text-yaamur-text-light hover:text-yaamur-primary"
                                        }
                                      >
                                        {archived ? (
                                          <ArchiveRestore className="w-4 h-4" />
                                        ) : (
                                          <Archive className="w-4 h-4" />
                                        )}
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {issue.issue_photos && issue.issue_photos.length > 0 && (
                          <div>
                            <h5 className="font-semibold text-yaamur-text mb-2">
                              الصور ({issue.issue_photos.length})
                            </h5>
                            <div className="grid grid-cols-3 gap-2">
                              {(() => {
                                // صورة البند المؤرشف لا تظهر في التقرير، فتُعرض هنا باهتة
                                const excludedIds = archivedPhotoIds(issue);

                                return orderedIssuePhotos(issue).map((photo) => {
                                  const excluded = excludedIds.has(photo.id);

                                  return (
                                    <a
                                      key={photo.id}
                                      href={photo.photo_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={excluded ? "مستثناة من التقرير: بندها مؤرشف" : undefined}
                                    >
                                      <div
                                        className={`relative h-28 md:h-32 rounded-lg overflow-hidden cursor-pointer ${
                                          excluded
                                            ? "border border-dashed border-gray-300 opacity-40 grayscale"
                                            : "border-2 border-yaamur-secondary"
                                        }`}
                                      >
                                        <Image
                                          src={photo.photo_url}
                                          alt="Issue photo"
                                          fill
                                          className="object-cover"
                                          sizes="(max-width: 768px) 100vw, 33vw"
                                        />
                                      </div>
                                    </a>
                                  );
                                });
                              })()}
                            </div>
                          </div>
                        )}

                        {isFinalReport && !isIssueFullyArchived(issue) && issue.issue_photos && issue.issue_photos.length > 0 && (
                          <div className="mt-4 rounded-xl border-2 border-purple-200 bg-purple-50/40 p-3">
                            <h5 className="font-semibold text-purple-800 mb-1">
                              صور قبل وأثناء وبعد التنفيذ
                            </h5>
                            <p className="text-xs text-yaamur-text-light mb-3">صور «أثناء» اختيارية</p>
                            <div className="space-y-3">
                              {orderedIssuePhotos(issue).map((photo, photoIndex) => {
                                const during = (issue.issue_during_photos || []).find(
                                  (p) => p.photo_order === photo.photo_order
                                );
                                const after = (issue.issue_after_photos || []).find(
                                  (p) => p.photo_order === photo.photo_order
                                );
                                const cell = (
                                  label: string,
                                  url: string | undefined,
                                  phase: "during" | "after" | null
                                ) => {
                                  const key = `${issue.id}:${photo.photo_order}:${phase}`;
                                  const inputId = `ph-${key}`;
                                  return (
                                    <div className="space-y-1">
                                      <div className="text-xs text-yaamur-text-light">{label}</div>
                                      <div className="relative h-24 rounded-lg overflow-hidden border border-dashed border-purple-300 bg-white flex items-center justify-center">
                                        {url ? (
                                          <Image src={url} alt={label} fill className="object-cover" sizes="25vw" />
                                        ) : (
                                          <span className="text-xs text-gray-400">لا توجد</span>
                                        )}
                                      </div>
                                      {phase && (
                                        <>
                                          <label
                                            htmlFor={inputId}
                                            className="block text-center text-xs cursor-pointer rounded-lg bg-purple-700 text-white py-1.5 hover:bg-purple-800"
                                          >
                                            {uploadingAfterKey === key ? "جاري الرفع..." : url ? "تغيير" : "رفع"}
                                          </label>
                                          <input
                                            id={inputId}
                                            type="file"
                                            accept={ACCEPTED_IMAGE_INPUT}
                                            className="hidden"
                                            disabled={uploadingAfterKey !== null}
                                            onChange={(e) => handleAfterPhotoChange(e, issue.id, photo.photo_order, phase)}
                                          />
                                          {phase === "during" && url && (
                                            <button
                                              type="button"
                                              onClick={() => handleRemoveDuringPhoto(issue.id, photo.photo_order)}
                                              className="block w-full text-center text-xs text-red-600 hover:underline"
                                            >
                                              حذف
                                            </button>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  );
                                };
                                return (
                                  <div key={photo.id} className="rounded-lg bg-white/70 p-2">
                                    <div className="text-xs font-semibold text-purple-800 mb-1">صورة {photoIndex + 1}</div>
                                    <div className="grid grid-cols-3 gap-2">
                                      {cell("قبل", photo.photo_url, null)}
                                      {cell("أثناء (اختياري)", during?.photo_url, "during")}
                                      {cell("بعد", after?.photo_url, "after")}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))
                ) : (
                  <div className="text-center py-12">
                    <p className="text-yaamur-text-light text-lg">
                      لا توجد مشاكل مسجلة لهذا التقرير.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Live report preview (same layout as printed PDF) */}
        <div className="mt-10 bg-white/70 border border-yaamur-secondary/40 rounded-2xl shadow-xl p-4">
          <h2 className="text-xl font-bold mb-4 text-yaamur-text">معاينة التقرير (تحديث مباشر)</h2>
          <p className="text-sm text-yaamur-text-light mb-4">
            يتم تحديث المعاينة مباشرة عند تعديل بيانات المسجد أو الحالات، وهي نفس الصفحة التي تُطبع في ملف الـ PDF.
          </p>
          <div className="overflow-auto border border-yaamur-secondary/30 rounded-xl bg-neutral-100 flex justify-center">
            <ReportTemplate
              report={report}
              reportDate={reportDate}
              includeTerms={includeTerms}
              hideCostDetails={hideCostDetails}
              hideOperationalExpense={hideOperationalExpense}
            />
          </div>
        </div>

        {/*  Dialog */}
                <Dialog open={isIssueDialogOpen} onOpenChange={setIsIssueDialogOpen}>
  <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" dir="rtl">
    <DialogHeader>
      <DialogTitle className="text-2xl">
        {issueDialogMode === "create" ? "إضافة مشكلة جديدة" : "تعديل المشكلة"}
      </DialogTitle>
    </DialogHeader>

    <div className="space-y-6 py-4">
      {/* البند الرئيسي */}
      <div className="space-y-2">
        <Label className="text-base font-semibold">البند الرئيسي *</Label>
        <Select
          value={currentIssue.main_item_id}
          onValueChange={(value) =>
            setCurrentIssue((prev) => ({
              ...prev,
              main_item_id: value,
              case1Data: {
                ...prev.case1Data,
                sub_item_id: "",
                cause_id: "",
                spec_id: "",
                unit_price: "",
              },
              case2Data: {
                items: prev.case2Data.items.map((item) => ({
                  ...item,
                  sub_item_id: "",
                  cause_id: "",
                  spec_id: "",
                  unit_price: "",
                })),
              },
            }))
          }
        >
          <SelectTrigger className="h-12 text-base rounded-xl">
            <SelectValue placeholder="اختر البند الرئيسي" />
          </SelectTrigger>
          <SelectContent>
            {mainItems.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name_ar}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* نوع الحالة */}
      <div className="space-y-2">
        <Label className="text-base font-semibold">نوع الحالة *</Label>
        <RadioGroup
          value={currentIssue.caseType}
          onValueChange={(value) =>
            setCurrentIssue({ ...currentIssue, caseType: value as IssueCase })
          }
          className="space-y-3"
        >
          <div className="flex items-center space-x-2 space-x-reverse border-2 border-yaamur-secondary-dark rounded-xl p-4">
            <RadioGroupItem value="case1" id="case1" />
            <Label htmlFor="case1" className="flex-1 cursor-pointer">
              <div className="font-bold">حالة 1</div>
              <div className="text-sm text-yaamur-text-light">
                بند فرعي واحد + كمية + 3 صور أو أكثر
              </div>
            </Label>
          </div>
          <div className="flex items-center space-x-2 space-x-reverse border-2 border-yaamur-secondary-dark rounded-xl p-4">
            <RadioGroupItem value="case2" id="case2" />
            <Label htmlFor="case2" className="flex-1 cursor-pointer">
              <div className="font-bold">حالة 2</div>
              <div className="text-sm text-yaamur-text-light">
                3 بنود فرعية، لكل بند كمية وصورة
              </div>
            </Label>
          </div>
        </RadioGroup>
      </div>

      {/* حالة 1 */}
      {currentIssue.caseType === "case1" ? (
        <>
          <div className="space-y-2">
            <Label className="text-base font-semibold">البند الفرعي *</Label>
        <WriteOrSelect value={currentIssue.case1Data.custom_sub_name || ""} onChange={(v) => setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, custom_sub_name: v } })} enabled={!!currentIssue.main_item_id} placeholder="اكتب اسم البند بطريقتك" onEnterWrite={() => { const ph = availableSubItems.find((s) => !isRegularSubItem(s)); if (!ph) { alert("خيار الكتابة لهذا البند غير جاهز، اختر من القائمة"); return; } setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, sub_item_id: ph.id, cause_id: "__none__", spec_id: "__none__" } }) }} onExitWrite={() => setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, sub_item_id: "", custom_unit: "" } })} extra={<Input value={currentIssue.case1Data.custom_unit || ""} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, custom_unit: e.target.value } })} placeholder="الوحدة (مثل: م² أو عدد أو متر طولي)" className="h-10 rounded-lg text-sm" />}>
        <Select
          value={currentIssue.case1Data.sub_item_id}
          onValueChange={(value) => {
            const availableCauses = getAvailableCauses(value);
            const availableSpecs = getAvailableSpecs(value);
            setCurrentIssue({
              ...currentIssue,
              case1Data: {
                ...currentIssue.case1Data,
                sub_item_id: value,
                cause_id: availableCauses.length === 0 ? "__none__" : "",
                spec_id: availableSpecs.length === 0 ? "__none__" : "",
                unit_price: "",
                inclusion_sub_item_ids: [],
              },
            });
          }}
          disabled={!currentIssue.main_item_id}
        >
              <SelectTrigger className="h-12 text-base rounded-xl">
                <SelectValue placeholder="اختر البند الفرعي" />
              </SelectTrigger>
              <SelectContent>
                {availableSubItems.filter(isRegularSubItem).map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                            {item.name_ar} ({item.unit_ar} - {item.unit_price} ريال)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
        </WriteOrSelect>
          </div>


          <div className="space-y-1">
            <Label className="text-sm font-semibold">صياغة الوصف في التقرير (اختياري)</Label>
            <SpellInput
              value={currentIssue.case1Data.custom_label || ""}
              onChange={(v) => setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, custom_label: v } })}
              placeholder={"مثال: توريد وتركيب فرش جديد لمصلى الرجال بسبب تهالك القديم"}
            />
            <p className="text-xs text-yaamur-text-light">اتركه فاضي ويُكتب تلقائياً: اسم البند + المسبب</p>
          </div>

          <div className="space-y-2">
            <Label className="text-base font-semibold">المسبب *</Label>
            <WriteOrSelect value={currentIssue.case1Data.custom_cause || ""} onChange={(v) => setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, custom_cause: v } })} enabled={!!currentIssue.case1Data.sub_item_id} placeholder="اكتب المسبب بطريقتك">
            <Select
              value={currentIssue.case1Data.cause_id}
              onValueChange={(value) =>
                setCurrentIssue({
                  ...currentIssue,
                  case1Data: { ...currentIssue.case1Data, cause_id: value },
                })
              }
              disabled={!currentIssue.case1Data.sub_item_id || case1AvailableCauses.length === 0}
            >
              <SelectTrigger className="h-12 text-base rounded-xl">
                <SelectValue placeholder={case1AvailableCauses.length === 0 ? "لا يوجد مسببات" : "اختر المسبب"} />
              </SelectTrigger>
              <SelectContent>
                {case1AvailableCauses.length === 0 ? (
                  <SelectItem value="__none__">لا يوجد</SelectItem>
                ) : (
                  case1AvailableCauses.map((cause) => (
                    <SelectItem key={cause.id} value={cause.id}>
                      {cause.name_ar}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            </WriteOrSelect>
          </div>

          <div className="space-y-2">
            <Label className="text-base font-semibold">المواصفات *</Label>
            <WriteOrSelect value={currentIssue.case1Data.custom_spec || ""} onChange={(v) => setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, custom_spec: v } })} enabled={!!currentIssue.case1Data.sub_item_id} placeholder="اكتب المواصفة بطريقتك">
            <Select
              value={currentIssue.case1Data.spec_id}
              onValueChange={(value) =>
                setCurrentIssue({
                  ...currentIssue,
                  case1Data: { ...currentIssue.case1Data, spec_id: value },
                })
              }
              disabled={!currentIssue.case1Data.sub_item_id || case1AvailableSpecs.length === 0}
            >
              <SelectTrigger className="h-12 text-base rounded-xl">
                <SelectValue placeholder={case1AvailableSpecs.length === 0 ? "لا توجد مواصفات" : "اختر المواصفة"} />
              </SelectTrigger>
              <SelectContent>
                {case1AvailableSpecs.length === 0 ? (
                  <SelectItem value="__none__">لا يوجد</SelectItem>
                ) : (
                  case1AvailableSpecs.map((spec) => (
                    <SelectItem key={spec.id} value={spec.id}>
                      {spec.name}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            </WriteOrSelect>
          </div>

          <div className="space-y-2">
            <Label className="text-base font-semibold">الكمية *</Label>
            <div className="flex gap-2">
            <Input
              type="number"
              min="1"
              value={currentIssue.case1Data.quantity}
              onChange={(e) =>
                setCurrentIssue({
                  ...currentIssue,
                  case1Data: {
                    ...currentIssue.case1Data,
                    quantity: e.target.value === "" ? "" : parseInt(e.target.value),
                  },
                })
              }
              className="h-12 text-base rounded-xl"
            />
            <MeasureButton
              onApply={(q) =>
                setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, quantity: q } })
              }
            />
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-base font-semibold">سعر الوحدة (ريال) *</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={currentIssue.case1Data.unit_price}
              onChange={(e) =>
                setCurrentIssue({
                  ...currentIssue,
                  case1Data: {
                    ...currentIssue.case1Data,
                    unit_price: e.target.value === "" ? "" : parseFloat(e.target.value),
                  },
                })
              }
              className="h-12 text-base rounded-xl"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-base font-semibold">
              الصور (3 صور على الأقل وحتى 9) *
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {case1PhotoSlots(currentIssue.case1Data.photos).map((index) => (
                <div key={index} className="space-y-2">
                  <Input
                    type="file"
                    accept={ACCEPTED_IMAGE_INPUT}
                    onChange={(e) => handleCase1PhotoUpload(e, index)}
                    className="text-sm rounded-xl"
                  />
                  {currentIssue.case1Data.photos[index] && (
                    <div className="relative w-full h-24 rounded-lg overflow-hidden border-2 border-yaamur-primary">
                      <Image
                        src={currentIssue.case1Data.photos[index]}
                        alt="Issue photo"
                        fill
                        className="object-cover"
                        sizes="(max-width: 768px) 100vw, 33vw"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        /* حالة 2 */
        <div className="space-y-4">
          <Label className="text-base font-semibold">البنود الفرعية *</Label>
          {currentIssue.case2Data.items.map((item, itemIndex) => (
            <Card key={itemIndex} className="border-2 border-yaamur-secondary-dark">
              <CardContent className="p-4 space-y-3">
                <h4 className="font-bold text-yaamur-primary">
                  البند {itemIndex + 1}
                </h4>

                <WriteOrSelect value={item.custom_sub_name || ""} onChange={(v) => { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], custom_sub_name: v }; setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } }); }} enabled={!!currentIssue.main_item_id} placeholder="اكتب اسم البند بطريقتك" onEnterWrite={() => { const ph = availableSubItems.find((s) => !isRegularSubItem(s)); if (!ph) { alert("خيار الكتابة لهذا البند غير جاهز، اختر من القائمة"); return; } { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], sub_item_id: ph.id, cause_id: "__none__", spec_id: "__none__" }; setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } }); } }} onExitWrite={() => { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], sub_item_id: "", custom_unit: "" }; setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } }); }} extra={<Input value={item.custom_unit || ""} onChange={(e: React.ChangeEvent<HTMLInputElement>) => { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], custom_unit: e.target.value }; setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } }); }} placeholder="الوحدة (مثل: م² أو عدد أو متر طولي)" className="h-10 rounded-lg text-sm" />}>
                <Select
                  value={item.sub_item_id}
                  onValueChange={(value) => {
                    const availableCauses = getAvailableCauses(value);
                    const availableSpecs = getAvailableSpecs(value);
                    const newItems = [...currentIssue.case2Data.items];
                    newItems[itemIndex].sub_item_id = value;
                    newItems[itemIndex].cause_id = availableCauses.length === 0 ? "__none__" : "";
                    newItems[itemIndex].spec_id = availableSpecs.length === 0 ? "__none__" : "";
                    newItems[itemIndex].unit_price = "";
                    newItems[itemIndex].inclusion_sub_item_ids = [];
                    setCurrentIssue({
                      ...currentIssue,
                      case2Data: { items: newItems },
                    });
                  }}
                  disabled={!currentIssue.main_item_id}
                >
                  <SelectTrigger className="h-10 text-sm rounded-lg">
                    <SelectValue placeholder="اختر البند الفرعي" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableSubItems.filter(isRegularSubItem).map((subItem) => (
                      <SelectItem key={subItem.id} value={subItem.id}>
                        {subItem.name_ar} ({subItem.unit_ar} - {subItem.unit_price} ريال)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                </WriteOrSelect>


          <div className="space-y-1">
            <Label className="text-sm font-semibold">صياغة الوصف في التقرير (اختياري)</Label>
            <SpellInput
              value={item.custom_label || ""}
              onChange={(v) => { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], custom_label: v }; setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } }); }}
              placeholder={"اكتب الصياغة اللي تبيها تطلع تحت الصورة"}
            />
            <p className="text-xs text-yaamur-text-light">اتركه فاضي ويُكتب تلقائياً: اسم البند + المسبب</p>
          </div>

                <WriteOrSelect value={item.custom_cause || ""} onChange={(v) => { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], custom_cause: v }; setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } }); }} enabled={!!item.sub_item_id} placeholder="اكتب المسبب بطريقتك">
                <Select
                  value={item.cause_id}
                  onValueChange={(value) => {
                    const newItems = [...currentIssue.case2Data.items];
                    newItems[itemIndex].cause_id = value;
                    setCurrentIssue({
                      ...currentIssue,
                      case2Data: { items: newItems },
                    });
                  }}
                  disabled={!item.sub_item_id || getAvailableCauses(item.sub_item_id).length === 0}
                >
                  <SelectTrigger className="h-10 text-sm rounded-lg">
                    <SelectValue
                      placeholder={
                        getAvailableCauses(item.sub_item_id).length === 0
                          ? "لا يوجد مسببات"
                          : "اختر المسبب"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {getAvailableCauses(item.sub_item_id).length === 0 ? (
                      <SelectItem value="__none__">لا يوجد</SelectItem>
                    ) : (
                      getAvailableCauses(item.sub_item_id).map((cause) => (
                        <SelectItem key={cause.id} value={cause.id}>
                          {cause.name_ar}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                </WriteOrSelect>

                <WriteOrSelect value={item.custom_spec || ""} onChange={(v) => { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], custom_spec: v }; setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } }); }} enabled={!!item.sub_item_id} placeholder="اكتب المواصفة بطريقتك">
                <Select
                  value={item.spec_id}
                  onValueChange={(value) => {
                    const newItems = [...currentIssue.case2Data.items];
                    newItems[itemIndex].spec_id = value;
                    setCurrentIssue({
                      ...currentIssue,
                      case2Data: { items: newItems },
                    });
                  }}
                  disabled={!item.sub_item_id || getAvailableSpecs(item.sub_item_id).length === 0}
                >
                  <SelectTrigger className="h-10 text-sm rounded-lg">
                    <SelectValue
                      placeholder={
                        getAvailableSpecs(item.sub_item_id).length === 0
                          ? "لا توجد مواصفات"
                          : "اختر المواصفة"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {getAvailableSpecs(item.sub_item_id).length === 0 ? (
                      <SelectItem value="__none__">لا يوجد</SelectItem>
                    ) : (
                      getAvailableSpecs(item.sub_item_id).map((spec) => (
                        <SelectItem key={spec.id} value={spec.id}>
                          {spec.name}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                </WriteOrSelect>

                <div className="flex gap-2">
                <Input
                  type="number"
                  min="1"
                  placeholder="الكمية"
                  value={item.quantity}
                  onChange={(e) => {
                    const newItems = [...currentIssue.case2Data.items];
                    newItems[itemIndex].quantity =
                      e.target.value === "" ? "" : parseInt(e.target.value);
                    setCurrentIssue({
                      ...currentIssue,
                      case2Data: { items: newItems },
                    });
                  }}
                  className="h-10 text-sm rounded-lg"
                />
                <MeasureButton
                  onApply={(q) => {
                    const newItems = [...currentIssue.case2Data.items];
                    newItems[itemIndex] = { ...newItems[itemIndex], quantity: q };
                    setCurrentIssue({ ...currentIssue, case2Data: { items: newItems } });
                  }}
                />
                </div>

                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="سعر الوحدة"
                  value={item.unit_price}
                  onChange={(e) => {
                    const newItems = [...currentIssue.case2Data.items];
                    newItems[itemIndex].unit_price =
                      e.target.value === "" ? "" : parseFloat(e.target.value);
                    setCurrentIssue({
                      ...currentIssue,
                      case2Data: { items: newItems },
                    });
                  }}
                  className="h-10 text-sm rounded-lg"
                />

                <div className="space-y-2">
                  <Input
                    type="file"
                    accept={ACCEPTED_IMAGE_INPUT}
                    onChange={(e) => handleCase2PhotoUpload(e, itemIndex)}
                    className="text-sm rounded-lg"
                  />
                  {item.photo && (
                    <div className="relative w-full h-24 rounded-lg overflow-hidden border-2 border-yaamur-primary">
                      <Image
                        src={item.photo}
                        alt="Issue item photo"
                        fill
                        className="object-cover"
                        sizes="(max-width: 768px) 100vw, 33vw"
                      />
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* الملاحظات */}
      <div className="space-y-2">
        <Label className="text-base font-semibold">الملاحظات (اختياري)</Label>
        <Input
          placeholder="أضف أي ملاحظات إضافية عن المشكلة"
          value={currentIssue.notes}
          onChange={(e) =>
            setCurrentIssue({ ...currentIssue, notes: e.target.value })
          }
          className="h-12 text-base rounded-xl"
        />
      </div>
    </div>

    <DialogFooter className="flex gap-2">
      <Button
        variant="outline"
        onClick={() => setIsIssueDialogOpen(false)}
        className="flex-1 h-12 text-base rounded-xl"
      >
        إلغاء
      </Button>
      <Button
        onClick={handleSaveIssue}
        disabled={pendingUploads > 0 || isSavingIssue}
        className="flex-1 yaamur-button-primary h-12 text-base rounded-xl"
      >
        {isSavingIssue ? "جاري الحفظ..." : "حفظ المشكلة"}
      </Button>
    </DialogFooter>
  </DialogContent>
</Dialog>
          
        </div>
      </div>
  );
}
