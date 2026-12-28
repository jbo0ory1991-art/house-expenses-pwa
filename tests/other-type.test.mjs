// اختبارات آلية لنوع المصروف الرابع «أخرى» وتنبيه الاشتباه والطابور.
// التشغيل: node tests/other-type.test.mjs
import assert from 'node:assert/strict';
import { suggestType } from '../typecheck.js';
import { applyOps, coalesce, mergeAppliedOp } from '../offline.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}
const suggested = (desc, chosen, note = '') => suggestType(desc, note, chosen)?.suggested ?? null;

// «أخرى» مختارة ووصفها فعلاً من أمور أخرى: حفظ مباشر دون تنبيه.
for (const desc of [
  'غداء العمال', 'غدى العمال', 'غداء للعمال', 'أكل العمال', 'طعام العمال',
  'شاي العمال', 'فطور العمال', 'ضيافة', 'ضيافة العمال', 'أوراق ومعاملات',
  'رسوم معاملة', 'شاي وماء',
]) {
  check(`أخرى دون تنبيه: ${desc}`, () => assert.equal(suggested(desc, 'other'), null));
}

// غداء العمال ليست أجرة عمال: إن اختار عمالاً نُبّه إلى أخرى.
check('غداء العمال على عمال ينذر بأخرى', () =>
  assert.equal(suggested('غداء العمال', 'labor'), 'other'));
check('غدى العمال على مواد ينذر بأخرى', () =>
  assert.equal(suggested('غدى العمال', 'materials'), 'other'));

// «أخرى» مختارة والوصف يدل بوضوح على نوع آخر: تنبيه بالمقترح الصحيح.
check('اسمنت على أخرى ينذر بمواد', () =>
  assert.equal(suggested('اسمنت', 'other'), 'materials'));
check('سيراميك على أخرى ينذر بمواد', () =>
  assert.equal(suggested('سيراميك', 'other'), 'materials'));
check('أجرة عمال على أخرى ينذر بعمال', () =>
  assert.equal(suggested('أجرة عمال', 'other'), 'labor'));
check('حادلة على أخرى تنذر بآليات', () =>
  assert.equal(suggested('حادلة', 'other'), 'machinery'));
check('ملاحظة اسمنت مع وصف غامض على أخرى تنذر بمواد', () =>
  assert.equal(suggested('حساب', 'other', 'اسمنت'), 'materials'));

// الأنواع الأصلية ما زالت كما هي.
check('اسمنت على آليات ينذر بمواد', () =>
  assert.equal(suggested('اسمنت', 'machinery'), 'materials'));
check('أجرة شفل على عمال تنذر بآليات', () =>
  assert.equal(suggested('أجرة شفل', 'labor'), 'machinery'));
check('سيارة رمل على آليات تنذر بمواد', () =>
  assert.equal(suggested('سيارة رمل', 'machinery'), 'materials'));
check('وصف غامض على أخرى لا ينذر', () =>
  assert.equal(suggested('دفعة', 'other'), null));
check('وصف فارغ على أخرى لا ينذر', () =>
  assert.equal(suggested('', 'other'), null));

// الطابور دون اتصال مع النوع الجديد: إدخال أخرى يظهر محلياً معلقاً،
// وتعديله قبل المزامنة يندمج، ونجاح المزامنة يثبّته دون تكرار.
check('طابور: إدخال أخرى دون اتصال ثم تعديله ثم مزامنته', () => {
  const insert = {
    opId: 'op1', userId: 'u1', kind: 'insert', expenseId: 'e1',
    payload: {
      id: 'e1', user_id: 'u1', section: 'cube', type: 'other', amount: 25000,
      description: 'غداء العمال', expense_date: '2026-12-28', note: '',
      invoice_path: null, created_at: '2026-12-28T05:00:00Z',
    },
  };
  let queue = coalesce([], insert).queue;
  let shown = applyOps([], queue);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].type, 'other');
  assert.equal(shown[0]._pending, true);

  const edit = {
    opId: 'op2', userId: 'u1', kind: 'update', expenseId: 'e1',
    payload: { amount: 30000 },
  };
  queue = coalesce(queue, edit).queue;
  assert.equal(queue.length, 1);
  shown = applyOps([], queue);
  assert.equal(shown[0].amount, 30000);
  assert.equal(shown[0].type, 'other');

  const server = mergeAppliedOp([], shown, queue[0], queue[0].payload);
  assert.equal(server.length, 1);
  assert.equal(server[0].type, 'other');
  assert.equal(server[0].amount, 30000);
});

check('طابور: حذف أخرى قبل المزامنة يلغي عمليتها', () => {
  const insert = {
    opId: 'op1', userId: 'u1', kind: 'insert', expenseId: 'e1',
    payload: { id: 'e1', type: 'other', amount: 1000, description: 'ضيافة', expense_date: '2026-12-28' },
  };
  const queue = coalesce(coalesce([], insert).queue, {
    opId: 'op2', userId: 'u1', kind: 'delete', expenseId: 'e1', payload: {},
  }).queue;
  assert.equal(queue.length, 0);
  assert.equal(applyOps([], queue).length, 0);
});

console.log(`\n${passed} اختباراً ناجحاً`);
