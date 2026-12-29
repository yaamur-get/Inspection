/**
 * التحقق إن الفني فعلاً عند المسجد (مصداقية المعاينة والتنفيذ).
 * - المعاينة: الموقع يُؤخذ من جوال الفني فقط، ويُرفض إذا كان عند مقر الجمعية.
 * - صور «أثناء/بعد» في التقرير الختامي: تُرفض إذا الفني بعيد عن موقع المسجد المحفوظ.
 * المدير (admin) مستثنى.
 */

/**
 * مفتاح التحقق من الموقع. false = موقوف مؤقتاً (للتجربة من الجمعية).
 * رجّعه true بعد التجربة.
 */
export const LOCATION_CHECK_ENABLED = false;

/** موقع مقر الجمعية (جمعية يعمر للعناية بالمساجد — الدمام) من رابط قوقل ماب الرسمي */
export const HQ_LOCATION: { lat: number; lng: number } | null = { lat: 26.3960088, lng: 50.0775933 };

/** نطاق المقر بالمتر: داخله يُعتبر الفني في الجمعية (أقرب مسجد معروف للمقر يبعد قرابة 900 متر) */
export const HQ_RADIUS_M = 500;

/** المسافة المسموحة من المسجد بالمتر */
export const SITE_RADIUS_M = 300;

export const NOT_AT_MOSQUE_MESSAGE =
  "أنت لست في موقع المسجد. لازم تكون عند المسجد عشان تكمل.";

export const isFieldTechnician = (role?: string | null) =>
  LOCATION_CHECK_ENABLED && (role === "tech" || role === "technician");

/** المسافة بين نقطتين بالمتر */
export const distanceMeters = (
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
) => {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** موقع الجوال الحالي (دقة عالية) */
export const getCurrentPosition = () =>
  new Promise<{ lat: number; lng: number; accuracy: number }>((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("المتصفح لا يدعم خدمات الموقع"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      () => reject(new Error("تعذر الحصول على الموقع. فعّل خدمات الموقع للمتصفح وحاول مرة ثانية.")),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  });

/** هل الموقع عند مقر الجمعية؟ */
export const isAtHeadquarters = (pos: { lat: number; lng: number }) =>
  !!HQ_LOCATION && distanceMeters(pos, HQ_LOCATION) <= HQ_RADIUS_M;

/**
 * يتحقق إن الفني عند المسجد. يرجّع null إذا مسموح، أو رسالة الرفض.
 * إذا للمسجد إحداثيات محفوظة: لازم يكون ضمن المسافة المسموحة منها.
 * إذا ما له إحداثيات: يُرفض بس إذا كان عند مقر الجمعية.
 */
/** يطلع الإحداثيات من رابط قوقل ماب الكامل (q=lat,lng أو @lat,lng) — الروابط المختصرة ما تنقرأ */
export const coordsFromMapsLink = (link?: string | null) => {
  if (!link) return null;
  const m =
    link.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) ||
    link.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) ||
    link.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

export const checkAtMosque = async (mosque: {
  latitude?: number | null;
  longitude?: number | null;
  location_link?: string | null;
}): Promise<string | null> => {
  const pos = await getCurrentPosition();
  if (isAtHeadquarters(pos)) return NOT_AT_MOSQUE_MESSAGE;
  const saved =
    typeof mosque.latitude === "number" && typeof mosque.longitude === "number" && mosque.latitude !== 0
      ? { lat: mosque.latitude, lng: mosque.longitude }
      : coordsFromMapsLink(mosque.location_link);
  if (saved) {
    const d = distanceMeters(pos, saved);
    if (d > SITE_RADIUS_M) {
      return `${NOT_AT_MOSQUE_MESSAGE} (تبعد عنه تقريباً ${Math.round(d)} متر)`;
    }
  }
  return null;
};
