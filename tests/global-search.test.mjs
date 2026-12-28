// اختبارات آلية للبحث الشامل في الرئيسية عبر جميع الأقسام.
// التشغيل: node tests/global-search.test.mjs
import assert from 'node:assert/strict';
import { searchExpenses, normalizeSearchText } from '../search.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

const expenses = [
  { id: 'e1', section: 'cube', type: 'materials', amount: 300000, description: 'رمل كنهش', note: '', expense_date: '2026-12-26', created_at: '2026-12-26T08:00:00Z' },
  { id: 'e2', section: 'structure', type: 'materials', amount: 150000, description: 'رمل للبناء', note: 'دفعة ثانية', expense_date: '2026-12-27', created_at: '2026-12-27T08:00:00Z' },
  { id: 'e3', section: 'finishing', type: 'materials', amount: 50000, description: 'رمل ناعم للبخ', note: '', expense_date: '2026-12-28', created_at: '2026-12-28T08:00:00Z' },
  { id: 'e4', section: 'cube', type: 'materials', amount: 1010000, description: 'بلوك 2000 بلوكة', note: '', expense_date: '2026-12-26', created_at: '2026-12-26T09:00:00Z' },
  { id: 'e5', section: 'structure', type: 'materials', amount: 200000, description: 'إسمنت مقاوم', note: '', expense_date: '2026-12-27', created_at: '2026-12-27T09:00:00Z' },
  { id: 'e6', section: 'cube', type: 'machinery', amount: 175000, description: 'حادلة', note: 'حدل التيكله', expense_date: '2026-12-26', created_at: '2026-12-26T10:00:00Z' },
  { id: 'e7', section: 'cube', type: 'materials', amount: 480000, description: 'تيكله 6 سيارة', note: '', expense_date: '2026-12-26', created_at: '2026-12-26T11:00:00Z' },
  // مصروف معلق في الطابور دون اتصال: يظهر في البحث بعلامة انتظاره.
  { id: 'e8', section: 'structure', type: 'materials', amount: 90000, description: 'حصو مغسول', note: '', expense_date: '2026-12-28', created_at: '2026-12-28T09:00:00Z', _pending: true },
  { id: 'e9', section: 'finishing', type: 'other', amount: 25000, description: 'غداء العمال', note: 'مع رمل؟ لا، ضيافة', expense_date: '2026-12-28', created_at: '2026-12-28T10:00:00Z' },
];

check('رمل يجلب من الأقسام الثلاثة مرتباً من الأحدث مع العدد والمجموع', () => {
  const { results, count, total } = searchExpenses(expenses, 'رمل');
  assert.deepEqual(results.map((e) => e.id), ['e9', 'e3', 'e2', 'e1']);
  assert.deepEqual([...new Set(results.map((e) => e.section))].sort(), ['cube', 'finishing', 'structure']);
  assert.equal(count, 4);
  assert.equal(total, 525000);
});

check('اسمنت وإسمنت يجدان النتيجة نفسها', () => {
  assert.deepEqual(searchExpenses(expenses, 'اسمنت').results.map((e) => e.id), ['e5']);
  assert.deepEqual(searchExpenses(expenses, 'إسمنت').results.map((e) => e.id), ['e5']);
});

check('جزء الكلمة يكفي: بلو تجد بلوك', () => {
  assert.deepEqual(searchExpenses(expenses, 'بلو').results.map((e) => e.id), ['e4']);
});

check('البحث يشمل الملاحظة: حدل تجد الحادلة من ملاحظتها', () => {
  assert.deepEqual(searchExpenses(expenses, 'حدل التيكله').results.map((e) => e.id), ['e6']);
});

check('التاء المربوطة والهاء سواء: تيكلة تجد تيكله', () => {
  assert.deepEqual(searchExpenses(expenses, 'تيكلة').results.map((e) => e.id), ['e7', 'e6']);
});

check('التشكيل لا يفرّق: رَمْل تجد رمل', () => {
  assert.equal(searchExpenses(expenses, 'رَمْل').count, 4);
});

check('گ وچ تطبيعها كالكاف والجيم', () => {
  assert.equal(normalizeSearchText('گشط چمنتو'), 'كشط جمنتو');
});

check('قسم مقفل لا يُستبعد من البحث الشامل', () => {
  // البحث لا يصفّي بالأقسام أصلاً، فمصاريف القسم المقفل المخفي من
  // الشريط السفلي (التشطيب هنا) تظهر في النتائج كغيرها.
  const lockedSections = new Set(['finishing']);
  const { results } = searchExpenses(expenses, 'رمل ناعم');
  assert.equal(results.length, 1);
  assert.ok(lockedSections.has(results[0].section));
});

check('المصروف المعلق في الطابور يظهر بعلامة انتظاره', () => {
  const { results, total } = searchExpenses(expenses, 'حصو');
  assert.deepEqual(results.map((e) => e.id), ['e8']);
  assert.equal(results[0]._pending, true);
  assert.equal(total, 90000);
});

check('لا نتائج: عدد ومجموع صفران', () => {
  const { results, count, total } = searchExpenses(expenses, 'سيراميك');
  assert.deepEqual(results, []);
  assert.equal(count, 0);
  assert.equal(total, 0);
});

check('عبارة فارغة لا تجلب شيئاً', () => {
  assert.equal(searchExpenses(expenses, '   ').count, 0);
  assert.equal(searchExpenses(expenses, '').count, 0);
});

check('كل كلمات العبارة مطلوبة: رمل كنهش نتيجة واحدة', () => {
  assert.deepEqual(searchExpenses(expenses, 'رمل كنهش').results.map((e) => e.id), ['e1']);
});

console.log(`\n${passed} اختباراً ناجحاً`);
