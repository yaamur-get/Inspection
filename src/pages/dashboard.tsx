import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useRouter } from "next/router";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Building2, FileText, Plus, Search, MapPin, Calendar, User, LogOut, CheckCircle2, Hammer, ClipboardCheck, Sparkles, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import Link from "next/link";
import { reportService } from "@/services/reportService";
import { mosqueService } from "@/services/mosqueService";
import { Report } from "@/types";
import { useToast } from "@/hooks/use-toast";
import Image from "next/image";


type StatusFilter = "all" | "draft" | "completed";
type KindFilter = "all" | "inspection" | "final" | "linked";

/** الاسم الحقيقي فقط (مو إيميل) */
const realName = (value?: string | null) =>
  value && !value.includes("@") && value.trim() ? value.trim() : null;

/** تحية حسب وقت الرياض */
const greetingFor = (date: Date) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Riyadh" }).format(date)
  );
  if (hour >= 4 && hour < 12) return { text: "صباح الخير", emoji: "☀️", tone: "morning" as const };
  if (hour >= 12 && hour < 18) return { text: "مساء الخير", emoji: "🌤️", tone: "afternoon" as const };
  return { text: "مساء الخير", emoji: "🌙", tone: "night" as const };
};

const DAILY_LINES = [
  "الله يجعل كل خطوة لبيوت الله في ميزان حسناتك",
  "كل تقرير يكتب بداية عمار مسجد",
  "بيوت الله تستاهل أدق التفاصيل",
  "عساك على القوة، وننتظر تقاريرك اليوم",
  "شغلك اليوم أجر يدوم بإذن الله",
  "مسجد مصان يعني مصلين مرتاحين",
  "خلنا نخلص اللي بدأناه بإتقان",
];

const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 15).toLocaleDateString("ar-SA-u-ca-gregory", { month: "long", year: "numeric" });
};

interface DashboardStats {
  totalMosques: number;
  totalReports: number;
  pendingReports: number;
}

export default function Dashboard() {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [, setStats] = useState<DashboardStats>({
    totalMosques: 0,
    totalReports: 0,
    pendingReports: 0,
  });
  const [reports, setReports] = useState<Report[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [techFilter, setTechFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "name">("newest");
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [myName, setMyName] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [now, setNow] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      
      const [reportsData, mosquesData] = await Promise.all([
        reportService.getAllReports(),
        mosqueService.getAllMosques(),
      ]);

      setReports(reportsData);

      const pendingCount = reportsData.filter(r => r.status !== "completed").length;

      setStats({
        totalMosques: mosquesData.length,
        totalReports: reportsData.length,
        pendingReports: pendingCount,
      });
    } catch (error) {
      console.error("Error loading dashboard data:", error);
      toast({ title: "Failed to load dashboard data", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/");
    }
  }, [user, isLoading, router]);

  useEffect(() => {
    if (user) {
      loadDashboardData();
    }
  }, [user, loadDashboardData]);

  // أسماء الموظفين (لو الصلاحيات تسمح) + اسمي
  useEffect(() => {
    if (!user) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 60000);
    supabase
      .from("profiles")
      .select("id, full_name, email")
      .then(({ data }) => {
        const map: Record<string, string> = {};
        (data || []).forEach((p) => {
          const name = realName(p.full_name) || (p.email ? p.email.split("@")[0] : "");
          if (name) map[p.id] = name;
          if (p.id === user.id) setMyName(realName(p.full_name));
        });
        setProfiles(map);
      });
    return () => clearInterval(timer);
  }, [user]);

  const saveMyName = async () => {
    const name = nameDraft.trim();
    if (!user || !name) return;
    const { error } = await supabase.from("profiles").update({ full_name: name }).eq("id", user.id);
    if (error) {
      toast({ title: "تعذر حفظ الاسم", variant: "destructive" });
      return;
    }
    setMyName(name);
    setProfiles((prev) => ({ ...prev, [user.id]: name }));
    setEditingName(false);
  };

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    reports.forEach((r) => r.created_at && set.add(r.created_at.slice(0, 7)));
    return Array.from(set).sort().reverse();
  }, [reports]);

  const techOptions = useMemo(() => {
    const set = new Set<string>();
    reports.forEach((r) => r.technician_id && set.add(r.technician_id));
    return Array.from(set);
  }, [reports]);

  const counts = useMemo(() => ({
    all: reports.length,
    draft: reports.filter((r) => r.status !== "completed").length,
    completed: reports.filter((r) => r.status === "completed").length,
    final: reports.filter((r) => r.report_kind === "final").length,
    inspection: reports.filter((r) => r.report_kind !== "final").length,
    linked: reports.filter((r) => r.report_type === "linked").length,
  }), [reports]);

  const filteredReports = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = reports.filter((r) => {
      if (statusFilter === "completed" && r.status !== "completed") return false;
      if (statusFilter === "draft" && r.status === "completed") return false;
      if (kindFilter === "final" && r.report_kind !== "final") return false;
      if (kindFilter === "inspection" && r.report_kind === "final") return false;
      if (kindFilter === "linked" && r.report_type !== "linked") return false;
      if (techFilter !== "all" && r.technician_id !== techFilter) return false;
      if (monthFilter !== "all" && !r.created_at?.startsWith(monthFilter)) return false;
      if (!term) return true;
      return [r.mosques?.name, r.mosques?.supervisor_name, r.mosques?.city, r.mosques?.district, r.rq_number]
        .some((v) => (v || "").toString().toLowerCase().includes(term));
    });
    return list.sort((a, b) => {
      if (sortBy === "name") return (a.mosques?.name || "").localeCompare(b.mosques?.name || "", "ar");
      const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return sortBy === "oldest" ? diff : -diff;
    });
  }, [reports, searchTerm, statusFilter, kindFilter, techFilter, monthFilter, sortBy]);

  const hasActiveFilter =
    statusFilter !== "all" || kindFilter !== "all" || techFilter !== "all" || monthFilter !== "all" || !!searchTerm;

  const resetFilters = () => {
    setStatusFilter("all");
    setKindFilter("all");
    setTechFilter("all");
    setMonthFilter("all");
    setSearchTerm("");
  };

  if (isLoading || !user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gradient-to-br from-yaamur-secondary via-white to-yaamur-secondary/50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-yaamur-primary mx-auto mb-4"></div>
          <p className="text-yaamur-text-light">جاري التحميل...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-yaamur-secondary via-white to-yaamur-secondary/50" dir="rtl">
      <header className="bg-white/80 backdrop-blur-sm shadow-sm border-b border-yaamur-secondary-dark/30 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16 md:h-20">
            <div className="flex items-center gap-3 md:gap-4">
              <div className="w-15 h-10 md:w-12 md:h-12 rounded-2xl flex items-center justify-center shadow-lg">
                <Image
                  src="/logo/logo-brand.svg"
                  alt="Yaamur logo"
                  width={48}
                  height={48}
                  className="w-12 h-12 object-contain"
                  priority
                />
              </div>
              <div>
                <h1 className="text-lg md:text-2xl font-bold text-yaamur-text">نظام المعاينة</h1>
                <p className="text-xs md:text-sm text-yaamur-text-light font-medium hidden sm:block">Mosque Inspection</p>
              </div>
            </div>

            <div className="flex items-center gap-3 md:gap-6">
              <div className="text-right hidden md:block">
                <p className="text-sm md:text-base font-semibold text-yaamur-text">{myName || user.fullName}</p>
                <p className="text-xs md:text-sm text-yaamur-text-light">
                  {user.role === "admin" ? "مدير النظام" : "فني ميداني"}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={logout}
                className="flex items-center gap-2 h-9 md:h-10 px-3 md:px-4 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition-all duration-200 rounded-xl border-2"
              >
                <LogOut className="w-4 h-4" />
                <span className="font-medium hidden sm:inline">تسجيل خروج</span>
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 md:p-8 space-y-6 md:space-y-8">
        {/* الترحيب */}
        {(() => {
          const g = greetingFor(now || new Date());
          const dayIndex = now ? Math.floor(now.getTime() / 86400000) % DAILY_LINES.length : 0;
          const displayName = myName || (user.role === "admin" ? "مدير النظام" : "بطل الميدان");
          const toneBg =
            g.tone === "morning"
              ? "from-amber-100 via-white to-emerald-50"
              : g.tone === "afternoon"
                ? "from-orange-100 via-white to-yaamur-secondary"
                : "from-slate-800 via-emerald-900 to-slate-900";
          const dark = g.tone === "night";
          return (
            <section
              className={`relative overflow-hidden rounded-3xl shadow-xl bg-gradient-to-l ${toneBg} fade-in-up`}
            >
              {/* صورة الترحيب: حط صورة في public/dashboard/hero.jpg وتطلع تلقائياً */}
              <div
                className="absolute inset-0 bg-cover bg-center opacity-25"
                style={{ backgroundImage: "url('/dashboard/hero.jpg')" }}
              />
              <div className="relative p-6 md:p-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
                <div>
                  <p className={`text-sm md:text-base font-medium ${dark ? "text-emerald-200" : "text-yaamur-primary"}`}>
                    {now
                      ? now.toLocaleDateString("ar-SA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" })
                      : ""}
                  </p>
                  <h2 className={`mt-2 text-3xl md:text-5xl font-extrabold ${dark ? "text-white" : "text-yaamur-text"}`}>
                    {g.text} يا {displayName} <span className="inline-block">{g.emoji}</span>
                  </h2>
                  <p className={`mt-3 text-base md:text-lg flex items-center gap-2 ${dark ? "text-emerald-100" : "text-yaamur-text-light"}`}>
                    <Sparkles className="w-5 h-5 shrink-0" />
                    {DAILY_LINES[dayIndex]}
                  </p>
                  {!myName && !editingName && (
                    <button
                      type="button"
                      onClick={() => { setNameDraft(""); setEditingName(true); }}
                      className={`mt-3 inline-flex items-center gap-1 text-sm underline ${dark ? "text-emerald-200" : "text-yaamur-primary"}`}
                    >
                      <Pencil className="w-4 h-4" /> اكتب اسمك عشان نرحب فيك باسمك
                    </button>
                  )}
                  {myName && !editingName && (
                    <button
                      type="button"
                      onClick={() => { setNameDraft(myName); setEditingName(true); }}
                      className={`mt-3 inline-flex items-center gap-1 text-xs opacity-70 hover:opacity-100 ${dark ? "text-emerald-200" : "text-yaamur-text-light"}`}
                    >
                      <Pencil className="w-3 h-3" /> تعديل الاسم
                    </button>
                  )}
                  {editingName && (
                    <div className="mt-3 flex gap-2 max-w-sm">
                      <Input
                        autoFocus
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && saveMyName()}
                        placeholder="مثال: محمد"
                        className="h-10 rounded-xl bg-white"
                      />
                      <Button onClick={saveMyName} className="yaamur-button-primary h-10 rounded-xl">حفظ</Button>
                      <Button variant="outline" onClick={() => setEditingName(false)} className="h-10 rounded-xl">إلغاء</Button>
                    </div>
                  )}
                </div>
                <div className={`rounded-2xl px-5 py-4 backdrop-blur-sm ${dark ? "bg-white/10 text-white" : "bg-white/70 text-yaamur-text"} shadow-sm min-w-[220px]`}>
                  <p className="text-sm opacity-80">ملخصك</p>
                  <p className="mt-1 text-lg font-bold">
                    {counts.draft > 0 ? `${counts.draft} تقرير جاري العمل` : "ما عندك تقارير معلقة 👏"}
                  </p>
                  <p className="text-sm opacity-80">{counts.completed} مكتمل · {counts.final} ختامي</p>
                </div>
              </div>
            </section>
          );
        })()}

        {user.role === "admin" && (
          <div className="flex flex-wrap gap-3">
            <Link href="/admin/users">
              <Button variant="outline" className="h-10 px-4 rounded-xl border-2 border-yaamur-secondary-dark text-sm md:text-base">
                إدارة المستخدمين
              </Button>
            </Link>
            <Link href="/admin/items">
              <Button variant="outline" className="h-10 px-4 rounded-xl border-2 border-yaamur-secondary-dark text-sm md:text-base">
                إدارة العناصر
              </Button>
            </Link>
          </div>
        )}

        {/* بطاقات الإحصائيات: تضغطها تصير فلتر */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5">
          {[
            { key: "all", title: "كل التقارير", value: counts.all, icon: FileText, color: "text-blue-600", bg: "from-blue-50 to-blue-100", onClick: () => { setStatusFilter("all"); setKindFilter("all"); }, active: statusFilter === "all" && kindFilter === "all" },
            { key: "draft", title: "جاري العمل", value: counts.draft, icon: Hammer, color: "text-orange-600", bg: "from-orange-50 to-orange-100", onClick: () => { setStatusFilter("draft"); setKindFilter("all"); }, active: statusFilter === "draft" && kindFilter === "all" },
            { key: "completed", title: "مكتمل", value: counts.completed, icon: CheckCircle2, color: "text-green-600", bg: "from-green-50 to-green-100", onClick: () => { setStatusFilter("completed"); setKindFilter("all"); }, active: statusFilter === "completed" && kindFilter === "all" },
            { key: "final", title: "تقارير ختامية", value: counts.final, icon: ClipboardCheck, color: "text-purple-600", bg: "from-purple-50 to-purple-100", onClick: () => { setStatusFilter("all"); setKindFilter("final"); }, active: statusFilter === "all" && kindFilter === "final" },
          ].map((card, index) => (
            <button
              key={card.key}
              type="button"
              onClick={card.onClick}
              className={`text-right rounded-2xl bg-white p-4 md:p-5 shadow-md transition-all hover:-translate-y-0.5 hover:shadow-lg fade-in-up border-2 ${card.active ? "border-yaamur-primary" : "border-transparent"}`}
              style={{ animationDelay: `${index * 80}ms` }}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs md:text-sm font-semibold text-yaamur-text-light">{card.title}</p>
                  <p className="text-2xl md:text-4xl font-bold text-yaamur-text mt-1">{card.value}</p>
                </div>
                <div className={`w-11 h-11 md:w-14 md:h-14 bg-gradient-to-br ${card.bg} rounded-2xl flex items-center justify-center`}>
                  <card.icon className={`w-6 h-6 md:w-7 md:h-7 ${card.color}`} />
                </div>
              </div>
            </button>
          ))}
        </div>

        <Link href="/field/new-report" className="block">
          <Button className="w-full yaamur-button-primary h-14 md:h-16 text-base md:text-lg font-bold rounded-xl shadow-lg hover:scale-[1.01] transition-all">
            <Plus className="w-5 h-5 md:w-6 md:h-6 ml-2" />
            إضافة تقرير جديد
          </Button>
        </Link>

        <Card className="yaamur-card border-0 shadow-xl">
          <CardContent className="p-4 md:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg md:text-2xl font-bold text-yaamur-text flex items-center">
                <FileText className="w-5 h-5 md:w-6 md:h-6 ml-2 text-yaamur-primary" />
                التقارير الميدانية
              </h3>
              <p className="text-xs md:text-sm text-yaamur-text-light">
                {filteredReports.length} من {reports.length} تقرير
              </p>
            </div>

            {/* البحث والفلاتر */}
            <div className="space-y-3">
              <div className="relative">
                <Search className="absolute right-4 top-1/2 -translate-y-1/2 text-yaamur-text-light w-5 h-5" />
                <Input
                  type="text"
                  placeholder="ابحث عن مسجد، مشرف، حي، مدينة، رقم طلب..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-12 pr-12 text-base rounded-xl border-2 border-yaamur-secondary-dark focus:border-yaamur-primary"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {([
                  ["all", "الكل", counts.all],
                  ["draft", "جاري العمل", counts.draft],
                  ["completed", "مكتمل", counts.completed],
                ] as [StatusFilter, string, number][]).map(([value, label, n]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setStatusFilter(value)}
                    className={`px-4 h-9 rounded-full text-sm font-semibold border-2 transition-all ${statusFilter === value ? "bg-yaamur-primary text-white border-yaamur-primary" : "bg-white text-yaamur-text border-yaamur-secondary-dark hover:border-yaamur-primary"}`}
                  >
                    {label} <span className="opacity-70">({n})</span>
                  </button>
                ))}
                <span className="w-px bg-yaamur-secondary-dark mx-1" />
                {([
                  ["all", "كل الأنواع", counts.all],
                  ["inspection", "معاينة", counts.inspection],
                  ["final", "ختامي", counts.final],
                  ["linked", "مرتبط بطلب صيانة", counts.linked],
                ] as [KindFilter, string, number][]).map(([value, label, n]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setKindFilter(value)}
                    className={`px-4 h-9 rounded-full text-sm font-semibold border-2 transition-all ${kindFilter === value ? "bg-purple-700 text-white border-purple-700" : "bg-white text-yaamur-text border-yaamur-secondary-dark hover:border-purple-500"}`}
                  >
                    {label} <span className="opacity-70">({n})</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  className="h-10 rounded-xl border-2 border-yaamur-secondary-dark bg-white px-3 text-sm"
                >
                  <option value="all">كل الشهور</option>
                  {monthOptions.map((m) => (
                    <option key={m} value={m}>{monthLabel(m)}</option>
                  ))}
                </select>
                {user.role === "admin" ? (
                  <select
                    value={techFilter}
                    onChange={(e) => setTechFilter(e.target.value)}
                    className="h-10 rounded-xl border-2 border-yaamur-secondary-dark bg-white px-3 text-sm"
                  >
                    <option value="all">كل الفنيين</option>
                    {techOptions.map((id) => (
                      <option key={id} value={id}>{profiles[id] || "فني"}</option>
                    ))}
                  </select>
                ) : (
                  <div />
                )}
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as "newest" | "oldest" | "name")}
                  className="h-10 rounded-xl border-2 border-yaamur-secondary-dark bg-white px-3 text-sm"
                >
                  <option value="newest">الأحدث أولاً</option>
                  <option value="oldest">الأقدم أولاً</option>
                  <option value="name">اسم المسجد (أ-ي)</option>
                </select>
              </div>

              {hasActiveFilter && (
                <button type="button" onClick={resetFilters} className="text-sm text-red-600 hover:underline">
                  مسح الفلاتر
                </button>
              )}
            </div>

            {loading ? (
              <div className="text-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-yaamur-primary mx-auto mb-4"></div>
                <p className="text-yaamur-text-light">جاري تحميل التقارير...</p>
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="text-center py-12">
                <FileText className="w-12 h-12 md:w-16 md:h-16 text-yaamur-text-light mx-auto mb-4 opacity-50" />
                <p className="text-yaamur-text-light text-base md:text-lg">
                  {hasActiveFilter ? "لا توجد تقارير بهالفلتر" : "لا توجد تقارير حتى الآن"}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredReports.map((report, index) => {
                  const isFinal = report.report_kind === "final";
                  const statusClass =
                    report.status === "completed" ? "bg-green-100 text-green-700" : "bg-orange-100 text-orange-700";
                  return (
                    <Link
                      key={report.id}
                      href={`/field/report/${report.id}`}
                      className={`group flex flex-col rounded-2xl bg-white overflow-hidden border-2 ${isFinal ? "border-purple-200 hover:border-purple-500" : "border-yaamur-secondary-dark hover:border-yaamur-primary"} shadow-sm hover:shadow-lg transition-all fade-in-up`}
                      style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
                    >
                      <div className="relative h-36 bg-gradient-to-br from-yaamur-secondary to-yaamur-secondary-dark">
                        {report.mosques?.main_photo_url ? (
                          <Image
                            src={report.mosques.main_photo_url}
                            alt={report.mosques.name || "صورة المسجد"}
                            fill
                            className="object-cover group-hover:scale-105 transition-transform duration-300"
                            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                          />
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center">
                            <Building2 className="w-10 h-10 text-yaamur-primary" />
                          </div>
                        )}
                        <div className="absolute top-2 right-2 flex gap-1.5">
                          {isFinal && (
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-purple-600 text-white shadow">ختامي</span>
                          )}
                          <span className={`px-2.5 py-1 rounded-full text-xs font-bold shadow ${statusClass}`}>
                            {report.status === "completed" ? "مكتمل" : "جاري العمل"}
                          </span>
                        </div>
                      </div>
                      <div className="p-3 flex-1 flex flex-col gap-1.5">
                        <h4 className="font-bold text-yaamur-text truncate">{report.mosques?.name || "مسجد غير محدد"}</h4>
                        <div className="flex items-center gap-1 text-xs text-yaamur-text-light">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {[report.mosques?.district, report.mosques?.city].filter(Boolean).join("، ") || "الموقع غير محدد"}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-xs text-yaamur-text-light">
                          <User className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {(report.technician_id && profiles[report.technician_id]) || report.mosques?.supervisor_name || "—"}
                          </span>
                        </div>
                        <div className="mt-auto pt-1 flex items-center justify-between text-xs text-yaamur-text-light">
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" />
                            {new Date(report.created_at).toLocaleDateString("ar-SA")}
                          </span>
                          {report.rq_number && <span className="font-mono">#{report.rq_number}</span>}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
