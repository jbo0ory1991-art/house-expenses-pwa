// اختبارات آلية لقسم الذرعات: الحسابات والتحقق والمجاميع ودمج طابور
// الأماكن والذرعات دون اتصال، وبذر الأماكن الجاهزة.
// التشغيل: node tests/measurements.test.mjs
import assert from 'node:assert/strict';
import {
  DEFAULT_SPACES, deterministicId, calcMeasurement, validateMeasurement,
  validateSpace, measurementTotals, totalsByWorkType, workTypeName,
  surfaceCategory, surfaceTotals,
  workTypeKey, generalPriceFor, effectivePrice,
  applySpaceOps, applyMeasurementOps, applyTypePriceOps, coalesceMeasurementOps,
  mergeAppliedMeasurementOp,
} from '../measurements.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const op = (kind, expenseId, payload = {}) => ({
  opId: `op-${kind}-${expenseId}-${Math.random()}`,
  userId: 'u1', kind, expenseId, payload,
});

// الحسابات: حمام 1.40×2.80 مع زيادة 10% كما في مثال الاتفاق.
check('مساحة الحمام وكمية الشراء مع الزيادة', () => {
  const c = calcMeasurement({ length_m: 1.40, width_m: 2.80, waste_percent: 10 });
  near(c.area, 3.92);
  near(c.net, 3.92);
  near(c.purchase, 4.312);
  assert.equal(c.cost, null);
});
check('خصم فتحة باب من جدار', () => {
  const c = calcMeasurement({
    length_m: 4, width_m: 3, opening_length_m: 1, opening_width_m: 2.1, waste_percent: 5,
  });
  near(c.area, 12);
  near(c.opening, 2.1);
  near(c.net, 9.9);
  near(c.purchase, 10.395);
});
check('كلفة تقديرية بسعر المتر على كمية الشراء', () => {
  const c = calcMeasurement({ length_m: 3.8, width_m: 5, waste_percent: 10, unit_price: 20000 });
  near(c.purchase, 20.9);
  near(c.cost, 418000);
});
check('أرقام نصية من قاعدة البيانات تحسب صحيحاً', () => {
  const c = calcMeasurement({ length_m: '3.80', width_m: '6.60', waste_percent: '0', unit_price: null });
  near(c.area, 25.08);
});

// التحقق من المدخلات.
const base = {
  work_type: 'porcelain_floor', custom_type: '', length_m: 4, width_m: 4,
  opening_length_m: null, opening_width_m: null, waste_percent: 10,
  unit_price: null, status: 'planned',
};
check('ذرعة صحيحة تمر', () => assert.equal(validateMeasurement(base), null));
check('بعد صفري أو سالب يرفض', () => {
  assert.ok(validateMeasurement({ ...base, length_m: 0 }));
  assert.ok(validateMeasurement({ ...base, width_m: -2 }));
});
check('فتحة بنصف أبعاد ترفض', () =>
  assert.ok(validateMeasurement({ ...base, opening_length_m: 1 })));
check('خصم أكبر من المساحة يرفض', () =>
  assert.ok(validateMeasurement({ ...base, opening_length_m: 5, opening_width_m: 5 })));
check('خصم يساوي المساحة يمر', () =>
  assert.equal(validateMeasurement({ ...base, opening_length_m: 4, opening_width_m: 4 }), null));
check('نسبة هالك خارج 0-100 ترفض', () => {
  assert.ok(validateMeasurement({ ...base, waste_percent: 101 }));
  assert.ok(validateMeasurement({ ...base, waste_percent: -1 }));
  assert.equal(validateMeasurement({ ...base, waste_percent: 100 }), null);
});
check('سعر متر سالب يرفض وصفر يمر', () => {
  assert.ok(validateMeasurement({ ...base, unit_price: -5 }));
  assert.equal(validateMeasurement({ ...base, unit_price: 0 }), null);
});
check('نوع مخصص بلا اسم يرفض وباسم يمر', () => {
  assert.ok(validateMeasurement({ ...base, work_type: 'custom', custom_type: ' ' }));
  assert.equal(validateMeasurement({ ...base, work_type: 'custom', custom_type: 'كاشي' }), null);
});
check('حالة غير معروفة ترفض', () =>
  assert.ok(validateMeasurement({ ...base, status: 'unknown' })));
check('مكان بلا اسم أو ببعد سالب يرفض', () => {
  assert.ok(validateSpace({ name: ' ', length_m: null, width_m: null }));
  assert.ok(validateSpace({ name: 'حمام', length_m: -1, width_m: null }));
  assert.equal(validateSpace({ name: 'تواليت', length_m: null, width_m: null }), null);
});

// المجاميع ومجاميع الأنواع في البيت كله.
const sample = [
  { id: 'm1', space_id: 's1', work_type: 'porcelain_floor', length_m: 4, width_m: 4, waste_percent: 10, unit_price: 10000 },
  { id: 'm2', space_id: 's2', work_type: 'porcelain_floor', length_m: 3.8, width_m: 5, waste_percent: 0, unit_price: null },
  { id: 'm3', space_id: 's1', work_type: 'ceramic_wall', length_m: 8, width_m: 2.5, opening_length_m: 1, opening_width_m: 2, waste_percent: 5, unit_price: 8000 },
  { id: 'm4', space_id: 's2', work_type: 'custom', custom_type: 'كاشي عراقي', length_m: 2, width_m: 2, waste_percent: 0, unit_price: null },
  { id: 'm5', space_id: 's2', work_type: 'custom', custom_type: 'كاشي عراقي', length_m: 1, width_m: 3, waste_percent: 0, unit_price: null },
];
check('مجاميع قائمة ذرعات', () => {
  const t = measurementTotals(sample);
  assert.equal(t.count, 5);
  near(t.net, 16 + 19 + 18 + 4 + 3);
  near(t.purchase, 17.6 + 19 + 18.9 + 4 + 3);
  near(t.cost, 176000 + 151200);
  assert.equal(t.pricedCount, 2);
});
check('مجموع كل نوع عمل في البيت كله والمخصص باسمه', () => {
  const rows = totalsByWorkType(sample);
  const porcelain = rows.find((r) => r.key === 'porcelain_floor');
  assert.equal(porcelain.count, 2);
  near(porcelain.net, 35);
  near(porcelain.purchase, 36.6);
  const custom = rows.find((r) => r.name === 'كاشي عراقي');
  assert.equal(custom.count, 2);
  near(custom.net, 7);
  assert.equal(workTypeName(sample[3]), 'كاشي عراقي');
});

// العرض الخارجي البسيط: أرضي وجداري منفصلين لا مدمجين.
check('تصنيف السطح: أرضي وجداري وأخرى', () => {
  assert.equal(surfaceCategory({ work_type: 'porcelain_floor' }), 'floor');
  assert.equal(surfaceCategory({ work_type: 'ceramic_floor' }), 'floor');
  assert.equal(surfaceCategory({ work_type: 'ceramic_wall' }), 'wall');
  assert.equal(surfaceCategory({ work_type: 'plaster' }), 'wall');
  assert.equal(surfaceCategory({ work_type: 'paint' }), 'wall');
  assert.equal(surfaceCategory({ work_type: 'insulation' }), 'other');
  assert.equal(surfaceCategory({ work_type: 'skirting' }), 'other');
});
check('تصنيف السطح: المخصص بكلمته مع تطبيع الهمزة', () => {
  assert.equal(surfaceCategory({ work_type: 'custom', custom_type: 'كاشي أرضي' }), 'floor');
  assert.equal(surfaceCategory({ work_type: 'custom', custom_type: 'كاشي ارضي' }), 'floor');
  assert.equal(surfaceCategory({ work_type: 'custom', custom_type: 'حجر جداري' }), 'wall');
  assert.equal(surfaceCategory({ work_type: 'custom', custom_type: 'كاشي عراقي' }), 'other');
});
check('بطاقة الحمام الخارجية: أرضي 3.92 وجداري 3.92 منفصلين لا 7.84', () => {
  const rows = surfaceTotals([
    { work_type: 'ceramic_floor', length_m: 1.4, width_m: 2.8, waste_percent: 0 },
    { work_type: 'ceramic_wall', length_m: 1.4, width_m: 2.8, waste_percent: 0 },
  ]);
  assert.deepEqual(rows.map((r) => r.name), ['أرضي', 'جداري']);
  near(rows[0].purchase, 3.92);
  near(rows[1].purchase, 3.92);
});
check('مجاميع السطح: كمية الشراء مع الهالك وأخرى عند وجودها فقط', () => {
  const rows = surfaceTotals([
    { work_type: 'porcelain_floor', length_m: 3.8, width_m: 6.6, waste_percent: 0 },
    { work_type: 'porcelain_floor', length_m: 2, width_m: 2, waste_percent: 10 },
    { work_type: 'insulation', length_m: 1.4, width_m: 2.8, waste_percent: 0 },
  ]);
  assert.deepEqual(rows.map((r) => r.key), ['floor', 'other']);
  near(rows[0].purchase, 25.08 + 4.4);
  near(rows[1].purchase, 3.92);
  assert.deepEqual(surfaceTotals([]), []);
});

// بذر الأماكن الجاهزة من الخارطة.
check('الأماكن الجاهزة أحد عشر بأبعاد الخارطة', () => {
  assert.equal(DEFAULT_SPACES.length, 11);
  assert.deepEqual(DEFAULT_SPACES.map((s) => s.name), [
    'استقبال', 'هول', 'مطبخ', 'موزع', 'غرفة 4.20', 'غرفة 4.00',
    'غرفة صغيرة', 'حمام', 'تواليت', 'سويت', 'طارمة',
  ]);
  const byName = Object.fromEntries(DEFAULT_SPACES.map((s) => [s.name, s]));
  assert.deepEqual([byName['استقبال'].length_m, byName['استقبال'].width_m], [3.80, 6.60]);
  assert.deepEqual([byName['موزع'].length_m, byName['موزع'].width_m], [8.60, 3.20]);
  assert.deepEqual([byName['حمام'].length_m, byName['حمام'].width_m], [1.40, 2.80]);
  assert.equal(byName['تواليت'].length_m, null);
  assert.equal(byName['طارمة'].width_m, null);
});
check('معرف البذر ثابت لنفس الحساب والمكان ومختلف لغيره', () => {
  const a = deterministicId('u1:space:حمام');
  assert.equal(a, deterministicId('u1:space:حمام'));
  assert.notEqual(a, deterministicId('u2:space:حمام'));
  assert.notEqual(a, deterministicId('u1:space:هول'));
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

// طابور دون اتصال: إضافة وتعديل وحذف أماكن وذرعات.
check('طابور: إضافة مكان وذرعة تظهران معلقتين', () => {
  let queue = [];
  queue = coalesceMeasurementOps(queue, op('space-insert', 's1', { id: 's1', name: 'حمام', sort_order: 0 })).queue;
  queue = coalesceMeasurementOps(queue, op('measurement-insert', 'm1', { id: 'm1', space_id: 's1', work_type: 'ceramic_floor', length_m: 1.4, width_m: 2.8 })).queue;
  const spaces = applySpaceOps([], queue);
  const measurements = applyMeasurementOps([], queue);
  assert.equal(spaces.length, 1);
  assert.equal(spaces[0]._pending, true);
  assert.equal(measurements.length, 1);
  assert.equal(measurements[0]._pending, true);
});
check('طابور: تعديل ذرعة غير مزامنة يندمج في إضافتها', () => {
  let queue = [op('measurement-insert', 'm1', { id: 'm1', space_id: 's1', length_m: 4, width_m: 4 })];
  queue = coalesceMeasurementOps(queue, op('measurement-update', 'm1', { length_m: 5, space_id: 's1' })).queue;
  assert.equal(queue.length, 1);
  assert.equal(queue[0].kind, 'measurement-insert');
  assert.equal(queue[0].payload.length_m, 5);
});
check('طابور: حذف ذرعة غير مزامنة يلغي إضافتها', () => {
  let queue = [op('measurement-insert', 'm1', { id: 'm1', space_id: 's1' })];
  queue = coalesceMeasurementOps(queue, op('measurement-delete', 'm1', { space_id: 's1' })).queue;
  assert.equal(queue.length, 0);
});
check('طابور: تعديل ثم حذف ذرعة خادم ينهار لحذف واحد', () => {
  let queue = [op('measurement-update', 'm1', { length_m: 5, space_id: 's1' })];
  queue = coalesceMeasurementOps(queue, op('measurement-delete', 'm1', { space_id: 's1' })).queue;
  assert.equal(queue.length, 1);
  assert.equal(queue[0].kind, 'measurement-delete');
});
check('طابور: حذف مكان يلغي عمليات ذرعاته المعلقة ويبقي غيرها', () => {
  let queue = [
    op('measurement-insert', 'm1', { id: 'm1', space_id: 's1' }),
    op('measurement-update', 'm2', { space_id: 's1', length_m: 3 }),
    op('measurement-insert', 'm3', { id: 'm3', space_id: 's2' }),
    { opId: 'exp', userId: 'u1', kind: 'insert', expenseId: 'e1', payload: { id: 'e1' } },
  ];
  queue = coalesceMeasurementOps(queue, op('space-delete', 's1', { space_id: 's1' })).queue;
  assert.deepEqual(queue.map((o) => o.kind), ['measurement-insert', 'insert', 'space-delete']);
  assert.equal(queue[0].expenseId, 'm3');
});
check('طابور: حذف مكان غير مزامن يلغي إضافته وذرعاته', () => {
  let queue = [
    op('space-insert', 's1', { id: 's1', name: 'حمام' }),
    op('measurement-insert', 'm1', { id: 'm1', space_id: 's1' }),
  ];
  queue = coalesceMeasurementOps(queue, op('space-delete', 's1', { space_id: 's1' })).queue;
  assert.equal(queue.length, 0);
});
check('طابور: علامة البذر لا تتكرر', () => {
  let queue = [op('spaces-seed', 'seed:u1', { user_id: 'u1' })];
  queue = coalesceMeasurementOps(queue, op('spaces-seed', 'seed:u1', { user_id: 'u1' })).queue;
  assert.equal(queue.length, 1);
});
check('تطبيق العمليات: حذف مكان معلق يخفي ذرعات الخادم محلياً', () => {
  const serverMeasurements = [
    { id: 'm1', space_id: 's1' }, { id: 'm2', space_id: 's2' },
  ];
  const shown = applyMeasurementOps(serverMeasurements, [op('space-delete', 's1', { space_id: 's1' })]);
  assert.deepEqual(shown.map((m) => m.id), ['m2']);
});
check('دمج نتيجة المزامنة يثبت المكان والذرعة دون تكرار', () => {
  let { spaces, measurements } = mergeAppliedMeasurementOp([], [],
    op('space-insert', 's1', { id: 's1', name: 'حمام' }), { id: 's1', name: 'حمام' });
  ({ spaces, measurements } = mergeAppliedMeasurementOp(spaces, measurements,
    op('measurement-insert', 'm1', { id: 'm1', space_id: 's1' }), { id: 'm1', space_id: 's1' }));
  assert.equal(spaces.length, 1);
  assert.equal(measurements.length, 1);
  ({ spaces, measurements } = mergeAppliedMeasurementOp(spaces, measurements,
    op('space-delete', 's1', { space_id: 's1' }), {}));
  assert.equal(spaces.length, 0);
  assert.equal(measurements.length, 0);
});

// السعر العام لكل نوع عمل والسعر الخاص لكل ذرعة.
const generalPrices = [
  { work_type: 'porcelain_floor', unit_price: 15000 },
  { work_type: 'ceramic_wall', unit_price: 12000 },
  { work_type: 'custom:كاشي عراقي', unit_price: 9000 },
];
check('سعر عام فقط: الكلفة من العام ومصدرها عام', () => {
  const c = calcMeasurement(
    { work_type: 'porcelain_floor', length_m: 4, width_m: 4, waste_percent: 0, unit_price: null },
    generalPrices,
  );
  near(c.cost, 16 * 15000);
  assert.equal(c.priceSource, 'general');
  assert.equal(c.unitPrice, 15000);
});
check('سعر خاص أعلى من العام يتجاوزه وينعكس في كلي النوع', () => {
  const list = [
    { work_type: 'porcelain_floor', length_m: 4, width_m: 4, waste_percent: 0, unit_price: null },
    { work_type: 'porcelain_floor', length_m: 1.4, width_m: 2.8, waste_percent: 0, unit_price: 18000 },
  ];
  const row = totalsByWorkType(list, generalPrices).find((r) => r.key === 'porcelain_floor');
  near(row.cost, 16 * 15000 + 3.92 * 18000);
  assert.equal(row.generalPrice, 15000);
  assert.equal(row.unpricedCount, 0);
  assert.equal(effectivePrice(list[1], generalPrices).source, 'special');
});
check('سعر خاص أقل من العام ينقص الكلي بمقدار الفرق', () => {
  const list = [
    { work_type: 'ceramic_wall', length_m: 2, width_m: 2, waste_percent: 0, unit_price: 10000 },
    { work_type: 'ceramic_wall', length_m: 2, width_m: 2, waste_percent: 0, unit_price: null },
  ];
  const row = totalsByWorkType(list, generalPrices).find((r) => r.key === 'ceramic_wall');
  near(row.cost, 4 * 10000 + 4 * 12000);
});
check('مسح السعر الخاص يرجع الذرعة للسعر العام', () => {
  const m = { work_type: 'porcelain_floor', length_m: 2, width_m: 2, waste_percent: 0, unit_price: 20000 };
  near(calcMeasurement(m, generalPrices).cost, 4 * 20000);
  const cleared = { ...m, unit_price: null };
  const c = calcMeasurement(cleared, generalPrices);
  near(c.cost, 4 * 15000);
  assert.equal(c.priceSource, 'general');
});
check('نوع بلا سعر عام وبعض ذرعاته مسعّرة خاصاً: كلفة المسعّر وتنبيه الباقي', () => {
  const list = [
    { work_type: 'plaster', length_m: 4, width_m: 3, waste_percent: 0, unit_price: 5000 },
    { work_type: 'plaster', length_m: 4, width_m: 3, waste_percent: 0, unit_price: null },
  ];
  const row = totalsByWorkType(list, generalPrices).find((r) => r.key === 'plaster');
  near(row.cost, 12 * 5000);
  assert.equal(row.pricedCount, 1);
  assert.equal(row.unpricedCount, 1);
  assert.equal(row.generalPrice, null);
  const t = measurementTotals(list, generalPrices);
  assert.equal(t.unpricedCount, 1);
});
check('نوع بلا أي سعر: لا كلفة وكل ذرعاته غير مسعّرة', () => {
  const row = totalsByWorkType(
    [{ work_type: 'paint', length_m: 4, width_m: 3, waste_percent: 0, unit_price: null }],
    generalPrices,
  )[0];
  assert.equal(row.pricedCount, 0);
  assert.equal(row.unpricedCount, 1);
  near(row.cost, 0);
});
check('المخصص بسعره العام باسمه ومفتاحه', () => {
  const m = { work_type: 'custom', custom_type: 'كاشي عراقي', length_m: 2, width_m: 2, waste_percent: 0, unit_price: null };
  assert.equal(workTypeKey(m), 'custom:كاشي عراقي');
  assert.equal(generalPriceFor(m, generalPrices), 9000);
  near(calcMeasurement(m, generalPrices).cost, 4 * 9000);
  const other = { ...m, custom_type: 'حجر طبيعي' };
  assert.equal(generalPriceFor(other, generalPrices), null);
});
check('طابور السعر العام: تحديد يظهر معلقاً ويحدّث الكلفة', () => {
  const queue = coalesceMeasurementOps([], {
    ...op('type-price-set', 'type-price:porcelain_floor',
      { work_type: 'porcelain_floor', unit_price: 15000 }),
    wasOnServer: false,
  }).queue;
  const prices = applyTypePriceOps([], queue);
  assert.equal(prices.length, 1);
  assert.equal(prices[0]._pending, true);
  near(calcMeasurement(
    { work_type: 'porcelain_floor', length_m: 2, width_m: 2, waste_percent: 0, unit_price: null },
    prices,
  ).cost, 4 * 15000);
});
check('طابور السعر العام: تعديل المعلّق ينهار لأحدث سعر', () => {
  let queue = coalesceMeasurementOps([], {
    ...op('type-price-set', 'type-price:porcelain_floor',
      { work_type: 'porcelain_floor', unit_price: 15000 }),
    wasOnServer: true,
  }).queue;
  queue = coalesceMeasurementOps(queue, {
    ...op('type-price-set', 'type-price:porcelain_floor',
      { work_type: 'porcelain_floor', unit_price: 16000 }),
    wasOnServer: true,
  }).queue;
  assert.equal(queue.length, 1);
  assert.equal(queue[0].payload.unit_price, 16000);
});
check('طابور السعر العام: تحديد ثم مسح قبل المزامنة يختفي إن لم يكن على الخادم', () => {
  let queue = coalesceMeasurementOps([], {
    ...op('type-price-set', 'type-price:paint', { work_type: 'paint', unit_price: 7000 }),
    wasOnServer: false,
  }).queue;
  queue = coalesceMeasurementOps(queue, {
    ...op('type-price-delete', 'type-price:paint', { work_type: 'paint' }),
    wasOnServer: false,
  }).queue;
  assert.equal(queue.length, 0);
});
check('طابور السعر العام: مسح سعر خادم ثم إعادة تحديد ينهار لتحديد واحد', () => {
  let queue = coalesceMeasurementOps([], {
    ...op('type-price-delete', 'type-price:paint', { work_type: 'paint' }),
    wasOnServer: true,
  }).queue;
  assert.deepEqual(applyTypePriceOps([{ work_type: 'paint', unit_price: 7000 }], queue), []);
  queue = coalesceMeasurementOps(queue, {
    ...op('type-price-set', 'type-price:paint', { work_type: 'paint', unit_price: 8000 }),
    wasOnServer: true,
  }).queue;
  assert.equal(queue.length, 1);
  assert.equal(queue[0].kind, 'type-price-set');
  assert.equal(queue[0].payload.unit_price, 8000);
});
check('دمج نتيجة مزامنة السعر العام يثبته ومسحه يزيله', () => {
  let merged = mergeAppliedMeasurementOp([], [],
    op('type-price-set', 'type-price:paint', { work_type: 'paint', unit_price: 7000 }),
    { work_type: 'paint', unit_price: 7000 }, []);
  assert.equal(merged.typePrices.length, 1);
  merged = mergeAppliedMeasurementOp([], [],
    op('type-price-delete', 'type-price:paint', { work_type: 'paint' }),
    {}, merged.typePrices);
  assert.equal(merged.typePrices.length, 0);
});

console.log(`\n${passed} اختباراً ناجحاً`);
