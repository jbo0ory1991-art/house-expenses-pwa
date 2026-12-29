// قسم الذرعات: منطق نقي قابل للاختبار (حسابات المساحة وكمية الشراء
// والكلفة ومجاميع الأنواع) + دمج عمليات طابور الأماكن والذرعات دون اتصال.
// لا يمس المصاريف ولا إجمالياتها أبداً.

export const WORK_TYPES = [
  { key: 'porcelain_floor', name: 'بورسلين أرضي', wall: false },
  { key: 'ceramic_wall', name: 'سيراميك جداري', wall: true },
  { key: 'ceramic_floor', name: 'سيراميك أرضي', wall: false },
  { key: 'plaster', name: 'لبخ', wall: true },
  { key: 'paint', name: 'صبغ', wall: true },
  { key: 'insulation', name: 'عازل', wall: false },
  { key: 'skirting', name: 'نعلة', wall: false },
  { key: 'custom', name: 'نوع مخصص', wall: false },
];

export const MEASUREMENT_STATUSES = [
  { key: 'planned', name: 'مخططة' },
  { key: 'purchased', name: 'تم شراؤها' },
  { key: 'done', name: 'تم تنفيذها' },
];

export const workTypeName = (m) => {
  if (!m) return '';
  if (m.work_type === 'custom') return (m.custom_type || '').trim() || 'نوع مخصص';
  return WORK_TYPES.find((t) => t.key === m.work_type)?.name || m.work_type || '';
};

export const statusName = (key) =>
  MEASUREMENT_STATUSES.find((s) => s.key === key)?.name || key || '';

// مفتاح نوع العمل للسعر العام: الأنواع الجاهزة بمفتاحها، والمخصص باسمه
// المكتوب حتى يكون لكل مخصص سعره العام وحده.
export const workTypeKey = (m) =>
  (m?.work_type === 'custom' ? `custom:${workTypeName(m)}` : (m?.work_type || ''));

// الأسعار العامة قد تأتي صفوفاً من قاعدة البيانات أو خريطة أو Map.
function generalPriceMap(generalPrices) {
  const map = new Map();
  if (!generalPrices) return map;
  if (generalPrices instanceof Map) {
    for (const [key, value] of generalPrices) {
      const price = num(value?.unit_price ?? value);
      if (price !== null) map.set(key, price);
    }
    return map;
  }
  if (Array.isArray(generalPrices)) {
    for (const row of generalPrices) {
      const price = num(row?.unit_price);
      if (row?.work_type && price !== null) map.set(row.work_type, price);
    }
    return map;
  }
  for (const [key, value] of Object.entries(generalPrices)) {
    const price = num(value?.unit_price ?? value);
    if (price !== null) map.set(key, price);
  }
  return map;
}

export const generalPriceFor = (m, generalPrices) => {
  const map = generalPriceMap(generalPrices);
  return map.has(workTypeKey(m)) ? map.get(workTypeKey(m)) : null;
};

// السعر الفعلي لذرعة: سعرها الخاص إن وُجد، وإلا السعر العام لنوعها.
export function effectivePrice(m, generalPrices) {
  const specialPrice = num(m?.unit_price);
  const generalPrice = generalPriceFor(m, generalPrices);
  if (specialPrice !== null) {
    return { price: specialPrice, source: 'special', specialPrice, generalPrice };
  }
  if (generalPrice !== null) {
    return { price: generalPrice, source: 'general', specialPrice: null, generalPrice };
  }
  return { price: null, source: null, specialPrice: null, generalPrice: null };
}

// الأنواع الجدارية يُسمى حقلها الثاني الارتفاع بدل العرض.
export const isWallType = (key) => Boolean(WORK_TYPES.find((t) => t.key === key)?.wall);

// أماكن بيت هشام من خارطته المصححة، تُبذر مرة واحدة لحسابه فقط.
// التواليت والطارمة بلا أبعاد كما اتُفق.
export const DEFAULT_SPACES = [
  { name: 'استقبال', length_m: 3.80, width_m: 6.60 },
  { name: 'هول', length_m: 3.80, width_m: 5 },
  { name: 'مطبخ', length_m: 3.60, width_m: 5 },
  { name: 'موزع', length_m: 8.60, width_m: 3.20 },
  { name: 'غرفة 4.20', length_m: 4.20, width_m: 4 },
  { name: 'غرفة 4.00', length_m: 4, width_m: 4 },
  { name: 'غرفة صغيرة', length_m: 3.20, width_m: 3 },
  { name: 'حمام', length_m: 1.40, width_m: 2.80 },
  { name: 'تواليت', length_m: null, width_m: null },
  { name: 'سويت', length_m: 1.40, width_m: 3 },
  { name: 'طارمة', length_m: null, width_m: null },
];

// معرف ثابت مشتق من بذرة نصية (معرف المستخدم + اسم المكان) حتى لا تتكرر
// الأماكن المجهزة إن فُتح التطبيق من جهازين قبل مزامنة البذر، بفضل upsert.
export function deterministicId(seed) {
  const hash = (str, seedValue) => {
    let h1 = 0xdeadbeef ^ seedValue;
    let h2 = 0x41c6ce57 ^ seedValue;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  };
  const hex = hash(seed, 0) + hash(seed, 97);
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// حسابات ذرعة واحدة: المساحة، خصم الفتحة، الصافية، كمية الشراء مع
// زيادة الهالك، والكلفة التقديرية بالسعر الخاص إن وُجد وإلا بالسعر
// العام لنوع العمل.
export function calcMeasurement(m, generalPrices = null) {
  const length = Number(m?.length_m) || 0;
  const width = Number(m?.width_m) || 0;
  const area = length * width;
  const openingLength = num(m?.opening_length_m);
  const openingWidth = num(m?.opening_width_m);
  const opening = openingLength && openingWidth ? openingLength * openingWidth : 0;
  const net = Math.max(area - opening, 0);
  const waste = Number(m?.waste_percent) || 0;
  const purchase = net * (1 + waste / 100);
  const eff = effectivePrice(m, generalPrices);
  const cost = eff.price === null ? null : purchase * eff.price;
  return {
    area, opening, net, purchase, cost,
    unitPrice: eff.price, priceSource: eff.source,
    specialPrice: eff.specialPrice, generalPrice: eff.generalPrice,
  };
}

// تحقق من مدخلات ذرعة قبل الحفظ. يعيد رسالة خطأ عربية أو null.
export function validateMeasurement(input) {
  const length = num(input?.length_m);
  const width = num(input?.width_m);
  if (!WORK_TYPES.some((t) => t.key === input?.work_type)) return 'اختر نوع العمل';
  if (input.work_type === 'custom' && !(input.custom_type || '').trim()) {
    return 'اكتب اسم النوع المخصص';
  }
  if (!(length > 0) || !(width > 0)) return 'أدخل طولاً وعرضاً موجبين بالمتر';
  const openingLength = num(input?.opening_length_m);
  const openingWidth = num(input?.opening_width_m);
  if ((openingLength === null) !== (openingWidth === null)) {
    return 'خصم الفتحة يحتاج طول الفتحة وعرضها معاً، أو اتركهما فارغين';
  }
  if (openingLength !== null) {
    if (!(openingLength > 0) || !(openingWidth > 0)) return 'أبعاد الفتحة يجب أن تكون موجبة';
    if (openingLength * openingWidth > length * width) {
      return 'خصم الفتحة أكبر من مساحة الذرعة نفسها';
    }
  }
  const waste = num(input?.waste_percent) ?? 0;
  if (!(waste >= 0 && waste <= 100)) return 'نسبة زيادة الهالك بين 0 و100';
  const unitPrice = num(input?.unit_price);
  if (unitPrice !== null && !(unitPrice >= 0)) return 'سعر المتر لا يكون سالباً';
  if (!MEASUREMENT_STATUSES.some((s) => s.key === input?.status)) return 'اختر حالة الذرعة';
  return null;
}

export function validateSpace(input) {
  if (!(input?.name || '').trim()) return 'اكتب اسم المكان';
  const length = num(input?.length_m);
  const width = num(input?.width_m);
  if (length !== null && !(length > 0)) return 'طول المكان يجب أن يكون موجباً';
  if (width !== null && !(width > 0)) return 'عرض المكان يجب أن يكون موجباً';
  return null;
}

// مجاميع قائمة ذرعات: الصافية وكمية الشراء والكلفة التقديرية وعددها،
// مع عدد الذرعات بلا أي سعر (لا خاص ولا عام) للتنبيه عليها.
export function measurementTotals(list, generalPrices = null) {
  const t = { count: 0, net: 0, purchase: 0, cost: 0, pricedCount: 0, unpricedCount: 0 };
  for (const m of list || []) {
    const c = calcMeasurement(m, generalPrices);
    t.count += 1;
    t.net += c.net;
    t.purchase += c.purchase;
    if (c.cost !== null) { t.cost += c.cost; t.pricedCount += 1; } else t.unpricedCount += 1;
  }
  return t;
}

// مجموع كل نوع عمل في البيت كله لشراء المادة مرة واحدة. الأنواع
// المخصصة تُجمع باسمها المكتوب، والتكلفة بالسعر الخاص لكل ذرعة إن
// وُجد وإلا بالسعر العام للنوع، فينعكس فرق الخاص في الكلي وحده.
export function totalsByWorkType(list, generalPrices = null) {
  const prices = generalPriceMap(generalPrices);
  const byKey = new Map();
  for (const m of list || []) {
    const key = workTypeKey(m);
    if (!byKey.has(key)) {
      byKey.set(key, {
        key, name: workTypeName(m), count: 0, net: 0, purchase: 0, cost: 0,
        pricedCount: 0, unpricedCount: 0,
        generalPrice: prices.has(key) ? prices.get(key) : null,
      });
    }
    const row = byKey.get(key);
    const c = calcMeasurement(m, prices);
    row.count += 1;
    row.net += c.net;
    row.purchase += c.purchase;
    if (c.cost !== null) { row.cost += c.cost; row.pricedCount += 1; } else row.unpricedCount += 1;
  }
  const order = new Map(WORK_TYPES.map((t, i) => [t.key, i]));
  return [...byKey.values()].sort((a, b) =>
    (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99) || a.name.localeCompare(b.name, 'ar'));
}

// تصنيف سطح الذرعة للعرض الخارجي البسيط فقط: أرضي أو جداري أو أخرى،
// حتى لا تُدمج مساحة الجداري مع الأرضي في رقم واحد على بطاقة المكان.
export const SURFACE_CATEGORIES = [
  { key: 'floor', name: 'أرضي' },
  { key: 'wall', name: 'جداري' },
  { key: 'other', name: 'أخرى' },
];

const normalizeArabic = (text) => String(text || '')
  .replace(/[إأآ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .trim();

export function surfaceCategory(m) {
  if (m?.work_type === 'porcelain_floor' || m?.work_type === 'ceramic_floor') return 'floor';
  if (m?.work_type === 'ceramic_wall' || m?.work_type === 'plaster' || m?.work_type === 'paint') return 'wall';
  if (m?.work_type === 'custom') {
    const name = normalizeArabic(m.custom_type);
    const floorAt = name.indexOf('ارضي');
    const wallAt = name.indexOf('جداري');
    if (floorAt >= 0 && (wallAt < 0 || floorAt < wallAt)) return 'floor';
    if (wallAt >= 0) return 'wall';
  }
  return 'other';
}

// مجاميع كمية الشراء منفصلة لكل صنف سطح، للأصناف الموجودة فعلاً فقط.
export function surfaceTotals(list) {
  const byKey = new Map();
  for (const m of list || []) {
    const key = surfaceCategory(m);
    if (!byKey.has(key)) byKey.set(key, { key, purchase: 0 });
    byKey.get(key).purchase += calcMeasurement(m).purchase;
  }
  return SURFACE_CATEGORIES
    .filter((c) => byKey.has(c.key))
    .map((c) => ({ ...c, purchase: byKey.get(c.key).purchase }));
}

const SPACE_KINDS = ['space-insert', 'space-update', 'space-delete'];
const MEASUREMENT_KINDS = ['measurement-insert', 'measurement-update', 'measurement-delete'];
const TYPE_PRICE_KINDS = ['type-price-set', 'type-price-delete'];
export const MEASUREMENT_OP_KINDS = [
  ...SPACE_KINDS, ...MEASUREMENT_KINDS, ...TYPE_PRICE_KINDS, 'spaces-seed',
];
export const isMeasurementOp = (op) => MEASUREMENT_OP_KINDS.includes(op?.kind);

// الأماكن الفعالة: نسخة الخادم مع عمليات الأماكن المعلقة فوقها بالترتيب.
export function applySpaceOps(serverSpaces, ops) {
  const byId = new Map();
  for (const s of serverSpaces || []) byId.set(s.id, { ...s });
  for (const op of ops || []) {
    if (op.kind === 'space-insert') {
      byId.set(op.expenseId, { ...op.payload, _pending: true });
    } else if (op.kind === 'space-update') {
      const current = byId.get(op.expenseId);
      if (current) byId.set(op.expenseId, { ...current, ...op.payload, _pending: true });
    } else if (op.kind === 'space-delete') {
      byId.delete(op.expenseId);
    }
  }
  return [...byId.values()].sort((a, b) =>
    (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)
    || String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

// الذرعات الفعالة: نسخة الخادم مع العمليات المعلقة، وحذف مكان معلق
// يحذف ذرعاته محلياً فوراً مثل ما يفعل الحذف المتسلسل في قاعدة البيانات.
export function applyMeasurementOps(serverMeasurements, ops) {
  const byId = new Map();
  for (const m of serverMeasurements || []) byId.set(m.id, { ...m });
  for (const op of ops || []) {
    if (op.kind === 'measurement-insert') {
      byId.set(op.expenseId, { ...op.payload, _pending: true });
    } else if (op.kind === 'measurement-update') {
      const current = byId.get(op.expenseId);
      if (current) byId.set(op.expenseId, { ...current, ...op.payload, _pending: true });
    } else if (op.kind === 'measurement-delete') {
      byId.delete(op.expenseId);
    } else if (op.kind === 'space-delete') {
      for (const [id, m] of byId) if (m.space_id === op.expenseId) byId.delete(id);
    }
  }
  return [...byId.values()].sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

// الأسعار العامة الفعالة: صفوف الخادم مع عمليات التحديد/المسح المعلقة
// فوقها بالترتيب، حتى تنعكس التكلفة فوراً دون اتصال أيضاً.
export function applyTypePriceOps(serverPrices, ops) {
  const byType = new Map();
  for (const row of serverPrices || []) {
    if (row?.work_type) byType.set(row.work_type, { ...row });
  }
  for (const op of ops || []) {
    if (op.kind === 'type-price-set' && op.payload?.work_type) {
      byType.set(op.payload.work_type, { ...op.payload, _pending: true });
    } else if (op.kind === 'type-price-delete' && op.payload?.work_type) {
      byType.delete(op.payload.work_type);
    }
  }
  return [...byType.values()];
}

// دمج عملية مكان/ذرعة جديدة في الطابور دون تناقض، مع ترك عمليات
// المصاريف والقفل كما هي تماماً. حذف مكان يلغي عمليات ذرعاته المعلقة.
export function coalesceMeasurementOps(queue, op) {
  const ops = (queue || []).map((o) => ({ ...o, payload: { ...(o.payload || {}) } }));

  if (op.kind === 'spaces-seed') {
    if (!ops.some((o) => o.kind === 'spaces-seed' && o.userId === op.userId)) ops.push(op);
    return { queue: ops, removeFileIds: [] };
  }

  // سعر عام لنوع واحد: أحدث تحديد/مسح يحل محل المعلّق السابق في موضعه.
  // تحديد ثم مسح قبل المزامنة لسعر لم يكن على الخادم يختفي الاثنان.
  if (TYPE_PRICE_KINDS.includes(op.kind)) {
    const idx = ops.findIndex((o) => o.userId === op.userId
      && o.expenseId === op.expenseId && TYPE_PRICE_KINDS.includes(o.kind));
    if (idx < 0) {
      ops.push(op);
    } else if (op.kind === 'type-price-delete'
      && ops[idx].kind === 'type-price-set' && !ops[idx].wasOnServer) {
      ops.splice(idx, 1);
    } else {
      ops[idx] = { ...op, wasOnServer: Boolean(ops[idx].wasOnServer || op.wasOnServer) };
    }
    return { queue: ops, removeFileIds: [] };
  }

  const entity = op.kind.startsWith('space-') ? 'space' : 'measurement';
  const action = op.kind.slice(entity.length + 1);

  if (op.kind === 'space-delete') {
    // عمليات ذرعات المكان المعلقة لم تعد لازمة: الحذف المتسلسل يزيلها.
    for (let i = ops.length - 1; i >= 0; i -= 1) {
      const o = ops[i];
      if (o.userId === op.userId && MEASUREMENT_KINDS.includes(o.kind)
        && o.payload?.space_id === op.expenseId) ops.splice(i, 1);
    }
  }

  const idx = ops.findIndex((o) => o.userId === op.userId
    && o.expenseId === op.expenseId && o.kind.startsWith(`${entity}-`));
  const existing = idx >= 0 ? ops[idx] : null;

  if (!existing) {
    ops.push(op);
    return { queue: ops, removeFileIds: [] };
  }
  const existingAction = existing.kind.slice(entity.length + 1);

  if (action === 'delete') {
    if (existingAction === 'insert') {
      // أُضيف وحُذف قبل المزامنة: يختفي الاثنان ولا يصل الخادم شيء.
      ops.splice(idx, 1);
      return { queue: ops, removeFileIds: [] };
    }
    ops.splice(idx, 1);
    ops.push(op);
    return { queue: ops, removeFileIds: [] };
  }
  if (action === 'update' && (existingAction === 'insert' || existingAction === 'update')) {
    Object.assign(existing.payload, op.payload || {});
    return { queue: ops, removeFileIds: [] };
  }
  if (action === 'insert') {
    // إعادة إنشاء بعد حذف معلق أو إدخال مكرر: الأحدث يحل محل القديم بموضعه.
    ops[idx] = op;
    return { queue: ops, removeFileIds: [] };
  }
  return { queue: ops, removeFileIds: [] };
}

// دمج نتيجة عملية ناجحة في نسختي الخادم المحليتين قبل حذفها من الطابور
// حتى لا يومض مكان أو ذرعة مختفياً لحظة بين المزامنة والجلب التالي.
export function mergeAppliedMeasurementOp(
  serverSpaces, serverMeasurements, op, resultPayload = {}, serverTypePrices = [],
) {
  let spaces = serverSpaces || [];
  let measurements = serverMeasurements || [];
  let typePrices = serverTypePrices || [];
  if (op.kind === 'space-delete') {
    spaces = spaces.filter((s) => s.id !== op.expenseId);
    measurements = measurements.filter((m) => m.space_id !== op.expenseId);
  } else if (op.kind === 'space-insert' || op.kind === 'space-update') {
    const existing = spaces.find((s) => s.id === op.expenseId);
    const merged = { ...(existing || {}), ...op.payload, ...resultPayload, id: op.expenseId };
    delete merged._pending;
    spaces = [...spaces.filter((s) => s.id !== op.expenseId), merged];
  } else if (op.kind === 'type-price-set') {
    const workType = resultPayload.work_type || op.payload?.work_type;
    const merged = { ...op.payload, ...resultPayload, work_type: workType };
    delete merged._pending;
    typePrices = [...typePrices.filter((r) => r.work_type !== workType), merged];
  } else if (op.kind === 'type-price-delete') {
    typePrices = typePrices.filter((r) => r.work_type !== op.payload?.work_type);
  } else if (op.kind === 'measurement-delete') {
    measurements = measurements.filter((m) => m.id !== op.expenseId);
  } else if (op.kind === 'measurement-insert' || op.kind === 'measurement-update') {
    const existing = measurements.find((m) => m.id === op.expenseId);
    const merged = { ...(existing || {}), ...op.payload, ...resultPayload, id: op.expenseId };
    delete merged._pending;
    measurements = [...measurements.filter((m) => m.id !== op.expenseId), merged];
  }
  return { spaces, measurements, typePrices };
}
