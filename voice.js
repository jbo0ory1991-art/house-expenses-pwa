// تحويل مبلغ منطوق بالعربية واللهجة العراقية إلى رقم صحيح بالدينار.
// أمثلة: «خمسين ألف» 50000، «ميتين وخمسين ألف» 250000، «مليون ونص» 1500000.

const UNITS = {
  'صفر': 0, 'واحد': 1, 'وحده': 1, 'وحدة': 1, 'احد': 1, 'أحد': 1,
  'اثنين': 2, 'اثنان': 2, 'ثنين': 2, 'تنين': 2, 'اثنتين': 2,
  'ثلاثه': 3, 'ثلاثة': 3, 'ثلاث': 3, 'تلاثه': 3, 'تلاثة': 3, 'تلاث': 3,
  'اربعه': 4, 'أربعة': 4, 'اربعة': 4, 'اربع': 4, 'أربع': 4,
  'خمسه': 5, 'خمسة': 5, 'خمس': 5,
  'سته': 6, 'ستة': 6, 'ست': 6,
  'سبعه': 7, 'سبعة': 7, 'سبع': 7,
  'ثمانيه': 8, 'ثمانية': 8, 'ثمان': 8, 'ثمن': 8,
  'تسعه': 9, 'تسعة': 9, 'تسع': 9,
  'عشره': 10, 'عشرة': 10, 'عشر': 10,
  'احدعش': 11, 'احدعشر': 11, 'اثنعش': 12, 'اثنعشر': 12, 'اثناعشر': 12,
  'تلطعش': 13, 'ثلاثطعش': 13, 'اربعطعش': 14, 'خمسطعش': 15,
  'ستطعش': 16, 'سبعطعش': 17, 'ثمنطعش': 18, 'ثمانطعش': 18, 'تسعطعش': 19,
  'عشرين': 20, 'ثلاثين': 30, 'تلاثين': 30, 'اربعين': 40, 'أربعين': 40,
  'خمسين': 50, 'ستين': 60, 'سبعين': 70, 'ثمانين': 80, 'تسعين': 90,
  'ميه': 100, 'مية': 100, 'مئه': 100, 'مئة': 100, 'مائه': 100, 'مائة': 100,
  'ميتين': 200, 'مئتين': 200, 'مائتين': 200,
  'تلثميه': 300, 'ثلاثميه': 300, 'ثلاثمئه': 300, 'ثلاثمئة': 300,
  'اربعميه': 400, 'اربعمئه': 400, 'خمسميه': 500, 'خمسمئه': 500,
  'ستميه': 600, 'ستمئه': 600, 'سبعميه': 700, 'سبعمئه': 700,
  'ثمنميه': 800, 'ثمانمئه': 800, 'تسعميه': 900, 'تسعمئه': 900,
};

const SCALES = {
  'الف': 1000, 'ألف': 1000, 'الاف': 1000, 'آلاف': 1000, 'الوف': 1000,
  'مليون': 1000000, 'ملايين': 1000000,
  'مليار': 1000000000, 'مليارات': 1000000000,
};

// كلمات جاهزة بمقياسها: ألفين، مليونين.
const PRESCALED = { 'الفين': 2000, 'ألفين': 2000, 'مليونين': 2000000 };

const FRACTIONS = { 'نص': 0.5, 'نصف': 0.5, 'ربع': 0.25 };
const IGNORED = new Set(['دينار', 'دنانير', 'عراقي', 'و', 'بس', 'تقريبا', 'تقريباً', 'حوالي']);

function normalize(text) {
  return String(text ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/ـ/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[,،]/g, '')
    .trim();
}

function lookup(word) {
  if (word in UNITS) return { kind: 'unit', value: UNITS[word] };
  if (word in SCALES) return { kind: 'scale', value: SCALES[word] };
  if (word in PRESCALED) return { kind: 'prescaled', value: PRESCALED[word] };
  if (word in FRACTIONS) return { kind: 'fraction', value: FRACTIONS[word] };
  // واو العطف ملتصقة بالكلمة: وخمسين، ونص، وألف.
  if (word.startsWith('و') && word.length > 1) return lookup(word.slice(1));
  return null;
}

export function parseIraqiAmount(text) {
  const tokens = normalize(text).split(/\s+/).filter(Boolean);
  let total = 0;
  let current = 0;
  let lastScale = 0;
  let found = false;

  for (const raw of tokens) {
    const word = raw.replace(/[^\p{L}\p{N}.]/gu, '');
    if (!word || IGNORED.has(word)) continue;

    if (/^\d+(\.\d+)?$/.test(word)) {
      current += Number(word);
      found = true;
      continue;
    }

    const hit = lookup(word);
    if (!hit) continue;
    found = true;

    if (hit.kind === 'unit') {
      current += hit.value;
    } else if (hit.kind === 'prescaled') {
      total += current + hit.value;
      current = 0;
      lastScale = hit.value / 2;
    } else if (hit.kind === 'scale') {
      total += (current || 1) * hit.value;
      current = 0;
      lastScale = hit.value;
    } else if (hit.kind === 'fraction') {
      // «نص مليون»: الكسر قبل المقياس فيدخل في الحالي ويضربه المقياس بعده.
      // «مليون ونص» و«خمسين ألف ونص»: الكسر بعد المقياس فيعني نصف آخر مقياس.
      if (current === 0 && lastScale > 0) total += hit.value * lastScale;
      else current += hit.value;
    }
  }

  const result = Math.round(total + current);
  return found && result > 0 ? result : null;
}
