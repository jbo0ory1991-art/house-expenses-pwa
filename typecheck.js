// تنبيه الاشتباه بخطأ النوع: يفحص الوصف والملاحظة عند الحفظ، ولا ينذر
// إلا إذا دلّا بوضوح على نوع مختلف عن المختار (مواد/عمال/آليات/أخرى).
// الحالات الطبيعية والغامضة تمر دون أي نافذة، كما اختار هشام.

export function normalizeArabic(text) {
  return String(text ?? '')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/گ/g, 'ك')
    .replace(/چ/g, 'ج')
    .replace(/پ/g, 'ب')
    .replace(/ڤ/g, 'ف')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .toLowerCase();
}

function tokensOf(text) {
  return normalizeArabic(text)
    .replace(/[^a-z0-9؀-ۿ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (t.startsWith('ال') && t.length > 4 ? t.slice(2) : t));
}

// عبارات مركبة تُفحص أولاً وتستهلك كلماتها حتى لا تُحسب مرتين:
// «أجرة شفل» آليات لا عمال، و«سيارة رمل» مواد لا آليات،
// و«شغل تعديل التيكله» و«تنكر رش» آليات رغم وجود كلمة مادة فيها.
const PHRASES = [
  // آليات: أجرة أو شغل آلية، أو عمل آلية بعينها
  ['machinery', 'اجره شفل'], ['machinery', 'اجره حادله'], ['machinery', 'اجره كريدر'],
  ['machinery', 'اجره تنكر'], ['machinery', 'اجره حفاره'], ['machinery', 'اجره بوكلن'],
  ['machinery', 'اجره قلاب'], ['machinery', 'اجره كرين'], ['machinery', 'اجره رافعه'],
  ['machinery', 'اجره خلاطه'], ['machinery', 'اجره صبابه'], ['machinery', 'اجره مولده'],
  ['machinery', 'شغل كشط'], ['machinery', 'كشط الارض'], ['machinery', 'شغل تعديل'],
  ['machinery', 'تعديل التيكله'], ['machinery', 'شغل حدل'], ['machinery', 'حدل الارض'],
  ['machinery', 'شغل دفن'], ['machinery', 'تنكر رش'], ['machinery', 'رش التيكله'],
  ['machinery', 'رش الماء'], ['machinery', 'سياره نقل'], ['machinery', 'نقل انقاض'],
  ['machinery', 'رفع انقاض'], ['machinery', 'حفر اساس'], ['machinery', 'صب كونكريت'],
  // مواد: نقل مادة بسيارة يبقى مواد، وشراء مادة بعينها
  ['materials', 'سياره رمل'], ['materials', 'رمل سياره'], ['materials', 'سياره تيكله'],
  ['materials', 'تيكله سياره'], ['materials', 'سياره حصو'], ['materials', 'سياره بلوك'],
  ['materials', 'سياره طابوق'], ['materials', 'سياره اسمنت'], ['materials', 'سياره سمنت'],
  ['materials', 'نقل رمل'], ['materials', 'نقل تيكله'], ['materials', 'نقل بلوك'],
  ['materials', 'نقل طابوق'], ['materials', 'نقل اسمنت'], ['materials', 'نقل مواد'],
  ['materials', 'تراب دفن'], ['materials', 'رمل كنهش'], ['materials', 'سمنت مقاوم'],
  ['materials', 'اسمنت مقاوم'], ['materials', 'حديد تسليح'], ['materials', 'شيش تسليح'],
  // عمال: أجرة يد عاملة أو شغل يد
  ['labor', 'اجره عمال'], ['labor', 'اجره عامل'], ['labor', 'اجره خلفه'],
  ['labor', 'يوميه عمال'], ['labor', 'يوميه عامل'], ['labor', 'شغل يد'],
  ['labor', 'اجره بنا'], ['labor', 'اجره حداد'], ['labor', 'اجره نجار'],
  ['labor', 'اجره كهربائي'], ['labor', 'اجره سباك'], ['labor', 'اجره صباغ'],
  ['labor', 'تركيب باب'], ['labor', 'تركيب شباك'], ['labor', 'نصب باب'],
  ['labor', 'نصب شباك'], ['labor', 'بناء بلوك'], ['labor', 'بنا بلوك'],
  // أخرى: غداء العمال وضيافتهم وأمورهم اليومية ليست أجرة عمال،
  // وتُستهلك كلمة «العمال» فيها حتى لا تنذر بعمال أبداً.
  ['other', 'غداء عمال'], ['other', 'غدى عمال'], ['other', 'اكل عمال'],
  ['other', 'طعام عمال'], ['other', 'شاي عمال'], ['other', 'فطور عمال'],
  ['other', 'عشاء عمال'], ['other', 'ضيافه عمال'], ['other', 'ماء عمال'],
  ['other', 'وجبات عمال'], ['other', 'اكل وشرب'], ['other', 'شاي وماء'],
  ['other', 'اوراق ومعاملات'], ['other', 'معامله رسميه'],
];

const KEYWORDS = {
  materials: [
    'اسمنت', 'سمنت', 'رمل', 'حصو', 'بلوك', 'بلوكه', 'طابوق', 'تيكله', 'حديد', 'شيش',
    'خشب', 'صبغ', 'سيراميك', 'كاشي', 'بورسلين', 'جبس', 'جص', 'نوره', 'اسلاك', 'سلك',
    'بواري', 'بوري', 'خزان', 'باب', 'شباك', 'زجاج', 'عازل', 'قير', 'كنهش', 'سبيس',
    'كونكريت', 'خرسانه', 'رخام', 'كرانيت', 'مرمر', 'بلاط', 'موزاييك', 'فيانكه', 'المنيوم',
    'بلاستك', 'نايلون', 'سقيفه', 'جينكو', 'سندويج', 'بنل', 'طابوك', 'حصى', 'زفت',
    'ماده', 'مواد', 'غراء', 'معجون', 'برايمر', 'ثنر', 'مسامير', 'بسامير', 'براغي',
    'مفصلات', 'قفل باب', 'يدات', 'حنفيه', 'خلاط ماء', 'مغسله', 'مرحاض', 'تواليت',
    'دوش', 'سيفون', 'مضخه ماء', 'تانكي', 'شبابيك', 'ابواب', 'قالب خشب',
  ],
  labor: [
    'عمال', 'عامل', 'اجره', 'يوميه', 'خلفه', 'بنا', 'حداد', 'نجار', 'كهربائي', 'سباك',
    'صباغ', 'مبيضجي', 'لباخ', 'كاشيجي', 'مصنعيه', 'مبيض', 'قصابجي', 'عاملين',
    'شغيله', 'فني', 'معلم بنا', 'اسطه', 'اوسطه', 'تركيب', 'نصب', 'تاسيس كهرباء',
    'تاسيس ماء', 'لبخ', 'بياض', 'قصاره', 'تسليح عمال',
  ],
  machinery: [
    'حادله', 'شفل', 'كريدر', 'تنكر', 'حفاره', 'بوكلن', 'قلاب', 'لوري', 'كرين',
    'رافعه', 'مولده', 'كومبريسر', 'دكاكه', 'هزاز', 'صبابه', 'خلاطه', 'كشط', 'حدل',
    'جرافه', 'بلدوزر', 'تراكتور', 'مكينه', 'ونش', 'سقاله متحركه', 'مضخه صب',
    'هيدروليك', 'جنريتر', 'كمبريسر', 'دريل', 'منشار كهربائي', 'جلاخه',
  ],
  other: [
    'غداء', 'فطور', 'عشاء', 'ضيافه', 'اوراق', 'معامله', 'معاملات', 'رسوم',
    'طابع', 'استنساخ', 'طباعه', 'قرطاسيه', 'شاي', 'قهوه', 'اكل', 'طعام',
    'وجبات', 'مطعم', 'ضيوف', 'مراجعه دائره', 'اجور مراجعه',
  ],
};

// كلمات ضعيفة لا تكفي وحدها للإنذار، لكنها ترجّح مع غيرها.
const WEAK = {
  materials: ['تراب', 'ماء', 'نقل'],
  labor: ['شغل', 'عمل', 'دفع'],
  machinery: ['سياره', 'نقل', 'حفر', 'دفن', 'رش'],
};

const PHRASE_SCORE = 5;
const KEYWORD_SCORE = 3;
const WEAK_SCORE = 1;

function tokenMatches(token, keywordToken) {
  // لواصق عراقية شائعة: وعمال، بالاسمنت، للعمال، والحادلة
  const forms = [token];
  let t = token;
  for (let i = 0; i < 3; i += 1) {
    if (t.startsWith('ال') && t.length > 4) t = t.slice(2);
    else if (/^[وبل]/.test(t) && t.length > 3) t = t.slice(1);
    else break;
    forms.push(t);
  }
  return forms.some((f) => f === keywordToken ||
    // صور جمع ولواحق قصيرة: عمالين، بلوكة (بعد التطبيع بلوكه)، اسمنتات
    (f.startsWith(keywordToken) && f.length - keywordToken.length <= 3));
}

function scoreText(text) {
  const tokens = tokensOf(text);
  const used = new Array(tokens.length).fill(false);
  const scores = { materials: 0, labor: 0, machinery: 0, other: 0 };
  const matched = { materials: [], labor: [], machinery: [], other: [] };

  const phrases = [
    ...PHRASES.map(([type, phrase]) => [type, tokensOf(phrase), PHRASE_SCORE]),
    // كلمات مفتاحية مركبة من القاموس نفسه، بنفس معاملة العبارات
    ...Object.entries(KEYWORDS).flatMap(([type, words]) =>
      words.map((w) => [type, tokensOf(w), PHRASE_SCORE]).filter(([, parts]) => parts.length > 1)),
  ].sort((a, b) => b[1].length - a[1].length);
  for (const [type, parts, phraseScore] of phrases) {
    for (let i = 0; i + parts.length <= tokens.length; i += 1) {
      if (parts.some((p, j) => used[i + j] || !tokenMatches(tokens[i + j], p))) continue;
      parts.forEach((_, j) => { used[i + j] = true; });
      scores[type] += phraseScore;
      matched[type].push(parts.join(' '));
    }
  }

  const singles = [];
  for (const [type, words] of Object.entries(KEYWORDS)) {
    for (const w of words) {
      const parts = tokensOf(w);
      if (parts.length === 1) singles.push([type, parts[0], KEYWORD_SCORE]);
    }
  }
  for (let i = 0; i < tokens.length; i += 1) {
    if (used[i]) continue;
    let best = null;
    for (const [type, word, score] of singles) {
      if (tokenMatches(tokens[i], word) && (!best || word.length > best[1].length)) best = [type, word, score];
    }
    if (best) {
      scores[best[0]] += best[2];
      matched[best[0]].push(best[1]);
      used[i] = true;
    }
  }
  for (let i = 0; i < tokens.length; i += 1) {
    if (used[i]) continue;
    for (const [type, words] of Object.entries(WEAK)) {
      if (words.some((w) => tokenMatches(tokens[i], tokensOf(w)[0]))) scores[type] += WEAK_SCORE;
    }
  }
  return { scores, matched };
}

// يرجع النوع المقترح إن كان الاشتباه واضحاً، وإلا null فيُحفظ مباشرة.
export function suggestType(description, note, chosenType) {
  const desc = scoreText(description);
  const noteScores = scoreText(note);
  const descTotal = Object.values(desc.scores).reduce((a, b) => a + b, 0);
  // الملاحظة ترجّح فقط، إلا إن كان الوصف خالياً من أي دلالة فتُحسب كاملة.
  const noteFactor = descTotal === 0 ? 1 : 0.6;
  const scores = { materials: 0, labor: 0, machinery: 0, other: 0 };
  for (const type of Object.keys(scores)) {
    scores[type] = desc.scores[type] + noteScores.scores[type] * noteFactor;
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [topType, topScore] = ranked[0];
  const secondScore = ranked[1][1];
  if (topType === chosenType) return null;
  if (topScore < KEYWORD_SCORE) return null; // دلالة ضعيفة أو غامضة
  if (topScore - secondScore < 2) return null; // تعادل أو تقارب: غير واضح
  if (topScore - (scores[chosenType] || 0) < 2) return null;
  return { suggested: topType, scores };
}
