// اختبارات الفتح الفوري والتحديث بالخلفية: النسخة المحلية، قراءة
// الجلسة المخزونة، قرار بدء التشغيل، دمج الطابور المعلّق فوق النسخة،
// مسح النسخة عند الخروج، وعدم إظهار بيانات بلا جلسة.
// التشغيل: node tests/instant-open.test.mjs
import assert from 'node:assert/strict';
import {
  snapshotKeys, clearSnapshotKeys, normalizeSnapshot, hasLocalSnapshot,
  readStoredSession, decideBoot, sessionOutcome,
  applyQueueToSnapshot, snapshotSignature,
} from '../snapshot.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

const fakeStorage = (entries) => ({
  length: Object.keys(entries).length,
  key: (i) => Object.keys(entries)[i] ?? null,
  getItem: (k) => entries[k] ?? null,
});
const sessionJson = (userId) => JSON.stringify({
  access_token: 'a', refresh_token: 'r', expires_at: 9999999999,
  user: { id: userId, email: 'h@example.com' },
});

const fullSnapshot = () => normalizeSnapshot({
  expenses: [{ id: 'e1', section: 'cube', type: 'materials', amount: 1000, description: 'بلوك', expense_date: '2026-12-29', created_at: '2026-12-29T00:00:00Z' }],
  locks: { structure: true },
  spaces: [{ id: 's1', name: 'حمام', sort_order: 0, created_at: '2026-12-29T00:00:00Z' }],
  measurements: [{ id: 'm1', space_id: 's1', work_type: 'porcelain_floor', length_m: 1.4, width_m: 2.8, created_at: '2026-12-29T00:00:00Z' }],
  typePrices: [{ work_type: 'porcelain_floor', unit_price: 15000 }],
  spacesSeeded: true,
  savedAt: '2026-12-31T00:00:00Z',
});

// حفظ واسترجاع النسخة: المفاتيح مربوطة بالمستخدم وتغطي كل العرض الفوري.
check('مفاتيح النسخة المحلية مربوطة بالمستخدم وتشمل كل البيانات', () => {
  const keys = snapshotKeys('u1');
  assert.deepEqual(Object.values(keys).sort(), [
    'cache:u1', 'locks:u1', 'measurements:u1', 'snapshotAt:u1',
    'spaces:u1', 'spacesSeeded:u1', 'typePrices:u1',
  ]);
  assert.notEqual(snapshotKeys('u1').expenses, snapshotKeys('u2').expenses);
});

check('تطبيع نسخة ناقصة أو تالفة إلى شكل كامل آمن', () => {
  const snap = normalizeSnapshot({ expenses: 'x', locks: [1], spaces: null });
  assert.deepEqual(snap.expenses, []);
  assert.deepEqual(snap.locks, {});
  assert.deepEqual(snap.spaces, []);
  assert.equal(snap.savedAt, null);
});

check('نسخة فارغة محفوظة مرة صالحة للفتح الفوري، وغيابها لا', () => {
  assert.equal(hasLocalSnapshot(normalizeSnapshot({ savedAt: '2026-12-31T00:00:00Z' })), true);
  assert.equal(hasLocalSnapshot(normalizeSnapshot({})), false);
  assert.equal(hasLocalSnapshot(fullSnapshot()), true);
  assert.equal(hasLocalSnapshot(null), false);
});

// قراءة الجلسة المخزونة بلا شبكة.
check('قراءة جلسة Supabase المخزونة محلياً', () => {
  const storage = fakeStorage({ 'sb-abc-auth-token': sessionJson('u1'), other: 'x' });
  const stored = readStoredSession(storage);
  assert.equal(stored.userId, 'u1');
  assert.equal(stored.email, 'h@example.com');
});

check('لا جلسة مخزونة أو تالفة يعني لا عرض لبيانات', () => {
  assert.equal(readStoredSession(fakeStorage({})), null);
  assert.equal(readStoredSession(fakeStorage({ 'sb-abc-auth-token': 'not-json' })), null);
  assert.equal(readStoredSession(fakeStorage({ 'sb-abc-auth-token': '{"user":{}}' })), null);
  assert.equal(readStoredSession(null), null);
});

// قرار بدء التشغيل: العرض الفوري قبل اكتمال أي جلب.
check('جلسة ونسخة محلية يعني فتحاً فورياً من المحلي', () => {
  assert.equal(decideBoot({
    storedSession: { userId: 'u1' }, snapshot: fullSnapshot(),
  }), 'instant');
});

check('جلسة بلا نسخة تجلب بالخلفية، وبلا جلسة شاشة الدخول', () => {
  assert.equal(decideBoot({
    storedSession: { userId: 'u1' }, snapshot: normalizeSnapshot({}),
  }), 'session-fetch');
  assert.equal(decideBoot({
    storedSession: null, snapshot: fullSnapshot(),
  }), 'login');
});

// نتيجة التحقق الخلفي من الجلسة.
check('جلسة صالحة لنفس المستخدم تبقى', () => {
  assert.equal(sessionOutcome({
    reachable: true, sessionUserId: 'u1', expectedUserId: 'u1',
  }), 'valid');
});

check('خادم وصل ولا جلسة يعني جلسة منتهية تمسح وتدخل من جديد', () => {
  assert.equal(sessionOutcome({
    reachable: true, sessionUserId: null, expectedUserId: 'u1',
  }), 'dead');
  assert.equal(sessionOutcome({
    reachable: true, sessionUserId: 'u2', expectedUserId: 'u1',
  }), 'dead');
});

check('لا وصول للخادم يعني إبقاء العرض المحلي دون اتصال', () => {
  assert.equal(sessionOutcome({
    reachable: false, sessionUserId: null, expectedUserId: 'u1',
  }), 'unknown');
});

// دمج الطابور المعلّق فوق النسخة عند الفتح وبعد التحديث الخلفي.
check('عمليات معلقة تظهر فوق النسخة المحلية عند الفتح الفوري', () => {
  const ops = [
    { opId: '1', userId: 'u1', kind: 'insert', expenseId: 'e2', payload: { id: 'e2', section: 'cube', type: 'labor', amount: 500, description: 'عمال', expense_date: '2026-12-31', created_at: '2026-12-31T00:00:00Z' } },
    { opId: '2', userId: 'u1', kind: 'section-lock', expenseId: 'lock:finishing', payload: { section: 'finishing', locked: true } },
    { opId: '3', userId: 'u1', kind: 'type-price-set', expenseId: 'price:porcelain_floor', payload: { work_type: 'porcelain_floor', unit_price: 16000 } },
    { opId: '4', userId: 'u1', kind: 'measurement-insert', expenseId: 'm2', payload: { id: 'm2', space_id: 's1', work_type: 'ceramic_wall', length_m: 2, width_m: 2, created_at: '2026-12-31T00:00:00Z' } },
  ];
  const shown = applyQueueToSnapshot(fullSnapshot(), ops);
  assert.equal(shown.expenses.length, 2);
  assert.equal(shown.expenses.find((e) => e.id === 'e2')._pending, true);
  assert.equal(shown.locks.structure, true);
  assert.equal(shown.locks.finishing, true);
  assert.equal(shown.typePrices[0].unit_price, 16000);
  assert.equal(shown.measurements.length, 2);
});

check('حذف معلّق يخفي من النسخة، وبعد التحديث بلا عمليات تبقى النسخة', () => {
  const snap = fullSnapshot();
  const shown = applyQueueToSnapshot(snap, [
    { opId: '1', userId: 'u1', kind: 'delete', expenseId: 'e1', payload: {} },
  ]);
  assert.equal(shown.expenses.length, 0);
  const afterRefresh = applyQueueToSnapshot(snap, []);
  assert.equal(afterRefresh.expenses.length, 1);
  assert.equal(afterRefresh.spaces.length, 1);
});

// مسح النسخة عند الخروج.
check('مسح النسخة عند الخروج يشمل كل المفاتيح وآخر مستخدم', () => {
  const keys = clearSnapshotKeys('u1');
  for (const key of Object.values(snapshotKeys('u1'))) assert.ok(keys.includes(key));
  assert.ok(keys.includes('lastUserId'));
});

// بصمة المحتوى: لا إعادة رسم إن لم يتغير شيء بعد التحديث الخلفي.
check('بصمة النسخة ثابتة بلا تغيير وتتغير مع أي تعديل', () => {
  const a = fullSnapshot();
  const b = fullSnapshot();
  assert.equal(snapshotSignature(a), snapshotSignature(b));
  b.expenses = [...b.expenses, { id: 'e9' }];
  assert.notEqual(snapshotSignature(a), snapshotSignature(b));
});

check('جلسة مجزأة على مفاتيح مرقمة تُقرأ مجمعة', () => {
  const full = sessionJson('u9');
  const mid = Math.floor(full.length / 2);
  const storage = fakeStorage({
    'sb-abc-auth-token.1': full.slice(mid),
    'sb-abc-auth-token.0': full.slice(0, mid),
  });
  assert.equal(readStoredSession(storage).userId, 'u9');
});

console.log(`\n${passed} اختباراً ناجحاً`);
