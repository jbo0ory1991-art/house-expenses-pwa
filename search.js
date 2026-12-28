// البحث الشامل في الرئيسية: يبحث في الوصف والملاحظة عبر جميع الأقسام
// (بما فيها المقفلة المخفية من الشريط السفلي) على المصاريف المحفوظة على
// الجهاز والمدمجة مع المعلقة في الطابور، فيعمل دون إنترنت أيضاً.
import { normalizeArabic } from './typecheck.js';

// تطبيع البحث: الهمزات والتاء المربوطة والهاء والتشكيل وگ/چ لا تفرّق،
// فـ«اسمنت» و«إسمنت» و«تيكلة» و«تيكله» تجد النتائج نفسها.
export function normalizeSearchText(text) {
  return normalizeArabic(text).replace(/ـ/g, '').replace(/\s+/g, ' ').trim();
}

// كل كلمة في عبارة البحث يجب أن تظهر جزءاً من الوصف أو الملاحظة،
// فجزء الكلمة يكفي («بلو» تجد «بلوك»). النتائج من الأحدث، مع عددها ومجموعها.
export function searchExpenses(list, query) {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  if (!terms.length) return { results: [], count: 0, total: 0 };
  const results = (list || [])
    .filter((e) => {
      const haystack = normalizeSearchText(`${e.description || ''} ${e.note || ''}`);
      return terms.every((term) => haystack.includes(term));
    })
    .sort((a, b) =>
      String(b.expense_date || '').localeCompare(String(a.expense_date || ''))
      || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return {
    results,
    count: results.length,
    total: results.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
  };
}
