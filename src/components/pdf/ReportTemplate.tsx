/* eslint-disable @next/next/no-img-element */
import React from "react";
import { Report } from "@/types";
import {
  activeItemPhotoPairs,
  buildReportTableRows,
  chunkRowsByWeight,
  isItemArchived,
  orderedIssueItems,
  orderedIssuePhotos,
  subItemCaption,
  COST_ROWS_PER_PAGE,
  SPEC_ROWS_PER_PAGE,
  type CostRowData,
} from "@/lib/reportTables";

interface ReportTemplateProps {
  report: Report;
  reportDate: string;
  includeTerms?: boolean;
  hideCostDetails?: boolean;
  hideOperationalExpense?: boolean;
}

export const ReportTemplate = React.forwardRef<
  HTMLDivElement,
  ReportTemplateProps
>((
  {
    report,
    reportDate,
    includeTerms = true,
    hideCostDetails = false,
    hideOperationalExpense = false,
  },
  ref
) => {
  const getTableTitle = (baseTitle: string, pageIndex: number) =>
    pageIndex === 0 ? baseTitle : `استكمال ${baseTitle}`;

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);

  const mosques = report.mosques;
  const issues = report.report_issues || [];
  const isFinalReport = report.report_kind === "final";
  const mapLikePhoto =
    report.map_photo_url ||
    (issues[0]?.issue_photos && issues[0].issue_photos[0]
      ? issues[0].issue_photos[0].photo_url
      : undefined);

  // =====  =====
  const { itemRows, specRows, operationalExpense, grandTotal, nextRowNo } =
    buildReportTableRows(report, { hideOperationalExpense });

  const termsPageOne = [
    {
      title: "1. المساهمة في الترويج",
      body: "يتعهد مشرف المسجد بالمساهمة في جمع التبرعات والترويج للفرصة عبر قنواته المتاحة، بما يعزز من فرص نجاحها.",
    },
    {
      title: "2. ضوابط الاستمرار أو الإزالة للفرصة من المتجر",
      body: "سيتم إغلاق الفرصة من المتجر تلقائياً في حال عدم تحقيق نسب التقدم التالية خلال الفترة الزمنية المحددة:",
      bullets: [
        "أ- إذا كانت قيمة الفرصة أكثر من (50,000 ريال) — المدة القصوى: 60 يوم",
        "• بعد 30 يوم: إذا لم تتجاوز التبرعات نسبة 50%",
        "ب- إذا كانت قيمة الفرصة أقل من (50,000 ريال) — المدة القصوى: 45 يوم",
        "• بعد 20 يوم: إذا لم تتجاوز التبرعات نسبة 50%",
      ],
    },
    {
      title: "3. ثبات المواصفات والسعر بعد اعتماد الفرصة",
      body: "لا يجوز المطالبة بتغيير أو حذف أي بند من بنود المشروع بعد إدراجه في المتجر، وذلك لتأثيره على السعر المعتمد والفرصة المنشورة.",
    },
    {
      title: "4. تنفيذ المشروع فقط بإشراف الجمعية",
      body: "يُمنع تنفيذ أو تعديل أي بند من بنود المشروع دون إشراف الجمعية أو التنسيق معها، وفي حال المخالفة يتحمل مشرف المسجد كامل المسؤولية القانونية والإدارية.",
    },
    {
      title: "5. الامتناع عن التدخل في تنفيذ المشروع",
      body: "يُمنع التدخل أو تعطيل عمل الشركات المنفذة أو المتعاقدة مع الجمعية أثناء التنفيذ.",
    },
  ];

  const termsPageTwo = [
    {
      title: "6. ضوابط النشر والتسويق",
      body: "جميع الرسائل أو المواد التسويقية التي يُروّج لها من قبل المشرف لا تُعبّر عن الجمعية، إلا ما تم اعتماده رسمياً من فريق التسويق في الجمعية.",
    },
    {
      title: "7. تنظيم عرض الفرص في المتجر",
      body: "تُقسّم الفرصة حسب البنود والمبالغ، وتُدرج البنود وفقاً لأولويات يتم تحديدها من قبل مشرف المسجد.",
    },
    {
      title: "8. تحديد الأولويات",
      body: "مشرف المسجد هو المسؤول عن تحديد أولوية البنود المراد تسويقها وتنفيذها، ولا تُعرض البنود التالية إلا بعد اكتمال البنود ذات الأولوية.",
    },
    {
      title: "9. التصرف بالمبالغ في حال عدم اكتمال التمويل",
      body: "في حال انتهاء المدة المحددة دون اكتمال المبلغ، يتم تخصيص المبلغ لبند آخر داخل المشروع أو حسب الاتفاق.",
    },
    // بند الرسوم التشغيلية يسقط عند إيقاف المصروفات التشغيلية، وإلا تعارض نص الشروط مع الجدول
    ...(hideOperationalExpense
      ? []
      : [
          {
            title: "10. الرسوم التشغيلية",
            body: "جميع المبالغ تشمل رسوم تشغيل بنسبة 10% (مثل رسوم الدفع الإلكتروني وتشغيل المنصة).",
          },
        ]),
  ];

  //
  const operationalRow: CostRowData = {
    no: nextRowNo,
    item: "مصروفات تشغيلية بنسبة 10%",
    inclusions: [],
    qty: 1,
    unit: "عملية",
    unitPrice: operationalExpense,
    total: operationalExpense,
    isOperational: true,
  };

  const costTableBaseTitle = isFinalReport
    ? "بنود الصيانة والتكاليف"
    : hideCostDetails
      ? "جدول الكميات"
      : "جدول التكلفة";
  const visibleCostRows =
    hideCostDetails || hideOperationalExpense
      ? itemRows
      : [...itemRows, operationalRow];
  const costTablePages = chunkRowsByWeight(visibleCostRows, COST_ROWS_PER_PAGE);
  const normalizedCostTablePages = costTablePages.length > 0 ? costTablePages : [[]];
  const specTablePages = isFinalReport ? [] : chunkRowsByWeight(specRows, SPEC_ROWS_PER_PAGE);

  // =====  =====
  const Header: React.FC = () => (
    <>
      <div className="top-line" />
      <div className="top-logoY">
        <img src="/logo/logo-topline.svg" alt="" />
      </div>
      <div className="top-logoM">
        <img
          src="/logo/Ministry_of_islamic_affairs_in_saudi_arabia_Logo.svg"
          alt=""
        />
      </div>
      {report.stamp_url && (
        <div className="top-stamp">
          <img src={report.stamp_url} alt="" crossOrigin="anonymous" />
        </div>
      )}
    </>
  );

  const Footer: React.FC = () => (
    <>
      <div className="date-row">
        <span className="tag">📅 تاريخ إعداد التقرير:</span>
        <span className="tag dateText">{reportDate}</span>
      </div>
      <div className="bottom-line" />
      <div className="footer">
        <div className="info" id="footerInfo">
          جمعية متخصصة في تلبيةاحتياج المساجد في البناء-الصيانة-التشغيل-العناية-السقيا وجميع مايخدم بيوت الله
        </div>
        <div className="footerinfo">
          <div className="imglogo" />
          <p id="footerSocial">Yaamur_org 📱</p>
        </div>
        <div className="footerinfo">
          <div className="imglogo" />
          <p id="footerSite">https://yaamur.org.sa 🌍</p>
        </div>
        <div className="footerinfo">
          <div className="imglogo" />
          <p id="footerEmail">info@yaamur.org.sa 📧</p>
        </div>
        <div className="footerinfo">
          <div className="imglogo" />
          <p id="footerStore">https://store.yaamur.org.sa 🛍️</p>
        </div>
      </div>
    </>
  );

  return (
    <div ref={ref} className="report-wrapper">
      <style>{`
        :root{
          --bg:#f3f7ee;
          --line:#2d6f5f;
          --accent:#005f46;
          --muted:#005B36;
          --ink:#1f2d2a;
        }

        @import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap');

        @font-face{
          font-family:"NeoSansArabic";
          src:url("/fonts/DGShamael-Regular.ttf") format("truetype");
          font-display:swap;
        }

        @font-face{
          font-family:"NeoSansArabicMedium";
          src:url("/fonts/NeoSansArabicMedium.ttf") format("truetype");
          font-display:swap;
        }

        .report-wrapper{
          margin:0;
          background:#fafafa;
          color:var(--ink);
          direction:rtl;
          font-family:"NeoSansArabic","Tajawal",system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;
        }

        *{ box-sizing:border-box; }

        .doc{
          display:flex;
          flex-direction:column;
         
        }

        .page{
          width: 1123px;
          height: 794px;
              padding:0 0;
              margin:0 0;
              background:#f3f7ee;        /* نفس var(--bg) */
              border:1px solid #e0e7e4;
              position:relative;
              overflow:hidden;
            
        }

        
        .content{
          position:absolute;
          inset:105px 64px 110px 64px;
        }

        /* Header */
        .top-line{
          position:absolute;
          left:64px;
          right:64px;
          top:78px;
          height:2px;
          background:var(--line);
          opacity:.7;
        }

        .top-logoY,
        .top-logoM{
          position:absolute;
          top:78px;
          height:2px;
          background:#005f46;
        }

        .top-logoY{ left:700px; }
        .top-logoY img{
          position:absolute;
          left:39px;
          top:-39px;
          height:30px;
          max-width:300px;
        }

        .top-stamp{
          position:absolute;
          left:270px;
          top:8px;
          height:68px;
          display:flex;
          align-items:center;
        }
        .top-stamp img{
          height:64px;
          max-width:180px;
          object-fit:contain;
        }

        .top-logoM{ left:190px; }
        .top-logoM img{
          position:absolute;
          top:-75px;
          height:70px;
          max-width:300px;
        }

        /* Footer */
        .date-row{
          position:absolute;
          right:64px;
          bottom:92px;
          display:flex;
         
          color:#0e4d3b;
        }

        .tag{
          padding:8px 14px;
          border-radius:8px;
          font-weight:700;
        }

        .bottom-line{
          position:absolute;
          left:64px;
          right:64px;
          bottom:88px;
          height:2px;
          background:#1f2d2a;
          opacity:.6;
        }

        .footer{
          position:absolute;
          left:64px;
          right:64px;
          bottom:25px;
          display:flex;
          justify-content:space-between;
          align-items:center;
          flex-wrap:wrap;
          gap:10px;
          color:var(--muted);
          font-size:12px;
          direction:rtl;
        }

        .footer > div{
          display:flex;
          align-items:center;
          gap:8px;
          padding-left:20px;
        }

        .footer .info{
          flex:3;
          max-width:600px;
          line-height:1.6;
        }

        .footerinfo{
          display:flex;
          flex-direction:column;
          align-items:center;
          gap:1px;
          padding-left:0;
          max-width:350px;
          text-align:center;
        }

        .footerinfo img{
          max-width:29px;
          max-height:29px;
        }

        .footerinfo p{
          margin:0;
        }

        /* Shared */
        .right{
          display:flex;
          flex-direction:column;
          gap:38px;
        }

        .brand img{
          width:400px;
          height:200px;
          object-fit:contain;
        }

        .title-card h1{
          margin:0;
          color:var(--accent);
          font-size:44px;
          font-weight:700;
        }

        .subtitle{
          margin-top:10px;
          font-size:28px;
          color:#0e4d3b;
        }

        .photo-wrap{
          border-radius:8px;
          overflow:hidden;
          display:flex;
          align-items:center;
          justify-content:center;
        }

        .photo-wrap img{
          width:80%;
          height:80%;
          object-fit:cover;
        }

        /* Page 2 blocks */
        .mosque-bnod{
          display:flex;
          align-items:center;
          justify-content:flex-start;
          gap:12px;
          margin:1px 0;
        }

        .mosque-bnod p{
          font-size:22px;
        }

        .mosque-bnod .label{
          margin:0;
          color:#0e4d3b;
          font-weight:600;
        }

        .mosque-bnod .name{
          margin:0;
          word-break: break-all;
          color:#1f2d2a;
          
        }

        /* Issue pages (page 3 & 4 style) */
        .visit-title{
          color:#0e4d3b;
          font-size:24px;
          font-weight:700;
          text-align:center;
          margin-top:-18px;
        }

        .ba-card{
          position:relative;
        }

        .ba-empty{
          width:100%;
          height:380px;
          display:flex;
          align-items:center;
          justify-content:center;
          background:#f3f4f6;
          color:#9ca3af;
          font-size:16px;
          border:1px dashed #d1d5db;
        }

        .ba-tag{
          position:absolute;
          top:110px;
          background:#f2c94c;
          color:#1f2d2a;
          font-size:16px;
          font-weight:700;
          padding:4px 16px;
          border-radius:3px;
        }

        .ba-tag-right{ right:-14px; }
        .ba-tag-left{ left:-14px; }
        .ba-tag-during{ background:#93c5fd; }

        .p4-wrap{
          display:flex;
          flex-direction:column;
          align-items:center;
          gap:18px;
        }

        .p4-row{
          display:flex;
          justify-content:center;
          align-items:flex-start;
          gap:28px;
        }

        .p4-card{
          display:flex;
          flex-direction:column;
          align-items:center;
          gap:10px;
          width:312px;
        }

        .p4-card img{
          width:100%;
          height:380px;
          object-fit:cover;
          background:#fff;
        }

        .p4-sub{
          padding:6px 14px;
          font-size:18px;
          text-align:center;
          min-width:140px;
        }

        .p4-main{
          text-align:center;
          color:#0e4d3b;
          font-size:22px;
          font-weight:700;
        }

        /* Cost table page */
        .p5-wrap{
          display:flex;
          flex-direction:column;
          justify-content:flex-start;
          align-items:center;
          padding:0;
          gap:10px;
        }

        .table-title{
          margin:0;
          color:#0e4d3b;
          font-size:18px;
          font-weight:800;
          line-height:1.2;
        }

        table.cost{
          border-collapse:collapse;
          width:100%;
          max-width:1200px;
          font-size:14px;
          text-align:center;
          background:#fff;
          direction:rtl;
        }

        .cost th,
        .cost td{
          border:1px solid #2d6f5f;
          padding:6px 10px;
          vertical-align:middle;
          line-height:1.2;
        }

        .cost th{
          background:#4a8c5f;
          color:#fff;
          font-weight:700;
        }

        .cost tr:nth-child(even) td{
          background:#f3f7ee;
        }

        /* البنود الفرعية المتضمّنة: داخل نفس خلية البند وبنفس خلفية الصف، والتسعير للأب فقط */
        .item-name{
          display:block;
        }

        .item-inclusions{
          list-style:none;
          margin:3px 0 0;
          padding:0;
          text-align:right;
          direction:rtl;
        }

        .item-inclusions li{
          position:relative;
          padding-inline-start:12px;
          font-size:11px;
          line-height:1.35;
          color:#3c534c;
        }

        .item-inclusions li::before{
          content:"•";
          position:absolute;
          inset-inline-start:0;
          color:#2d6f5f;
        }

        .cost tfoot td{
          background:#d9f0e0;
          font-weight:bold;
        }

        table.specs{
          border-collapse:collapse;
          width:100%;
          max-width:1200px;
          font-size:16px;
          text-align:right;
          background:#fff;
          direction:rtl;
        }

        .specs th,
        .specs td{
          border:1px solid #2d6f5f;
          padding:8px 10px;
          vertical-align:middle;
          line-height:1.25;
        }

        .specs th{
          background:#4a8c5f;
          color:#fff;
          font-weight:700;
          text-align:center;
        }

        .specs tr:nth-child(even) td{
          background:#f3f7ee;
        }

        .specs .item-inclusions li{
          font-size:12px;
        }

        .terms-wrap{
          display:flex;
          flex-direction:column;
          gap:14px;
          padding:8px 0;
          line-height:1.55;
          color:#1f2d2a;
        }

        .content.terms-wrap{
          inset:105px 64px 132px 64px;
        }

        .terms-page-one{
          line-height:1.45;
        }

        .terms-page-one .terms-list{
          gap:8px;
        }

        .terms-page-one .terms-item-title{
          font-size:17px;
        }

        .terms-page-one .terms-item-body{
          font-size:14px;
        }

        .terms-page-one .terms-bullets{
          gap:2px;
          margin-right:10px;
        }

        .terms-title{
          margin:0;
          color:var(--accent);
          font-size:23px;
          font-weight:800;
        }

        .terms-intro{
          margin:0;
          font-size:16px;
          color:#0e4d3b;
          font-weight:600;
        }

        .terms-list{
          display:flex;
          flex-direction:column;
          gap:10px;
        }

        .terms-item{
          display:flex;
          flex-direction:column;
          gap:4px;
        }

        .terms-item-title{
          margin:0;
          font-size:18px;
          font-weight:700;
          color:#0e4d3b;
        }

        .terms-item-body{
          margin:0;
          font-size:15px;
        }

        .terms-bullets{
          display:flex;
          flex-direction:column;
          gap:4px;
          margin-right:12px;
          font-size:15px;
        }

        .terms-signature{
          margin-top:4px;
          border-top:1px solid #2d6f5f;
          padding-top:10px;
          display:flex;
          flex-direction:column;
          gap:8px;
        }

        .signature-title{
          margin:0;
          color:#0e4d3b;
          font-size:17px;
          font-weight:700;
        }

        .signature-line{
          margin:0;
          font-size:16px;
          font-weight:600;
        }

        .thanks-wrap{
          display:flex;
          align-items:center;
          justify-content:center;
          text-align:center;
        }

        .thanks-page{
          background:#007248;
        }

        .thanks-text{
          margin:0;
          color:#ffffff;
          font-size:54px;
          font-family:"NeoSansArabicMedium","Tajawal",sans-serif;
          font-weight:500;
          letter-spacing:normal;
          direction:rtl;
          unicode-bidi:plaintext;
          white-space:nowrap;
          line-height:1.2;
          text-rendering:optimizeLegibility;
        }

        @media print{
          @page{
            size:A4 landscape;
            margin:0;
          }
          .report-wrapper{
            background:var(--bg);
            padding:0;
          }
          .doc{
            gap:0;
          }
          .page{
            border:0 0;
            border-radius:0;
           width: 1123px;
           height: 794px;
          }
        }
      `}</style>
        
      <div className="doc">
        {/* */}
        <section className="page">
          <Header />
          <div
            className="content"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "48px",
            }}
          >
            <div className="right">
              <div className="brand">
                <img src="/logo/logo-brand.svg" alt="" />
              </div>
              <div className="title-card">
                <h1>{isFinalReport ? "التقرير الختامي" : "تقرير المعاينة"}</h1>
                <div className="subtitle">
                  {mosques?.name || "غير محدد"}
                </div>
                <div className="subtitle" style={{ opacity: 0.9 }}>
                  {(mosques?.district || "") + (", ")+
                    (mosques?.city ? `${mosques.city}` : "")}
                </div>
              </div>
            </div>

            <div className="photo-wrap">
              {mosques?.main_photo_url && (
                <img
                  src={mosques.main_photo_url}
                  alt="صورة المسجد الاساسية"
                  crossOrigin="anonymous"
                />
              )}
            </div>
          </div>
          <Footer />
        </section>

        {/* */}
        <section className="page">
          <Header />
          <div
            className="content"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "48px",
            }}
          >
            <div className="right">
              <div className="title-card">
                <h1>بنود الطلب</h1>
              </div>

              <div className="mosque-bnod">
                <div>
                  <p className="label">👤 اسم مشرف المسجد:</p>
                  <p className="name">
                    {mosques?.supervisor_name || "غير محدد"}
                  </p>
                </div>
              </div>

              <div className="mosque-bnod">
                <div>
                  <p className="label">📞 رقم جوال مشرف المسجد:</p>
                  <p className="name">
                    {mosques?.supervisor_phone || "غير محدد"}
                  </p>
                </div>
              </div>

              <div className="mosque-bnod">
                <div>
                  <p className="label">📍 الموقع:</p>
                  <p className="name">
                    {mosques?.location_link ||
                      (mosques
                        ? `${mosques.district || ""} ${
                            mosques.city || ""
                          }`
                        : "غير محدد")}
                  </p>
                </div>
              </div>
            </div>

            <div className="photo-wrap">
              {/* \\*/}
              {mapLikePhoto ? (
                <img
                  src={mapLikePhoto}
                  alt="¯"
                  crossOrigin="anonymous"
                />
              ) : (
                <div
                  style={{
                    padding: 16,
                    textAlign: "center",
                    width: "100%",
                    fontSize: 20,
                  }}
                >
                  {mosques?.location_link || "غير محدد"}
                </div>
              )}
            </div>
          </div>
          <Footer />
        </section>

        {/* */}
        {issues.map((issue, issueIndex) => {
          const photos = orderedIssuePhotos(issue);
          const items = orderedIssueItems(issue);

          // التقرير الختامي مثل نموذجهم اليدوي: صفحة «قبل» بثلاث صور ثم صفحة «بعد» بنفس الترتيب
          if (isFinalReport) {
            const afterPhotos = issue.issue_after_photos || [];
            const duringPhotos = issue.issue_during_photos || [];
            const afterFor = (order: number) =>
              afterPhotos.find((photo) => photo.photo_order === order)?.photo_url;
            const duringFor = (order: number) =>
              duringPhotos.find((photo) => photo.photo_order === order)?.photo_url;
            const phaseLabel = { before: "قبل", during: "أثناء", after: "بعد" } as const;

            type Slot = { key: string; order: number; before?: string; caption?: string };
            let allSlots: Slot[] = [];
            let pageCaption = "";
            if (issue.issue_type === "single") {
              if (isItemArchived(items[0])) return null;
              allSlots = photos.map((photo) => ({
                key: photo.id,
                order: photo.photo_order,
                before: photo.photo_url,
              }));
              pageCaption = subItemCaption(items[0], issue.main_items?.name_ar || "");
            } else {
              allSlots = activeItemPhotoPairs(issue).map(({ item, photo }) => ({
                key: item.id,
                order: photo.photo_order,
                before: photo.photo_url,
                caption: subItemCaption(item),
              }));
            }
            if (allSlots.length === 0) return null;
            // كل 3 صور في صفحة، مثل نموذجهم اليدوي
            const slotGroups: Slot[][] = [];
            for (let i = 0; i < allSlots.length; i += 3) slotGroups.push(allSlots.slice(i, i + 3));

            const renderPhase = (slots: Slot[], groupIndex: number, phase: "before" | "during" | "after") => (
              <section key={`issue-${issueIndex}-${groupIndex}-${phase}`} className="page">
                <Header />
                <div className="content p4-wrap">
                  <div className="visit-title">تقرير الزيارة الميدانية</div>
                  <div className="p4-row">
                    {(phase === "during" ? slots.filter((slot) => duringFor(slot.order)) : slots).map((slot, slotIndex, shown) => {
                      const url =
                        phase === "before"
                          ? slot.before
                          : phase === "during"
                            ? duringFor(slot.order)
                            : afterFor(slot.order);
                      const showTag = slotIndex === 0 || slotIndex === shown.length - 1;
                      return (
                        <figure className="p4-card ba-card" key={`${phase}-${slot.key}`}>
                          {url ? (
                            <img src={url} alt={phaseLabel[phase]} crossOrigin="anonymous" />
                          ) : (
                            <div className="ba-empty">لا توجد صورة</div>
                          )}
                          {showTag && (
                            <span className={`ba-tag ${slotIndex === 0 && shown.length > 1 ? "ba-tag-right" : slotIndex === 0 ? "ba-tag-right" : "ba-tag-left"}${phase === "during" ? " ba-tag-during" : ""}`}>
                              {phaseLabel[phase]}
                            </span>
                          )}
                          {slot.caption && <figcaption className="p4-sub">{slot.caption}</figcaption>}
                        </figure>
                      );
                    })}
                  </div>
                  {pageCaption && <div className="p4-sub">{pageCaption}</div>}
                </div>
                <Footer />
              </section>
            );

            return (
              <React.Fragment key={`issue-${issueIndex}`}>
                {slotGroups.map((slots, groupIndex) => (
                  <React.Fragment key={`group-${groupIndex}`}>
                    {renderPhase(slots, groupIndex, "before")}
                    {/* «أثناء» اختيارية: صفحتها تطلع بس إذا فيه صورة أثناء في هالمجموعة */}
                    {slots.some((slot) => duringFor(slot.order)) &&
                      renderPhase(slots, groupIndex, "during")}
                    {renderPhase(slots, groupIndex, "after")}
                  </React.Fragment>
                ))}
              </React.Fragment>
            );
          }

          // single: الصور الثلاث كلها لبند واحد، فأرشفته تُسقط الصفحة كاملة
          if (issue.issue_type === "single" && photos.length >= 3) {
            if (isItemArchived(items[0])) return null;

            // أكثر من 3 صور: كل 3 صور في صفحة
            const photoGroups: typeof photos[] = [];
            for (let i = 0; i < photos.length; i += 3) photoGroups.push(photos.slice(i, i + 3));

            return photoGroups.map((group, groupIndex) => (
              <section key={`issue-${issueIndex}-${groupIndex}`} className="page">
                <Header />
                <div className="content p4-wrap">
                  <div className="p4-row">
                    {group.map((photo, photoIndex) => (
                      <figure className="p4-card" key={photoIndex}>
                        <img
                          src={photo.photo_url}
                          alt={`بند 1 ${photoIndex + 1}`}
                          crossOrigin="anonymous"
                        />
                      </figure>
                    ))}
                  </div>
                  <div className="p4-main">
                    {issue.main_items?.name_ar || "بند اساسي غير محدد"}
                  </div>
                  {items[0] && (
                    <div className="p4-sub">
                      {subItemCaption(items[0], "بند فرعي غير محدد")}
                    </div>
                  )}
                </div>
                <Footer />
              </section>
            ));
          }

          // multiple: كل صورة لبندها، فالبند المؤرشف يذهب هو وصورته وتبقى البقية
          if (
            issue.issue_type === "multiple" &&
            photos.length >= 3 &&
            items.length >= 3
          ) {
            const pairs = activeItemPhotoPairs(issue).slice(0, 3);
            if (pairs.length === 0) return null;

            return (
              <section key={`issue-${issueIndex}`} className="page">
                <Header />
                <div className="content p4-wrap">
                  <div className="p4-row">
                    {pairs.map(({ item, photo }, photoIndex) => (
                      <figure className="p4-card" key={item.id}>
                        <img
                          src={photo.photo_url}
                          alt={`بند فرعي ${photoIndex + 1}`}
                          crossOrigin="anonymous"
                        />
                        <figcaption className="p4-sub">
                          {subItemCaption(item)}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                  <div className="p4-main">
                    {issue.main_items?.name_ar || "بند اساسي غير محدد"}
                  </div>
                </div>
                <Footer />
              </section>
            );
          }

          return null;
        })}

        {normalizedCostTablePages.map((rows, pageIndex) => (
          <section className="page" key={`cost-page-${pageIndex}`} data-pdf-table-page="true">
            <Header />
            <div className="content p5-wrap">
              <h2 className="table-title">{getTableTitle(costTableBaseTitle, pageIndex)}</h2>
              <table className="cost">
                <thead>
                  <tr>
                    {hideCostDetails ? (
                      <>
                        <th>البند</th>
                        <th>العدد</th>
                        <th>الوحدة</th>
                      </>
                    ) : (
                      <>
                        <th>م</th>
                        <th>البند</th>
                        <th>العدد</th>
                        <th>الوحدة</th>
                        <th>التكلفة الفردية بالريال</th>
                        <th>التكلفة الإجمالية بالريال</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const isOp = row.isOperational;
                    const itemCell = (
                      <>
                        <span className="item-name">{row.item}</span>
                        {row.inclusions.length > 0 && (
                          <ul className="item-inclusions">
                            {row.inclusions.map((inclusion, inclusionIndex) => (
                              <li key={`${row.no}-inc-${inclusionIndex}`}>{inclusion}</li>
                            ))}
                          </ul>
                        )}
                      </>
                    );

                    return (
                      <tr key={`${row.no}-${index}`}>
                        {hideCostDetails ? (
                          <>
                            <td>{itemCell}</td>
                            <td>{row.qty}</td>
                            <td>{row.unit}</td>
                          </>
                        ) : isOp ? (
                          <>
                            <td>{row.no}</td>
                            <td colSpan={4} style={{ textAlign: "center" }}>
                              {row.item}
                            </td>
                            <td>{formatCurrency(row.total)}</td>
                          </>
                        ) : (
                          <>
                            <td>{row.no}</td>
                            <td>{itemCell}</td>
                            <td>{row.qty}</td>
                            <td>{row.unit}</td>
                            <td>{formatCurrency(row.unitPrice)}</td>
                            <td>{formatCurrency(row.total)}</td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                {!hideCostDetails && pageIndex === normalizedCostTablePages.length - 1 && (
                  <tfoot>
                    <tr>
                      <td colSpan={5}>إجمالي التكلفة</td>
                      <td>{formatCurrency(grandTotal)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            <Footer />
          </section>
        ))}

        {specTablePages.map((rows, pageIndex) => (
          <section className="page" key={`spec-page-${pageIndex}`} data-pdf-table-page="true">
            <Header />
            <div className="content p5-wrap">
              <h2 className="table-title">{getTableTitle("جدول المواصفات", pageIndex)}</h2>
              <table className="specs">
                <thead>
                  <tr>
                    <th>رقم البند</th>
                    <th>البند الفرعي</th>
                    <th>المسبب</th>
                    <th>المواصفات</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`spec-${row.no}`}>
                      <td style={{ textAlign: "center" }}>{row.no}</td>
                      <td>
                        <span className="item-name">{row.sub_item}</span>
                        {row.inclusions.length > 0 && (
                          <ul className="item-inclusions">
                            {row.inclusions.map((inclusion, inclusionIndex) => (
                              <li key={`spec-${row.no}-inc-${inclusionIndex}`}>{inclusion}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td>{row.cause}</td>
                      <td>{row.spec}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Footer />
          </section>
        ))}

        {includeTerms && (
          <>
            <section className="page">
              <Header />
              <div className="content terms-wrap terms-page-one">
                <h2 className="terms-title">الشروط والأحكام الخاصة بفتح فرص التبرع عبر متجر جمعية يعمر:</h2>
                <p className="terms-intro">
                  لضمان جودة تنفيذ المشاريع وتحقيق الأثر المستدام في خدمة المساجد، يشترط قبل فتح أي فرصة تبرع عبر متجر جمعية يعمر، موافقة مشرف المسجد والتزامه بالشروط التالية:
                </p>

                <div className="terms-list">
                  {termsPageOne.map((term) => (
                    <div className="terms-item" key={term.title}>
                      <p className="terms-item-title">{term.title}</p>
                      <p className="terms-item-body">{term.body}</p>
                      {term.bullets && (
                        <div className="terms-bullets">
                          {term.bullets.map((bullet) => (
                            <p className="terms-item-body" key={bullet}>{bullet}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <Footer />
            </section>

            <section className="page">
              <Header />
              <div className="content terms-wrap terms-page-two">
                <div className="terms-list">
                  {termsPageTwo.map((term) => (
                    <div className="terms-item" key={term.title}>
                      <p className="terms-item-title">{term.title}</p>
                      <p className="terms-item-body">{term.body}</p>
                    </div>
                  ))}
                </div>

                <div className="terms-signature">
                  <p className="signature-title">يرجى التوقيع أدناه للإقرار بالاطلاع والموافقة على هذه الشروط:</p>
                  <p className="signature-line">الاسم: ______________________</p>
                  <p className="signature-line">الصفة: ______________________ (إمام / مؤذن / مشرف مسجد)</p>
                  <p className="signature-line">التوقيع: ____________________</p>
                  <p className="signature-line">التاريخ: ____/____/____</p>
                </div>
              </div>
              <Footer />
            </section>
          </>
        )}

        <section className="page thanks-page">
         
          <div className="content thanks-wrap">
            <p className="thanks-text">شكراً لكم</p>
          </div>
          
        </section>
      </div>
    </div>
  );
});

ReportTemplate.displayName = "ReportTemplate";

