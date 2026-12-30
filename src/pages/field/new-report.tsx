import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { MeasureButton } from "@/components/MeasureButton";
import { SpellInput } from "@/components/SpellInput";
import { WriteOrSelect, isRegularSubItem } from "@/components/WriteOrSelect";
import { isAtHeadquarters, isFieldTechnician, NOT_AT_MOSQUE_MESSAGE } from "@/lib/siteLocation";
import { useRouter } from "next/router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Building2, Plus, AlertTriangle, Navigation, Trash2, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Cause, MainItem, Spec, SubItem } from "@/types";
import type { Database } from "@/integrations/supabase/types";
import { itemService } from "@/services/itemService";
import { mosqueService } from "@/services/mosqueService";
import { reportService } from "@/services/reportService";
import { issueService } from "@/services/issueService";
import { supabase } from "@/integrations/supabase/client";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import Image from "next/image";

type MosqueInsert = Database["public"]["Tables"]["mosques"]["Insert"];

type IssueCase = "case1" | "case2";
type ReportType = "general" | "linked";

interface RequestLookupResponse {
  mosque_name: string;
  applicant_name: string;
  phone: string;
  district: string;
  city: string;
}

interface IssueFormData {
  caseType: IssueCase;
  main_item_id: string;
  notes: string;
  case1Data: {
    sub_item_id: string;
    cause_id: string;
    spec_id: string;
    quantity: number;
    unit_price: number;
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
      quantity: number;
      unit_price: number;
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

export default function NewReport() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [mainItems, setMainItems] = useState<MainItem[]>([]);
  const [subItems, setSubItems] = useState<SubItem[]>([]);
  const [causes, setCauses] = useState<Cause[]>([]);
  const [specs, setSpecs] = useState<Spec[]>([]);
  const [isAddIssueDialogOpen, setIsAddIssueDialogOpen] = useState(false);
  const [isLoadingLocation, setIsLoadingLocation] = useState(false);
  const [pendingUploads, setPendingUploads] = useState(0);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportType, setReportType] = useState<ReportType>("general");
  const [rqNumber, setRqNumber] = useState("");
  const [isFetchingRequestData, setIsFetchingRequestData] = useState(false);
  const [requestStatusMessage, setRequestStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [fetchedRqNumber, setFetchedRqNumber] = useState("");
  const isGeneratingReportRef = useRef(false);
  
  const [mosqueForm, setMosqueForm] = useState<MosqueInsert>({
    name: "",
    supervisor_name: "",
    supervisor_phone: "",
    district: "",
    city: "",
    location_link: "",
    main_photo_url: "",
    latitude: 0,
    longitude: 0
  });

  const [currentIssue, setCurrentIssue] = useState<IssueFormData>({
    caseType: "case1",
    main_item_id: "",
    notes: "",
    case1Data: {
      sub_item_id: "",
      cause_id: "",
      spec_id: "",
      quantity: 1,
      unit_price: 0,
      photos: [],
      inclusion_sub_item_ids: []
    },
    case2Data: {
      items: [
        { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] },
        { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] },
        { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] }
      ]
    }
  });

  const [issues, setIssues] = useState<IssueFormData[]>([]);
  const [editingIssueIndex, setEditingIssueIndex] = useState<number | null>(null);

  const handleGenerateReportOnce = async () => {
    if (isGeneratingReportRef.current) return;

    isGeneratingReportRef.current = true;
    setIsGeneratingReport(true);

    try {
      await handleGenerateReport();
    } finally {
      // keep isGeneratingReportRef true so repeated clicks in the same visit do nothing
      setIsGeneratingReport(false);
    }
  };

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/');
    } else if (user) {
      loadItems();
    }
  }, [user, isLoading, router]);

  const loadItems = async () => {
    try {
      const [main, allCauses, allSpecs] = await Promise.all([
        itemService.getAllMainItems(),
        itemService.getAllCauses(),
        itemService.getAllSpecs()
      ]);
      const allSubItems = main.flatMap(m => m.sub_items || []);
      setMainItems(main);
      setSubItems(allSubItems);
      setCauses(allCauses);
      setSpecs(allSpecs);
    } catch (error) {
      console.error("Failed to load items", error);
    }
  };

  const validatePhoneNumber = (phone: string) => {
    const saudiPhoneRegex = /^(\+966|966|0)5[0-9]{8}$/;
    return saudiPhoneRegex.test(phone.replace(/\s/g, ""));
  };

  const isSupportedImageFile = (file: File): boolean => {
    const mimeType = file.type?.toLowerCase() || "";
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    return ALLOWED_IMAGE_MIME_TYPES.has(mimeType) || ALLOWED_IMAGE_EXTENSIONS.has(extension);
  };

  const showUnsupportedImageAlert = () => {
    alert("صيغة الصورة غير مدعومة. الصيغ المعتمدة: JPG, PNG, WEBP");
  };

  const handleFetchRequestData = async () => {
    if (reportType !== "linked") {
      return;
    }

    const trimmedRqNumber = rqNumber.trim();
    if (!trimmedRqNumber) {
      setRequestStatusMessage({ type: "error", text: "❌ رقم الطلب غير صحيح" });
      return;
    }

    setIsFetchingRequestData(true);
    setRequestStatusMessage(null);

    try {
      const response = await fetch(
        `/api/requests/${encodeURIComponent(trimmedRqNumber)}`
      );
      const data = (await response.json()) as
        | RequestLookupResponse
        | { error?: string };

      if (!response.ok) {
        throw new Error(("error" in data && data.error) || "رقم الطلب غير صحيح");
      }

      const requestData = data as RequestLookupResponse;
      setMosqueForm((prev) => ({
        ...prev,
        name: requestData.mosque_name || prev.name,
        supervisor_name: requestData.applicant_name || prev.supervisor_name,
        supervisor_phone: requestData.phone || prev.supervisor_phone,
        district: requestData.district || prev.district,
        city: requestData.city || prev.city,
      }));
      setFetchedRqNumber(trimmedRqNumber);
      setRequestStatusMessage({ type: "success", text: "✅ تم جلب بيانات الطلب" });
    } catch (error) {
      console.error("Request lookup failed", error);
      setFetchedRqNumber("");
      setRequestStatusMessage({ type: "error", text: "❌ رقم الطلب غير صحيح" });
    } finally {
      setIsFetchingRequestData(false);
    }
  };

  const handleAutoFillLocation = () => {
    setIsLoadingLocation(true);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          // الفني لازم يكون عند المسجد، مو في مقر الجمعية
          if (isFieldTechnician(user?.role) && isAtHeadquarters({ lat: latitude, lng: longitude })) {
            alert(NOT_AT_MOSQUE_MESSAGE);
            setIsLoadingLocation(false);
            return;
          }
          const googleMapsLink = `https://www.google.com/maps?q=${latitude},${longitude}`;
          setMosqueForm(prev => ({ 
            ...prev, 
            latitude, 
            longitude, 
            location_link: googleMapsLink 
          }));
          alert("تم تعبئة الموقع بنجاح!");
          setIsLoadingLocation(false);
        },
        (error) => {
          console.error("Geolocation error:", error);
          alert("تعذر الحصول على الموقع. الرجاء التأكد من تفعيل خدمات الموقع.");
          setIsLoadingLocation(false);
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
      );
    } else {
      alert("المتصفح لا يدعم خدمات الموقع");
      setIsLoadingLocation(false);
    }
  };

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

  const uploadPhoto = async (file: File): Promise<string> => {
    if (!user) throw new Error("User not authenticated");
    if (!isSupportedImageFile(file)) {
      throw new Error("Unsupported image format");
    }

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

    const { data, error } = await supabase.storage
      .from('mosque-photos')
      .upload(fileName, fileToUpload);

    if (error) throw error;

    const { data: { publicUrl } } = supabase.storage
      .from('mosque-photos')
      .getPublicUrl(data.path);

    return publicUrl;
  };

  const handleMosquePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageAlert();
      e.target.value = "";
      return;
    }
    
    const previewUrl = URL.createObjectURL(file);
    setMosqueForm((prev) => ({ ...prev, main_photo_url: previewUrl }));
    setPendingUploads((count) => count + 1);

    try {
      const photoUrl = await uploadPhoto(file);
      setMosqueForm((prev) => {
        if (prev.main_photo_url !== previewUrl) return prev;
        return { ...prev, main_photo_url: photoUrl };
      });
    } catch (error) {
      console.error("Upload error:", error);
      alert("فشل رفع الصورة");
      setMosqueForm((prev) => {
        if (prev.main_photo_url !== previewUrl) return prev;
        return { ...prev, main_photo_url: "" };
      });
    } finally {
      setPendingUploads((count) => Math.max(0, count - 1));
      URL.revokeObjectURL(previewUrl);
    }
  };

  const handleCase1PhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      showUnsupportedImageAlert();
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
      alert("فشل رفع الصورة");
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
      showUnsupportedImageAlert();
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
      alert("فشل رفع الصورة");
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

  const handleMosqueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (reportType === "linked") {
      const trimmedRqNumber = rqNumber.trim();
      if (!trimmedRqNumber) {
        alert("الرجاء إدخال رقم الطلب للتقرير المرتبط");
        return;
      }
      if (fetchedRqNumber !== trimmedRqNumber) {
        alert("الرجاء الضغط على جلب البيانات للتحقق من رقم الطلب");
        return;
      }
    }
    if (!validatePhoneNumber(mosqueForm.supervisor_phone)) {
      alert("الرجاء إدخال رقم جوال سعودي صحيح");
      return;
    }
    if (!mosqueForm.main_photo_url) {
      alert("الرجاء رفع صورة المسجد الرئيسية");
      return;
    }
    // الفني: الموقع لازم يكون من زر «تحديد موقعي» وهو عند المسجد
    if (isFieldTechnician(user?.role) && (!mosqueForm.latitude || !mosqueForm.longitude)) {
      alert("حدد موقع المسجد من زر «تحديد موقعي» وأنت عند المسجد");
      return;
    }
    setStep(2);
  };

  const handleAddIssue = () => {
    setCurrentIssue({
      caseType: "case1",
      main_item_id: "",
      notes: "",
      case1Data: {
        sub_item_id: "",
        cause_id: "",
        spec_id: "",
        quantity: 1,
        unit_price: 0,
        photos: [],
        inclusion_sub_item_ids: []
      },
      case2Data: {
        items: [
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] },
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] },
          { sub_item_id: "", cause_id: "", spec_id: "", quantity: 1, unit_price: 0, photo: "", inclusion_sub_item_ids: [] }
        ]
      }
    });
    setEditingIssueIndex(null);
    setIsAddIssueDialogOpen(true);
  };

  const validateIssue = (): boolean => {
    if (!currentIssue.main_item_id) {
      alert("الرجاء اختيار البند الرئيسي");
      return false;
    }

    if (currentIssue.caseType === "case1") {
      if (!currentIssue.case1Data.sub_item_id) {
        alert("الرجاء اختيار البند الفرعي");
        return false;
      }
      const case1Causes = getAvailableCauses(currentIssue.case1Data.sub_item_id);
      if (case1Causes.length > 0 && !normalizeOptionalId(currentIssue.case1Data.cause_id) && !currentIssue.case1Data.custom_cause?.trim()) {
        alert("الرجاء اختيار المسبب");
        return false;
      }
      const case1Specs = getAvailableSpecs(currentIssue.case1Data.sub_item_id);
      if (case1Specs.length > 0 && !normalizeOptionalId(currentIssue.case1Data.spec_id) && !currentIssue.case1Data.custom_spec?.trim()) {
        alert("الرجاء اختيار المواصفة");
        return false;
      }
      if (currentIssue.case1Data.photos.filter(p => p).length < 3) {
        alert("الرجاء رفع 3 صور على الأقل للحالة الأولى");
        return false;
      }
      if (currentIssue.case1Data.quantity <= 0) {
        alert("الرجاء إدخال كمية صحيحة");
        return false;
      }
      if (currentIssue.case1Data.unit_price <= 0) {
        alert("الرجاء إدخال سعر صحيح");
        return false;
      }
    } else {
      const isValid = currentIssue.case2Data.items.every((item) => {
        if (!item.sub_item_id || !item.photo || item.quantity <= 0 || item.unit_price <= 0) {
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
        alert("الرجاء إكمال بيانات البنود الفرعية الثلاثة (بند + كمية + صورة واحدة لكل بند)");
        return false;
      }
    }

    return true;
  };

  const handleSaveIssue = () => {
    if (pendingUploads > 0) {
      alert("يرجى انتظار اكتمال رفع الصور قبل الحفظ");
      return;
    }
    if (!validateIssue()) return;
    if (editingIssueIndex !== null) {
      const updated = [...issues];
      updated[editingIssueIndex] = currentIssue;
      setIssues(updated);
    } else {
      setIssues([...issues, currentIssue]);
    }
    setEditingIssueIndex(null);
    setIsAddIssueDialogOpen(false);
  };

  const handleGenerateReport = async () => {
    if (!user) {
      alert("يجب تسجيل الدخول أولاً");
      return;
    }
    
    if (pendingUploads > 0) {
      alert("انتظر اكتمال رفع الصور قبل إنشاء التقرير");
      return;
    }
    
    if (issues.length === 0) {
      alert("الرجاء إضافة مشكلة واحدة على الأقل");
      return;
    }

    try {
      const savedMosque = await mosqueService.createMosque(mosqueForm);

      // أنشئ صورة الخريطة مباشرة بعد إنشاء المسجد (قبل التقرير)
      let mapPhotoUrl: string | null = null;
      if (mosqueForm.latitude && mosqueForm.longitude) {
        try {
          const resp = await fetch("/api/map-photo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lat: mosqueForm.latitude,
              lng: mosqueForm.longitude,
              targetId: savedMosque.id,
              targetType: "mosque",
              userId: user.id,
            }),
          });
          const mapJson = await resp.json();
          if (resp.ok && mapJson.url) {
            mapPhotoUrl = mapJson.url as string;
          } else {
            console.warn("map-photo API failed", mapJson?.error);
          }
        } catch (err) {
          console.warn("map-photo fetch error", err);
        }
      }

      const reportData = {
        mosque_id: savedMosque.id,
        technician_id: user.id,
        report_date: new Date().toISOString(),
        status: "draft" as const,
        map_photo_url: mapPhotoUrl,
        report_type: reportType,
        rq_number: reportType === "linked" ? rqNumber.trim() : null,
      };
      const savedReport = await reportService.createReport(reportData);

      for (const issue of issues) {
        const issueData = {
          report_id: savedReport.id,
          main_item_id: issue.main_item_id,
          notes: issue.notes || "",
          issue_type: issue.caseType === "case1" ? "single" : "multiple"
        };
        const savedIssue = await issueService.createIssue(issueData);

        if (savedIssue) {
          if (issue.caseType === "case1") {
            await issueService.insertIssueItems(savedIssue.id, [{
              sub_item_id: issue.case1Data.sub_item_id,
              cause_id: normalizeOptionalId(issue.case1Data.cause_id),
              spec_id: normalizeOptionalId(issue.case1Data.spec_id),
              quantity: issue.case1Data.quantity,
              unit_price: issue.case1Data.unit_price || getSubItemPrice(issue.case1Data.sub_item_id),
              inclusion_sub_item_ids: issue.case1Data.inclusion_sub_item_ids,
              custom_label: issue.case1Data.custom_label || null,
              custom_sub_name: issue.case1Data.custom_sub_name || null,
              custom_unit: issue.case1Data.custom_unit || null,
              custom_cause: issue.case1Data.custom_cause || null,
              custom_spec: issue.case1Data.custom_spec || null
            }]);

            await supabase.from("issue_photos").insert(
              issue.case1Data.photos.filter(Boolean).map((photoUrl, photoIndex) => ({
                issue_id: savedIssue.id,
                photo_url: photoUrl,
                photo_order: photoIndex
              }))
            );
          } else {
            await issueService.insertIssueItems(
              savedIssue.id,
              issue.case2Data.items.map((item) => ({
                sub_item_id: item.sub_item_id,
                cause_id: normalizeOptionalId(item.cause_id),
                spec_id: normalizeOptionalId(item.spec_id),
                quantity: item.quantity,
                unit_price: item.unit_price || getSubItemPrice(item.sub_item_id),
                inclusion_sub_item_ids: item.inclusion_sub_item_ids,
                custom_label: item.custom_label || null,
                custom_sub_name: item.custom_sub_name || null,
                custom_unit: item.custom_unit || null,
                custom_cause: item.custom_cause || null,
                custom_spec: item.custom_spec || null
              }))
            );

            await supabase.from("issue_photos").insert(
              issue.case2Data.items.map((item, itemIndex) => ({
                issue_id: savedIssue.id,
                photo_url: item.photo,
                photo_order: itemIndex
              }))
            );
          }
        }
      }

      alert("تم إنشاء التقرير بنجاح!");
      router.push("/dashboard");

    } catch (error) {
      console.error("Failed to generate report:", error);
      alert("حدث خطأ أثناء إنشاء التقرير");
    }
  };

  const getMainItemName = (id: string) => mainItems.find(m => m.id === id)?.name_ar || "غير محدد";
  const getSubItemName = (id: string) => subItems.find(s => s.id === id)?.name_ar || "غير محدد";
  const getIssueInclusionNames = (issue: IssueFormData) =>
    (issue.caseType === "case1"
      ? issue.case1Data.inclusion_sub_item_ids
      : issue.case2Data.items.flatMap(item => item.inclusion_sub_item_ids)
    ).map(getSubItemName);
  const getSubItemPrice = (id: string) => subItems.find(s => s.id === id)?.unit_price || 0;
  const getCauseName = (id: string) => causes.find(c => c.id === id)?.name_ar || "غير محدد";
  const normalizeOptionalId = (value: string) => (value === "__none__" || !value ? null : value);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-yaamur-secondary via-white to-yaamur-secondary/50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-yaamur-primary mx-auto mb-4"></div>
          <p className="text-yaamur-text-light">جاري التحميل...</p>
        </div>
      </div>
    );
  }

  const availableSubItems = subItems.filter(s => s.main_item_id === currentIssue.main_item_id);
  const getAvailableCauses = (subItemId: string) =>
    causes.filter(c => c.sub_item_id === subItemId);
  const getAvailableSpecs = (subItemId: string) =>
    specs.filter(s => s.sub_item_id === subItemId);
  const case1AvailableCauses = getAvailableCauses(currentIssue.case1Data.sub_item_id);
  const case1AvailableSpecs = getAvailableSpecs(currentIssue.case1Data.sub_item_id);

  return (
    <div className="min-h-screen bg-gradient-to-br from-yaamur-secondary via-white to-yaamur-secondary/50 p-4 md:p-8 overflow-x-hidden" dir="rtl">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl md:text-4xl font-bold text-yaamur-text">إنشاء تقرير جديد</h1>
            <p className="text-yaamur-text-light mt-2">ملء معلومات المسجد والمشاكل الميدانية</p>
          </div>
          <Link href="/dashboard">
            <Button variant="outline" className="rounded-xl">إلغاء</Button>
          </Link>
        </div>

        <div className="flex items-center justify-center mb-8">
          <div className="flex items-center">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
              step >= 1 ? "yaamur-gradient text-white" : "bg-gray-200 text-gray-600"
            }`}>
              1
            </div>
            <div className={`w-24 h-1 ${step >= 2 ? "yaamur-gradient" : "bg-gray-200"}`}></div>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
              step >= 2 ? "yaamur-gradient text-white" : "bg-gray-200 text-gray-600"
            }`}>
              2
            </div>
          </div>
        </div>

        {pendingUploads > 0 && (
          <div className="text-sm text-yaamur-primary bg-yaamur-secondary/40 border border-yaamur-secondary/60 rounded-lg px-3 py-2">
            جاري رفع الصور... ({pendingUploads})
          </div>
        )}

        {step === 1 && (
          <Card className="yaamur-card border-0 shadow-xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <Building2 className="w-6 h-6 text-yaamur-primary" />
                معلومات المسجد
              </CardTitle>
              <CardDescription>أدخل التفاصيل الأساسية للمسجد</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleMosqueSubmit} className="space-y-6">
                <div className="space-y-3">
                  <Label className="text-base font-semibold">نوع التقرير *</Label>
                  <RadioGroup
                    value={reportType}
                    onValueChange={(value) => {
                      const nextType = value as ReportType;
                      setReportType(nextType);
                      if (nextType === "general") {
                        setRqNumber("");
                        setFetchedRqNumber("");
                        setRequestStatusMessage(null);
                      }
                    }}
                    className="grid grid-cols-1 md:grid-cols-2 gap-3"
                  >
                    <div className="flex items-center space-x-2 space-x-reverse border-2 border-yaamur-secondary-dark rounded-xl p-4">
                      <RadioGroupItem value="general" id="report-type-general" />
                      <Label htmlFor="report-type-general" className="flex-1 cursor-pointer">
                        تقرير عام
                      </Label>
                    </div>
                    <div className="flex items-center space-x-2 space-x-reverse border-2 border-yaamur-secondary-dark rounded-xl p-4">
                      <RadioGroupItem value="linked" id="report-type-linked" />
                      <Label htmlFor="report-type-linked" className="flex-1 cursor-pointer">
                        مرتبط بطلب صيانة
                      </Label>
                    </div>
                  </RadioGroup>
                </div>

                {reportType === "linked" && (
                  <div className="space-y-2">
                    <Label className="text-base font-semibold">رقم الطلب (rq_number) *</Label>
                    <div className="flex flex-col md:flex-row gap-2">
                      <Input
                        placeholder="أدخل رقم الطلب"
                        value={rqNumber}
                        onChange={(e) => {
                          const nextValue = e.target.value;
                          setRqNumber(nextValue);
                          if (fetchedRqNumber && fetchedRqNumber !== nextValue.trim()) {
                            setFetchedRqNumber("");
                          }
                          if (requestStatusMessage) {
                            setRequestStatusMessage(null);
                          }
                        }}
                        required={reportType === "linked"}
                        className="h-12 text-base rounded-xl flex-1"
                      />
                      <Button
                        type="button"
                        onClick={handleFetchRequestData}
                        disabled={isFetchingRequestData}
                        className="h-12 px-6 rounded-xl whitespace-nowrap w-full md:w-auto"
                      >
                        {isFetchingRequestData ? "جاري الجلب..." : "جلب البيانات"}
                      </Button>
                    </div>
                    {requestStatusMessage && (
                      <p
                        className={`text-sm font-semibold ${
                          requestStatusMessage.type === "success"
                            ? "text-green-700"
                            : "text-red-600"
                        }`}
                      >
                        {requestStatusMessage.text}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-base font-semibold">اسم المسجد *</Label>
                  <Input 
                    placeholder="أدخل اسم المسجد" 
                    value={mosqueForm.name} 
                    onChange={(e) => setMosqueForm({ ...mosqueForm, name: e.target.value })} 
                    required 
                    className="h-12 text-base rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-base font-semibold">اسم المشرف *</Label>
                    <Input 
                      placeholder="اسم مشرف المسجد" 
                      value={mosqueForm.supervisor_name} 
                      onChange={(e) => setMosqueForm({ ...mosqueForm, supervisor_name: e.target.value })} 
                      required 
                      className="h-12 text-base rounded-xl"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <Label className="text-base font-semibold">رقم جوال المشرف *</Label>
                    <Input 
                      placeholder="05xxxxxxxx" 
                      value={mosqueForm.supervisor_phone} 
                      onChange={(e) => setMosqueForm({ ...mosqueForm, supervisor_phone: e.target.value })} 
                      required 
                      className="h-12 text-base rounded-xl"
                    />
                    {mosqueForm.supervisor_phone && !validatePhoneNumber(mosqueForm.supervisor_phone) && (
                      <p className="text-sm text-red-600 flex items-center gap-1">
                        <AlertTriangle className="w-4 h-4" />
                        الرجاء إدخال رقم جوال سعودي صحيح
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-base font-semibold">الحي *</Label>
                    <Input 
                      placeholder="اسم الحي" 
                      value={mosqueForm.district} 
                      onChange={(e) => setMosqueForm({ ...mosqueForm, district: e.target.value })} 
                      required 
                      className="h-12 text-base rounded-xl"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <Label className="text-base font-semibold">المدينة *</Label>
                    <Input 
                      placeholder="اسم المدينة" 
                      value={mosqueForm.city} 
                      onChange={(e) => setMosqueForm({ ...mosqueForm, city: e.target.value })} 
                      required 
                      className="h-12 text-base rounded-xl"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-base font-semibold">رابط الموقع *</Label>
                  <div className="flex flex-col md:flex-row gap-2">
                    <Input 
                      placeholder="https://www.google.com/maps?q=..." 
                      value={mosqueForm.location_link} 
                      onChange={(e) => setMosqueForm({ ...mosqueForm, location_link: e.target.value })} 
                      readOnly={isFieldTechnician(user?.role)}
                      required 
                      className="h-12 text-base rounded-xl flex-1"
                    />
                    <Button 
                      type="button" 
                      onClick={handleAutoFillLocation} 
                      disabled={isLoadingLocation}
                      className="h-12 px-6 rounded-xl whitespace-nowrap w-full md:w-auto"
                    >
                      <Navigation className="w-4 h-4 ml-2" />
                      {isLoadingLocation ? "جاري التحديد..." : "تحديد موقعي"}
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-base font-semibold">صورة المسجد الرئيسية *</Label>
                  <div className="flex flex-col gap-4">
                    <Input 
                      type="file" 
                      accept={ACCEPTED_IMAGE_INPUT}
                      onChange={handleMosquePhotoUpload}
                      className="h-12 text-base rounded-xl"
                    />
                    {mosqueForm.main_photo_url && (
                      <div className="relative w-full h-48 rounded-xl overflow-hidden border-2 border-yaamur-secondary">
                        <Image
                          src={mosqueForm.main_photo_url}
                          alt="Mosque main photo"
                          fill
                          className="object-cover"
                          sizes="(max-width: 768px) 100vw, 50vw"
                        />
                      </div>
                    )}
                  </div>
                </div>

                <Button 
                  type="submit" 
                  className="w-full yaamur-button-primary h-14 text-lg font-bold rounded-xl"
                  disabled={pendingUploads > 0}
                >
                  التالي: إضافة المشاكل
                  <ChevronRight className="w-5 h-5 mr-2" />
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <Card className="yaamur-card border-0 shadow-xl">
              <CardHeader>
                <CardTitle className="text-2xl">المشاكل الميدانية</CardTitle>
                <CardDescription>أضف المشاكل والأعطال التي تم رصدها</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {issues.length === 0 ? (
                  <div className="text-center py-12">
                    <AlertTriangle className="w-16 h-16 text-yaamur-text-light mx-auto mb-4 opacity-50" />
                    <p className="text-yaamur-text-light text-lg">لم يتم إضافة أي مشاكل بعد</p>
                  </div>
                ) : (
                  issues.map((issue, index) => (
                    <Card key={index} className="border-2 border-yaamur-secondary-dark">
                      <CardContent className="p-4">
                        <div className="flex justify-between items-start mb-2">
                          <div className="flex-1">
                            <h4 className="font-bold text-lg text-yaamur-text">{getMainItemName(issue.main_item_id)}</h4>
                            <p className="text-sm text-yaamur-text-light">
                              {issue.caseType === "case1" 
                                ? `الحالة 1: ${getSubItemName(issue.case1Data.sub_item_id)} ${normalizeOptionalId(issue.case1Data.cause_id) ? getCauseName(issue.case1Data.cause_id) : "لا يوجد"} (${issue.case1Data.quantity} وحدة) - 3 صور`
                                : `الحالة 2: 3 بنود فرعية - صورة لكل بند`
                              }
                            </p>
                            {getIssueInclusionNames(issue).length > 0 && (
                              <p className="mt-1 text-xs text-yaamur-text-light">
                                بنود متضمّنة: {getIssueInclusionNames(issue).join("، ")}
                              </p>
                            )}
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setIssues(issues.filter((_, i) => i !== index))}
                            className="text-red-600 hover:text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))
                )}
                
                <Button 
                  onClick={handleAddIssue} 
                  className="w-full yaamur-button-primary h-12 text-base font-semibold rounded-xl"
                >
                  <Plus className="w-5 h-5 ml-2" />
                  إضافة مشكلة
                </Button>
              </CardContent>
            </Card>

            <div className="flex flex-col md:flex-row gap-3 md:gap-4">
              <Button 
                variant="outline" 
                onClick={() => setStep(1)} 
                className="w-full md:flex-1 h-12 text-base font-semibold rounded-xl"
              >
                رجوع
              </Button>
              <Button 
                onClick={handleGenerateReportOnce} 
                disabled={issues.length === 0 || isGeneratingReport || pendingUploads > 0}
                className="w-full md:flex-1 yaamur-button-primary h-12 text-base font-semibold rounded-xl"
              >
                إنشاء التقرير
              </Button>
            </div>
          </div>
        )}

        <Dialog open={isAddIssueDialogOpen} onOpenChange={setIsAddIssueDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" dir="rtl">
            <DialogHeader>
              <DialogTitle className="text-2xl">إضافة مشكلة جديدة</DialogTitle>
            </DialogHeader>
            
            <div className="space-y-6 py-4">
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
                        unit_price: 0
                      },
                      case2Data: {
                        items: prev.case2Data.items.map((item) => ({
                          ...item,
                          sub_item_id: "",
                          cause_id: "",
                          spec_id: "",
                          unit_price: 0
                        }))
                      }
                    }))
                  }
                >
                  <SelectTrigger className="h-12 text-base rounded-xl">
                    <SelectValue placeholder="اختر البند الرئيسي" />
                  </SelectTrigger>
                  <SelectContent>
                    {mainItems.map(item => (
                      <SelectItem key={item.id} value={item.id}>{item.name_ar}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-base font-semibold">نوع الحالة *</Label>
                <RadioGroup 
                  value={currentIssue.caseType} 
                  onValueChange={(value) => setCurrentIssue({...currentIssue, caseType: value as IssueCase})}
                  className="space-y-3"
                >
                  <div className="flex items-center space-x-2 space-x-reverse border-2 border-yaamur-secondary-dark rounded-xl p-4">
                    <RadioGroupItem value="case1" id="case1" />
                    <Label htmlFor="case1" className="flex-1 cursor-pointer">
                      <div className="font-bold">الحالة 1</div>
                      <div className="text-sm text-yaamur-text-light">بند فرعي واحد + كمية + 3 صور أو أكثر</div>
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2 space-x-reverse border-2 border-yaamur-secondary-dark rounded-xl p-4">
                    <RadioGroupItem value="case2" id="case2" />
                    <Label htmlFor="case2" className="flex-1 cursor-pointer">
                      <div className="font-bold">الحالة 2</div>
                      <div className="text-sm text-yaamur-text-light">3 بنود فرعية + كمية لكل بند + صورة واحدة لكل بند</div>
                    </Label>
                  </div>
                </RadioGroup>
              </div>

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
                            unit_price: getSubItemPrice(value),
                            inclusion_sub_item_ids: []
                          }
                        });
                      }}
                      disabled={!currentIssue.main_item_id}
                    >
                      <SelectTrigger className="h-12 text-base rounded-xl">
                        <SelectValue placeholder="اختر البند الفرعي" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableSubItems.filter(isRegularSubItem).map(item => (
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
                          case1Data: { ...currentIssue.case1Data, cause_id: value }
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
                          case1Data: { ...currentIssue.case1Data, spec_id: value }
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
                      onChange={(e) => setCurrentIssue({
                        ...currentIssue,
                        case1Data: {...currentIssue.case1Data, quantity: parseInt(e.target.value) || 1}
                      })}
                      className="h-12 text-base rounded-xl"
                    />
                    <MeasureButton
                      onApply={(q) => setCurrentIssue({ ...currentIssue, case1Data: { ...currentIssue.case1Data, quantity: q } })}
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
                      onChange={(e) => setCurrentIssue({
                        ...currentIssue,
                        case1Data: {
                          ...currentIssue.case1Data,
                          unit_price: parseFloat(e.target.value) || 0
                        }
                      })}
                      className="h-12 text-base rounded-xl"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-base font-semibold">الصور (3 صور على الأقل وحتى 9) *</Label>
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
                <div className="space-y-4">
                  <Label className="text-base font-semibold">البنود الفرعية الثلاثة *</Label>
                  {currentIssue.case2Data.items.map((item, itemIndex) => (
                    <Card key={itemIndex} className="border-2 border-yaamur-secondary-dark">
                      <CardContent className="p-4 space-y-3">
                        <h4 className="font-bold text-yaamur-primary">البند {itemIndex + 1}</h4>
                        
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
                            newItems[itemIndex].unit_price = getSubItemPrice(value);
                            newItems[itemIndex].inclusion_sub_item_ids = [];
                            setCurrentIssue({
                              ...currentIssue,
                              case2Data: {items: newItems}
                            });
                          }}
                          disabled={!currentIssue.main_item_id}
                        >
                          <SelectTrigger className="h-10 text-sm rounded-lg">
                            <SelectValue placeholder="اختر البند الفرعي" />
                          </SelectTrigger>
                          <SelectContent>
                            {availableSubItems.filter(isRegularSubItem).map(subItem => (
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
              onChange={(v) => { const newItems = [...currentIssue.case2Data.items]; newItems[itemIndex] = { ...newItems[itemIndex], custom_label: v }; setCurrentIssue({ ...currentIssue, case2Data: {items: newItems} }); }}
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
                              case2Data: { items: newItems }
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
                              case2Data: { items: newItems }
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
                            newItems[itemIndex].quantity = parseInt(e.target.value) || 1;
                            setCurrentIssue({
                              ...currentIssue,
                              case2Data: {items: newItems}
                            });
                          }}
                          className="h-10 text-sm rounded-lg"
                        />
                        <MeasureButton
                          onApply={(q) => {
                            const newItems = [...currentIssue.case2Data.items];
                            newItems[itemIndex] = { ...newItems[itemIndex], quantity: q };
                            setCurrentIssue({ ...currentIssue, case2Data: {items: newItems} });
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
                            newItems[itemIndex].unit_price = parseFloat(e.target.value) || 0;
                            setCurrentIssue({
                              ...currentIssue,
                              case2Data: {items: newItems}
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

              <div className="space-y-2">
                <Label className="text-base font-semibold">ملاحظات (اختياري)</Label>
                <Input 
                  placeholder="أضف أي ملاحظات إضافية"
                  value={currentIssue.notes}
                  onChange={(e) => setCurrentIssue({...currentIssue, notes: e.target.value})}
                  className="h-12 text-base rounded-xl"
                />
              </div>
            </div>

            <DialogFooter className="flex gap-2">
              <Button 
                variant="outline" 
                onClick={() => setIsAddIssueDialogOpen(false)}
                className="flex-1 h-12 text-base rounded-xl"
              >
                إلغاء
              </Button>
              <Button 
                onClick={handleSaveIssue}
                disabled={pendingUploads > 0}
                className="flex-1 yaamur-button-primary h-12 text-base rounded-xl"
              >
                حفظ المشكلة
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
