// النسخة المحلية للفتح الفوري: منطق نقي قابل للاختبار.
// التطبيق يعرض آخر نسخة محفوظة على الجهاز فوراً عند وجود جلسة سابقة،
// ثم يحدّث بالخلفية. لا بيانات بلا جلسة، والخروج يمسح النسخة.

import { applyOps, applyLockOps } from './offline.js';
import {
  applySpaceOps, applyMeasurementOps, applyTypePriceOps,
} from './measurements.js';

// مفاتيح النسخة المحلية في مخزن meta، كلها مربوطة بالمستخدم حتى لا
// تظهر بيانات حساب لحساب آخر على الجهاز نفسه.
export function snapshotKeys(userId) {
  return {
    expenses: `cache:${userId}`,
    locks: `locks:${userId}`,
    spaces: `spaces:${userId}`,
    measurements: `measurements:${userId}`,
    typePrices: `typePrices:${userId}`,
    spacesSeeded: `spacesSeeded:${userId}`,
    savedAt: `snapshotAt:${userId}`,
  };
}

export function clearSnapshotKeys(userId) {
  return [...Object.values(snapshotKeys(userId)), 'lastUserId'];
}

// تطبيع ما قُرئ من مخزن meta إلى نسخة كاملة الشكل دائماً، حتى لو
// غاب بعضها من نسخة أقدم أو كان تالفاً.
export function normalizeSnapshot(values = {}) {
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    expenses: list(values.expenses),
    locks: values.locks && typeof values.locks === 'object' && !Array.isArray(values.locks)
      ? values.locks : {},
    spaces: list(values.spaces),
    measurements: list(values.measurements),
    typePrices: list(values.typePrices),
    spacesSeeded: Boolean(values.spacesSeeded),
    savedAt: values.savedAt || null,
  };
}

// نسخة موجودة فعلاً إن حُفظت مرة على الأقل (علامة الوقت) أو فيها بيانات.
// حساب بلا أي بيانات بعد جلب ناجح له نسخة فارغة صالحة للفتح الفوري.
export function hasLocalSnapshot(snapshot) {
  if (!snapshot) return false;
  return Boolean(
    snapshot.savedAt
    || snapshot.expenses?.length
    || snapshot.spaces?.length
    || snapshot.measurements?.length
    || snapshot.typePrices?.length
    || Object.keys(snapshot.locks || {}).length,
  );
}

// قراءة الجلسة المخزونة محلياً بصمت وبلا شبكة: مكتبة Supabase تحفظها
// في localStorage بمفتاح sb-<مرجع المشروع>-auth-token. وجودها يعني
// جلسة سابقة يمكن التحقق منها وتجديدها بالخلفية؛ غيابها يعني لا عرض
// لبيانات محلية أبداً.
export function readStoredSession(storage) {
  if (!storage) return null;
  try {
    const keys = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key) keys.push(key);
    }
    const baseKeys = [...new Set(keys
      .map((k) => k.replace(/\.\d+$/, ''))
      .filter((k) => /^sb-.+-auth-token$/.test(k)))];
    for (const key of baseKeys) {
      let raw = storage.getItem(key);
      if (!raw) {
        // جلسة مجزأة على مفاتيح مرقمة في بعض نسخ المكتبة: نجمعها بالترتيب.
        const chunks = keys
          .filter((k) => k.startsWith(key + '.'))
          .sort((a, b) => Number(a.slice(key.length + 1)) - Number(b.slice(key.length + 1)));
        if (!chunks.length) continue;
        raw = chunks.map((k) => storage.getItem(k) || '').join('');
      }
      if (!raw) continue;
      let parsed;
      try { parsed = JSON.parse(raw); } catch { continue; }
      // بعض النسخ تخزن الجلسة مباشرة وبعضها داخل currentSession.
      const session = parsed?.currentSession || parsed;
      const userId = session?.user?.id;
      if (userId && (session.access_token || session.refresh_token)) {
        return {
          userId,
          email: session.user.email || null,
          expiresAt: session.expires_at || null,
        };
      }
    }
  } catch { /* تخزين غير متاح: نعاملها كلا جلسة */ }
  return null;
}

// قرار بدء التشغيل:
// - instant: جلسة مخزونة + نسخة محلية، اعرض فوراً وحدّث بالخلفية.
// - session-fetch: جلسة مخزونة بلا نسخة، اعرض الهيكل واجلب بالخلفية.
// - login: لا جلسة مخزونة، شاشة تسجيل الدخول ولا بيانات معروضة.
export function decideBoot({ storedSession, snapshot }) {
  if (!storedSession?.userId) return 'login';
  return hasLocalSnapshot(snapshot) ? 'instant' : 'session-fetch';
}

// نتيجة التحقق الخلفي من الجلسة:
// - valid: جلسة صالحة لنفس المستخدم.
// - dead: الخادم وصل فعلاً ولا جلسة صالحة، امسح النسخة واعرض الدخول.
// - unknown: لا وصول للخادم، أبقِ العرض المحلي دون اتصال كما هو.
export function sessionOutcome({ reachable, sessionUserId, expectedUserId }) {
  if (sessionUserId && sessionUserId === expectedUserId) return 'valid';
  if (!reachable) return 'unknown';
  return 'dead';
}

// ما يُعرض فوراً: النسخة المحلية مع عمليات الطابور المعلقة مطبقة فوقها،
// فلا يختفي مصروف أو ذرعة بانتظار المزامنة عند الفتح ولا بعد التحديث.
export function applyQueueToSnapshot(snapshot, ops) {
  const mine = ops || [];
  return {
    expenses: applyOps(snapshot.expenses, mine),
    locks: applyLockOps(snapshot.locks, mine),
    spaces: applySpaceOps(snapshot.spaces, mine),
    measurements: applyMeasurementOps(snapshot.measurements, mine),
    typePrices: applyTypePriceOps(snapshot.typePrices, mine),
  };
}

// بصمة محتوى النسخة لمعرفة هل تغيّر شيء فعلاً بعد التحديث الخلفي،
// حتى لا يُعاد رسم الشاشة ويرتجف التمرير بلا سبب.
export function snapshotSignature(snapshot) {
  return JSON.stringify([
    snapshot.expenses, snapshot.locks, snapshot.spaces,
    snapshot.measurements, snapshot.typePrices,
  ]);
}
