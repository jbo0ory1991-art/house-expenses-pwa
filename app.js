import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import {
  applyOps, applyLockOps, coalesce, loadQueue, saveQueue, mergeAppliedOp,
  putFile, getFile, deleteFile, getMeta, setMeta,
  probeConnectivity, isNetworkFailure, shouldProbeNow,
} from './offline.js';
import { parseIraqiAmount } from './voice.js';
import { suggestType } from './typecheck.js';
import { searchExpenses } from './search.js';
import {
  WORK_TYPES, MEASUREMENT_STATUSES, DEFAULT_SPACES,
  workTypeName, statusName, isWallType, deterministicId,
  calcMeasurement, validateMeasurement, validateSpace,
  measurementTotals, totalsByWorkType, surfaceTotals,
  workTypeKey, generalPriceFor,
  applySpaceOps, applyMeasurementOps, applyTypePriceOps, coalesceMeasurementOps,
  mergeAppliedMeasurementOp, isMeasurementOp,
} from './measurements.js';
import {
  snapshotKeys, clearSnapshotKeys, normalizeSnapshot, readStoredSession,
  sessionOutcome, snapshotSignature,
} from './snapshot.js';

// مكتبة Supabase مضمّنة محلياً (vendor) حتى يفتح التطبيق دون اتصال.
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const BUCKET = 'house-invoices';
const MAX_INVOICE_BYTES = 25 * 1024 * 1024;

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3.5 11 12 3.5 20.5 11"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/></svg>',
  cube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2.5 21 7.5v9l-9 5-9-5v-9l9-5Z"/><path d="M3 7.5 12 12.5l9-5M12 12.5v9"/></svg>',
  structure: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 12h16M12 4v16"/></svg>',
  finishing: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="4" width="13" height="5" rx="1"/><path d="M16 6.5h3.5v5H12v3"/><rect x="10.5" y="14.5" width="3" height="6" rx="1"/></svg>',
  materials: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 9.5 8 7l5 2.5L8 12 3 9.5Z"/><path d="M3 9.5V15l5 2.5V12M13 9.5V15l-5 2.5M11 15.5l5-2.5 5 2.5-5 2.5-5-2.5Z"/><path d="M11 15.5V20l5 2 5-2v-4.5M21 15.5l-5 2.5"/></svg>',
  labor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 16v-2.5A7 7 0 0 1 10 6.7V5h4v1.7a7 7 0 0 1 5 6.8V16"/><path d="M3 19h18M5 16h14v3H5z"/></svg>',
  machinery: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M2.5 6h11v10h-11zM13.5 10h4l3.5 3.5V16h-7.5"/><circle cx="6.5" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/><path d="M8.3 18h6.9M2.5 16v2h2.2M18.8 18h2.7v-2"/></svg>',
  other: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h12V20l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 20V3.5Z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7"/><circle cx="12" cy="15.2" r="1.4" fill="currentColor" stroke="none"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 6.9-.9"/><circle cx="12" cy="15.2" r="1.4" fill="currentColor" stroke="none"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9.5 6 6 6-6"/></svg>',
  warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 22 20.5H2L12 3.5Z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.4" r="0.6" fill="currentColor" stroke="none"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m15.9 15.9 5.1 5.1"/></svg>',
  measurements: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="9" width="19" height="6.5" rx="1"/><path d="M6.5 9v3M10.5 9v3.8M14.5 9v3M18.5 9v3.8"/></svg>',
};

const SECTIONS = [
  { key: 'cube', name: 'التكعيب', sub: 'تكعيب البيت والأساس' },
  { key: 'structure', name: 'الهيكل', sub: 'بناء الهيكل والسقف' },
  { key: 'finishing', name: 'التشطيب', sub: 'التشطيبات واللمسات الأخيرة' },
];
const TYPES = [
  { key: 'materials', name: 'مواد' },
  { key: 'labor', name: 'عمال' },
  { key: 'machinery', name: 'آليات' },
  { key: 'other', name: 'أخرى' },
];
const QUICK = [5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
const SUGGESTIONS = {
  materials: ['بلوك', 'اسمنت', 'رمل', 'حصو', 'حديد', 'تيكله', 'طابوق', 'سيراميك', 'صبغ'],
  labor: ['عمال بناء', 'خلفة', 'نجار', 'حداد', 'كهربائي', 'سباك', 'صباغ'],
  machinery: ['شفل', 'حادلة', 'تنكر', 'كرين', 'خلاطة', 'حفارة'],
  other: ['غداء العمال', 'ضيافة', 'أوراق ومعاملات', 'شاي وماء', 'رسوم', 'فطور العمال'],
};

let user = null;
let expenses = [];
let serverExpenses = [];
let queue = [];
let queueWriteChain = Promise.resolve();
let inFlightOpId = null;
let syncing = false;
let syncError = '';
let authenticated = false;
let retryTimer = null;
let retryDelay = 5000;
// حالة الاتصال الحقيقي فقط: checking حتى يصل رد فعلي من الخادم، ولا تُبنى على الهاتف وحده.
let connectivity = 'checking';
let connectivityProbe = null;
let probeAgainAfterCurrent = false;
let lastConnectivityCheckAt = 0;
let view = { name: 'home' };
let formType = 'materials';
let editType = 'materials';
let filterType = 'all';
let searchText = '';
let modalState = null; // {kind:'details', id, mode:'view'|'edit'} لتحديث التفاصيل عند المزامنة
let serverLocks = {}; // حالة قفل الأقسام كما هي في قاعدة البيانات
let lockMenuOpen = false;
// قسم الذرعات: أماكن معزولة وذرعات كل مكان، منفصل تماماً عن المصاريف.
let spaces = [];
let serverSpaces = [];
let measurements = [];
let serverMeasurements = [];
let typePrices = []; // الأسعار العامة الفعالة لكل نوع عمل (خادم + معلقة)
let serverTypePrices = [];
let spacesSeededOnServer = false;
// تحديث خلفي بعد الفتح الفوري من النسخة المحلية: مؤشر صغير فقط، بلا حجب.
let backgroundRefreshing = false;

const $ = (sel) => document.querySelector(sel);
const fmt = (n) => new Intl.NumberFormat('en-US').format(Math.round(Number(n) || 0));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sectionName = (k) => SECTIONS.find((s) => s.key === k)?.name || k;
const typeName = (k) => TYPES.find((t) => t.key === k)?.name || k;
const today = () => new Date().toISOString().slice(0, 10);
// المساحات والأبعاد بمنزلتين عشريتين وأرقام إنجليزية دائماً.
const fmtArea = (n) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);
const fmtDim = (n) => (n === null || n === undefined || n === '' ? '—' : fmtArea(n));

// فارزة الآلاف في حقل المبلغ أثناء الكتابة: 1000 يظهر 1,000 و50000 يظهر 50,000،
// والحفظ يفكّ الفواصل ويرسل الرقم الصحيح دونها إلى الطابور وقاعدة البيانات.
const normalizeAmountText = (value) => String(value ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/[٫٬،\s]/g, (c) => (c === '٫' ? '.' : ''));
function formatAmountInput(value) {
  const clean = normalizeAmountText(value).replace(/[^0-9.]/g, '');
  if (!clean) return '';
  const dot = clean.indexOf('.');
  let intPart = dot === -1 ? clean : clean.slice(0, dot);
  const decPart = dot === -1 ? null : clean.slice(dot + 1).replace(/\./g, '');
  intPart = intPart.replace(/^0+(?=\d)/, '') || '0';
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart === null ? grouped : grouped + '.' + decPart;
}
function parseAmountInput(value) {
  const clean = normalizeAmountText(value).replace(/,/g, '');
  return clean === '' || clean === '.' ? NaN : Number(clean);
}
function bindAmountInput(input) {
  if (!input) return;
  const reformat = () => {
    const caret = input.selectionStart ?? input.value.length;
    const significantBefore = normalizeAmountText(input.value.slice(0, caret)).replace(/[^0-9.]/g, '').length;
    const formatted = formatAmountInput(input.value);
    if (formatted === input.value) return;
    input.value = formatted;
    // إعادة مؤشر الكتابة بعد العدد نفسه من الأرقام حتى لا يقفز أثناء الكتابة والحذف.
    let pos = 0;
    let seen = 0;
    while (pos < formatted.length && seen < significantBefore) {
      if (/[0-9.]/.test(formatted[pos])) seen += 1;
      pos += 1;
    }
    try { input.setSelectionRange(pos, pos); } catch { /* حقل غير قابل للتحديد */ }
  };
  input.addEventListener('input', reformat);
  input.value = formatAmountInput(input.value);
}

function setStatus(msg, isError = false) {
  const el = $('#status');
  el.textContent = msg || '';
  el.classList.toggle('err', isError);
}

// الإدخال الصوتي باللهجة العراقية: أيقونة مايكروفون صغيرة داخل الحقل على اليسار،
// والتعرف الصوتي من المتصفح بلغة ar-IQ. المبلغ يتحول إلى رقم، والوصف والملاحظة نصاً.
let activeRecognition = null;
let activeMicBtn = null;

const micBtnHtml = (targetId, kind, label) =>
  `<button type="button" class="mic-btn" data-voice-target="${targetId}" data-voice-kind="${kind}" aria-label="إدخال صوتي ${label}" title="إدخال صوتي بالعراقي">${ICONS.mic}</button>`;

function stopVoice() {
  if (activeRecognition) {
    const rec = activeRecognition;
    activeRecognition = null;
    try { rec.stop(); } catch { /* توقف أصلاً */ }
  }
  if (activeMicBtn) {
    activeMicBtn.classList.remove('listening');
    activeMicBtn = null;
  }
}

function bindVoiceButtons(statusId) {
  const statusEl = () => document.getElementById(statusId);
  const say = (msg) => { const el = statusEl(); if (el) el.textContent = msg || ''; };

  document.querySelectorAll('[data-voice-target]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      // الضغط ثانية على الأيقونة نفسها يوقف الاستماع.
      if (activeMicBtn === btn) { stopVoice(); say(''); return; }
      stopVoice();

      const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Recognition) {
        say('متصفح هذا الهاتف لا يدعم الإدخال الصوتي، اكتب يدوياً كما هو.');
        return;
      }
      // التعرف الصوتي في المتصفح يحتاج إنترنت فعلياً، فلا نفشل صامتاً دون اتصال.
      if (!isOnline()) await verifyConnectivity({ force: true, syncAfter: false });
      if (!isOnline()) {
        say('الإدخال الصوتي يحتاج إنترنت، وأنت غير متصل الآن. اكتب يدوياً وسيُحفظ المصروف في الطابور كما هو.');
        return;
      }

      const input = document.getElementById(btn.dataset.voiceTarget);
      if (!input) return;
      const kind = btn.dataset.voiceKind;
      const rec = new Recognition();
      rec.lang = 'ar-IQ';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      activeRecognition = rec;
      activeMicBtn = btn;
      btn.classList.add('listening');
      say('جارٍ الاستماع… تكلم الآن بالعراقي');

      let finalText = '';
      rec.onresult = (event) => {
        let interim = '';
        for (const result of event.results) {
          if (result.isFinal) finalText += result[0].transcript;
          else interim += result[0].transcript;
        }
        const heard = (finalText + interim).trim();
        if (heard) say('جارٍ الاستماع… ' + heard);
      };
      rec.onerror = (event) => {
        if (event.error === 'aborted') return;
        const messages = {
          'not-allowed': 'لم يُسمح بالمايكروفون. اسمح به من إعدادات المتصفح ثم جرّب مرة أخرى، أو اكتب يدوياً.',
          'service-not-allowed': 'خدمة التعرف الصوتي غير مسموحة في هذا المتصفح، اكتب يدوياً كما هو.',
          'no-speech': 'لم أسمع كلاماً، اضغط المايكروفون وتكلم مرة أخرى.',
          'audio-capture': 'تعذر الوصول إلى المايكروفون في هذا الهاتف، اكتب يدوياً كما هو.',
          'network': 'الإدخال الصوتي يحتاج إنترنت، تحقق من الاتصال أو اكتب يدوياً.',
        };
        say(messages[event.error] || 'تعذر الإدخال الصوتي، اكتب يدوياً كما هو.');
      };
      rec.onend = () => {
        const wasActive = activeRecognition === rec;
        if (wasActive) stopVoice();
        const heard = finalText.trim();
        if (!heard) return;
        if (kind === 'amount') {
          const amount = parseIraqiAmount(heard);
          if (amount === null) {
            say(`سمعت «${heard}» ولم أفهم منه مبلغاً، جرّب مرة أخرى أو اكتبه يدوياً.`);
            return;
          }
          input.value = formatAmountInput(amount);
          say(`سمعت «${heard}» وكتبت المبلغ ${fmt(amount)} دينار.`);
        } else {
          input.value = input.value.trim() ? input.value.trim() + ' ' + heard : heard;
          say('تمت كتابة ما قلته في الحقل.');
        }
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      };
      try {
        rec.start();
      } catch {
        stopVoice();
        say('تعذر بدء الإدخال الصوتي، اكتب يدوياً كما هو.');
      }
    });
  });
}

function totals(list) {
  const t = { grand: 0, materials: 0, labor: 0, machinery: 0, other: 0, count: list.length };
  for (const e of list) { t.grand += Number(e.amount); t[e.type] = (t[e.type] || 0) + Number(e.amount); }
  return t;
}

const myOps = () => queue.filter((o) => user && o.userId === user.id);
const effectiveLocks = () => applyLockOps(serverLocks, myOps());
const isSectionLocked = (section) => Boolean(effectiveLocks()[section]);
const pendingCount = () => myOps().length;
const browserSaysOnline = () => navigator.onLine !== false;
const isOnline = () => connectivity === 'online';

function setConnectivity(next) {
  const previous = connectivity;
  connectivity = next;
  renderSyncBar();
  return previous !== next;
}

// تحقق شبكي فعلي خفيف إلى خادم Supabase نفسه. بيانات شريحة مفعلة بلا باقة تفشل هنا.
async function verifyConnectivity({ force = false, syncAfter = true } = {}) {
  if (!browserSaysOnline()) {
    setConnectivity('offline');
    return false;
  }
  if (connectivityProbe) {
    // حدث جديد أثناء تحقق جارٍ بدأ قبل عودة الواي فاي: لا نكتفي بنتيجته القديمة،
    // بل نعيد التحقق فور انتهائه حتى لا يبقى «غير متصل» مثبتاً.
    if (force) probeAgainAfterCurrent = true;
    return connectivityProbe;
  }
  if (!force && connectivity === 'online' && Date.now() - lastConnectivityCheckAt < 3500) {
    return true;
  }
  if (connectivity !== 'online') setConnectivity('checking');
  // الفاصل يُحسب من بدء التحقق لا من انتهائه، حتى لا يضيف زمن الطلب تأخراً فوق الفاصل.
  lastConnectivityCheckAt = Date.now();
  connectivityProbe = (async () => {
    const reachable = await probeConnectivity({
      browserOnline: browserSaysOnline(),
      fetchImpl: (...args) => fetch(...args),
      url: `${SUPABASE_URL}/auth/v1/health?probe=${Date.now()}`,
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      timeoutMs: 2500,
    });
    const changed = setConnectivity(reachable ? 'online' : 'offline');
    if (reachable && syncAfter && user && changed) {
      // عودة الاتصال أثناء الجلسة: تحديث خلفي كامل بمؤشره الصغير.
      retryDelay = 5000;
      backgroundRefresh({ skipProbe: true });
    } else if (reachable && syncAfter && user && pendingCount()) {
      retryDelay = 5000;
      syncQueue(false, { skipProbe: true });
    }
    return reachable;
  })();
  try {
    return await connectivityProbe;
  } finally {
    connectivityProbe = null;
    if (probeAgainAfterCurrent) {
      probeAgainAfterCurrent = false;
      verifyConnectivity({ force: true });
    }
  }
}

function markNetworkFailure(error) {
  if (!isNetworkFailure(error)) return false;
  lastConnectivityCheckAt = Date.now();
  setConnectivity('offline');
  return true;
}

function rebuildExpenses() {
  expenses = applyOps(serverExpenses, myOps());
}

function rebuildMeasurements() {
  spaces = applySpaceOps(serverSpaces, myOps());
  measurements = applyMeasurementOps(serverMeasurements, myOps());
  typePrices = applyTypePriceOps(serverTypePrices, myOps());
}

function rebuildAll() {
  rebuildExpenses();
  rebuildMeasurements();
}

function wifiIcon(off) {
  return `<svg class="wifi-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M2.5 9.2a15 15 0 0 1 19 0"/><path d="M5.6 12.7a10.4 10.4 0 0 1 12.8 0"/><path d="M8.7 16.1a6 6 0 0 1 6.6 0"/><circle cx="12" cy="19.3" r="1.35" fill="currentColor" stroke="none"/>${off ? '<line class="wifi-slash" x1="3.2" y1="20.8" x2="20.8" y2="3.2"/>' : ''}</svg>`;
}

function renderSyncBar() {
  const bar = $('#sync-bar');
  if (!bar || !user) return;
  const pending = pendingCount();
  let cls = 'ok';
  let text;
  let off = false;
  if (connectivity === 'checking') {
    cls = 'wait';
    text = 'جارٍ التحقق';
  } else if (!isOnline()) {
    cls = 'off';
    off = true;
    text = 'غير متصل';
  } else if (syncing && pending) {
    cls = 'busy';
    text = 'جارٍ المزامنة';
  } else if (pending && syncError) {
    cls = 'wait';
    text = 'تعذرت المزامنة';
  } else {
    text = 'متصل الآن';
  }
  bar.className = `sync-bar ${cls}`;
  // عدسة البحث الشامل وزر «قفل الأقسام» في الرئيسية فقط، على سطر كبسولة
  // الاتصال نفسه تحت زر الخروج وفي الطرف المقابل لها بالضبط، والعدسة
  // الصغيرة بجانب زر قفل الأقسام مباشرة كما اختار هشام.
  const locks = effectiveLocks();
  const lockHtml = view.name === 'home' ? `<span class="home-tools">
    <button type="button" class="search-btn" id="global-search-btn" aria-label="بحث شامل في كل المصاريف" title="بحث شامل في كل المصاريف">${ICONS.search}</button>
    <span class="lock-wrap">
      <button type="button" class="lock-btn" id="lock-sections-btn" aria-haspopup="menu" aria-expanded="${lockMenuOpen}">
        <span class="lock-btn-icon">${ICONS.lock}</span><span>قفل الأقسام</span><span class="lock-chevron">${ICONS.chevron}</span>
      </button>
      ${lockMenuOpen ? `<span class="lock-menu" role="menu">${SECTIONS.map((s) => {
        const locked = Boolean(locks[s.key]);
        return `<button type="button" class="lock-item${locked ? ' is-locked' : ''}" role="menuitem" data-lock-section="${s.key}">
          <span class="lock-item-icon">${locked ? ICONS.unlock : ICONS.lock}</span>
          <span>${locked ? 'فتح' : 'قفل'} ${s.name}</span>
          ${locked ? '<span class="lock-item-badge">مغلق</span>' : ''}
        </button>`;
      }).join('')}</span>` : ''}
    </span></span>` : '';
  bar.innerHTML = `<span class="sync-capsule">${wifiIcon(off)}<span class="sync-text">${esc(text)}</span></span>${
    backgroundRefreshing ? '<span class="sync-refreshing" role="status">جارٍ التحديث</span>' : ''
  }${
    pending ? `<span class="sync-pending">${pending} بانتظار المزامنة</span>` : ''
  }${
    pending && !syncing
      ? '<button type="button" class="sync-btn" id="sync-now">مزامنة الآن</button>'
      : ''
  }${lockHtml}`;
  $('#sync-now')?.addEventListener('click', () => syncQueue(true));
  $('#global-search-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    lockMenuOpen = false;
    openGlobalSearch();
  });
  $('#lock-sections-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    lockMenuOpen = !lockMenuOpen;
    renderSyncBar();
  });
  bar.querySelectorAll('[data-lock-section]').forEach((b) =>
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      lockMenuOpen = false;
      renderSyncBar();
      confirmLockToggle(b.dataset.lockSection);
    }));
}

// إغلاق قائمة قفل الأقسام بالضغط خارجها أو بزر Escape.
document.addEventListener('click', (ev) => {
  if (lockMenuOpen && !ev.target.closest?.('.lock-wrap')) {
    lockMenuOpen = false;
    renderSyncBar();
  }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && lockMenuOpen) {
    lockMenuOpen = false;
    renderSyncBar();
  }
});

function pendingOpsForSection(section) {
  return myOps().filter((o) => {
    if (o.kind === 'section-lock') return false;
    if (o.payload?.section === section) return true;
    const expense = expenses.find((e) => e.id === o.expenseId)
      || serverExpenses.find((e) => e.id === o.expenseId);
    return expense?.section === section;
  }).length;
}

// قفل بسيط مع تأكيد عند القفل والفتح كما اختار هشام.
function confirmLockToggle(section) {
  const locked = isSectionLocked(section);
  const name = sectionName(section);
  const pendingInSection = locked ? 0 : pendingOpsForSection(section);
  openModal(`
    <h2>${locked ? 'فتح' : 'قفل'} قسم ${name}؟</h2>
    <p>${locked
      ? `هل تريد فتح قسم ${name} فعلاً؟ سيرجع تبويبه إلى الشريط السفلي كما كان بكل مصاريفه وبياناته.`
      : `هل أنهيت فقرة ${name} فعلاً؟ عند قفله سيختفي تبويبه تماماً من الشريط السفلي فلا تدخل إليه ولا تُدخل بيانات فيه بالوهم، وتبقى إحصائياته ظاهرة في الرئيسية وكل بياناته موجودة كما هي حتى تفتحه بنفسك.`}</p>
    ${pendingInSection ? `<p class="muted">عندك ${pendingInSection} عملية بانتظار المزامنة في هذا القسم، ستُزامن كما هي قبل القفل ولن تضيع.</p>` : ''}
    <div class="actions">
      <button type="button" id="lock-cancel">إلغاء</button>
      <button class="primary" type="button" id="lock-confirm">${locked ? 'إي، افتح القسم' : 'إي، اقفل القسم'}</button>
    </div>`);
  $('#lock-cancel').addEventListener('click', closeModal);
  $('#lock-confirm').addEventListener('click', async () => {
    try {
      await enqueueLock(section, !locked);
      closeModal();
      setStatus(locked
        ? `تم فتح قسم ${name} ورجع تبويبه إلى الشريط السفلي${isOnline() ? '' : '، وسيُزامن الفتح عند عودة الإنترنت'}`
        : `تم قفل قسم ${name} واختفى تبويبه من الشريط السفلي${isOnline() ? '' : '، وسيُزامن القفل عند عودة الإنترنت'}`);
    } catch (err) {
      setStatus('تعذر تنفيذ القفل: ' + err.message, true);
    }
  });
}

// القفل والفتح يدخلان طابور المزامنة الدائم نفسه فيُطبقان محلياً فوراً
// دون اتصال ويُزامنان إلى قاعدة البيانات عند عودة الإنترنت بالترتيب.
async function enqueueLock(section, locked) {
  const op = newOp('section-lock', `lock:${section}`, { section, locked });
  await updateQueue((current) => coalesce(current, op));
  if (locked && view.name === 'section' && view.section === section) {
    view = { name: 'home' };
  }
  rebuildAll();
  render();
  renderSyncBar();
  syncQueue();
}

// جلب كامل بالخلفية: كل الجداول بالتوازي، ولا تُستبدل النسخة المعروضة
// إلا بعد نجاح الجلب كله، ثم تُحفظ النسخة الجديدة محلياً دفعة واحدة.
// يعيد هل تغيّر المحتوى فعلاً حتى لا تُرسم الشاشة بلا سبب.
async function refreshFromServer() {
  const before = snapshotSignature({
    expenses: serverExpenses, locks: serverLocks, spaces: serverSpaces,
    measurements: serverMeasurements, typePrices: serverTypePrices,
  });
  const [expensesRes, locksRes, spacesRes, measurementsRes, pricesRes, seedRes] =
    await Promise.all([
      supabase.from('house_expenses').select('*')
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase.from('house_section_locks').select('section, locked'),
      supabase.from('house_measurement_spaces').select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase.from('house_measurements').select('*')
        .order('created_at', { ascending: true }),
      supabase.from('house_measurement_type_prices').select('work_type, unit_price'),
      supabase.from('house_measurement_seed').select('user_id').limit(1),
    ]);
  for (const res of [expensesRes, locksRes, spacesRes, measurementsRes, pricesRes, seedRes]) {
    if (res.error) throw res.error;
  }
  serverExpenses = expensesRes.data || [];
  serverLocks = {};
  for (const row of locksRes.data || []) serverLocks[row.section] = Boolean(row.locked);
  serverSpaces = spacesRes.data || [];
  serverMeasurements = measurementsRes.data || [];
  serverTypePrices = pricesRes.data || [];
  spacesSeededOnServer = Boolean(seedRes.data?.length);
  const keys = snapshotKeys(user.id);
  await Promise.all([
    setMeta(keys.expenses, serverExpenses),
    setMeta(keys.locks, serverLocks),
    setMeta(keys.spaces, serverSpaces),
    setMeta(keys.measurements, serverMeasurements),
    setMeta(keys.typePrices, serverTypePrices),
    setMeta(keys.savedAt, new Date().toISOString()),
    ...(spacesSeededOnServer ? [setMeta(keys.spacesSeeded, true)] : []),
  ]);
  rebuildAll();
  await maybeSeedSpaces();
  const after = snapshotSignature({
    expenses: serverExpenses, locks: serverLocks, spaces: serverSpaces,
    measurements: serverMeasurements, typePrices: serverTypePrices,
  });
  return before !== after;
}

// بذر أماكن بيت هشام من خارطته مرة واحدة لحسابه فقط: علامة في قاعدة
// البيانات تمنع التكرار والعودة بعد الحذف، ومعرفات ثابتة مشتقة من
// حسابه واسم المكان تمنع التكرار إن فُتح من جهازين، وعمليات البذر
// تدخل الطابور نفسه فتُزامن بالترتيب ولو انقطع الإنترنت أثناءها.
async function maybeSeedSpaces() {
  if (!authenticated || spacesSeededOnServer) return;
  if (serverSpaces.length || spaces.length) return;
  if (myOps().some((o) => isMeasurementOp(o))) return;
  if (await getMeta(`spacesSeeded:${user.id}`)) return;
  await setMeta(`spacesSeeded:${user.id}`, true);
  const ops = [newOp('spaces-seed', `seed:${user.id}`, { user_id: user.id })];
  DEFAULT_SPACES.forEach((space, index) => {
    const id = deterministicId(`${user.id}:space:${space.name}`);
    ops.push(newOp('space-insert', id, {
      id,
      user_id: user.id,
      name: space.name,
      length_m: space.length_m,
      width_m: space.width_m,
      sort_order: index,
      created_at: new Date().toISOString(),
    }));
  });
  await updateQueue((current) => {
    let next = current;
    for (const op of ops) next = coalesceMeasurementOps(next, op).queue;
    return { queue: next, removeFileIds: [] };
  });
  rebuildMeasurements();
  render();
  renderSyncBar();
  syncQueue(false, { skipProbe: true });
}

function invoiceMeta(file) {
  if (!file) return {};
  if (file.size > MAX_INVOICE_BYTES) {
    throw new Error('حجم الفاتورة أكبر من 25 ميغابايت، اختر ملفاً أصغر حتى تُحفظ على الجهاز وتُزامن');
  }
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  return { fileId: crypto.randomUUID(), fileName: file.name, fileType: file.type || '', fileExt: ext };
}

// كتابات الطابور متسلسلة حتى لا تمسح كتابة قديمة عملية أحدث أُدخلت
// أثناء مزامنة جارية، وكل تعديل يُحسب من أحدث حالة للطابور وقت تنفيذه.
function updateQueue(mutator) {
  const task = queueWriteChain.then(async () => {
    const result = mutator(queue);
    const next = Array.isArray(result) ? result : result.queue;
    queue = await saveQueue(next);
    return result;
  });
  queueWriteChain = task.catch(() => {});
  return task;
}

// إدخال عملية في الطابور الدائم وتطبيقها محلياً فوراً ثم محاولة المزامنة.
async function enqueue(op, file) {
  // حارس مركزي: لا عملية جديدة تمس قسماً مقفلاً من أي طريق في الواجهة،
  // أما العمليات المعلقة السابقة على القفل فهي في الطابور أصلاً وتُزامن كما هي.
  const targetSection = op.payload?.section
    || expenses.find((e) => e.id === op.expenseId)?.section
    || serverExpenses.find((e) => e.id === op.expenseId)?.section;
  if (targetSection && isSectionLocked(targetSection)) {
    throw new Error(`قسم ${sectionName(targetSection)} مغلق، افتح قفله من زر قفل الأقسام في الرئيسية أولاً`);
  }
  if (file && op.fileId) await putFile(op.fileId, file, op.fileName, op.fileType);
  const result = await updateQueue((current) => {
    const existing = current.find((o) => o.expenseId === op.expenseId && o.userId === op.userId);
    // عملية تُزامن الآن لا تُدمج فيها عملية جديدة حتى لا تُحذف معها بعد
    // نجاحها؛ تُلحق بعدها وتُزامن تالياً بالترتيب.
    if (existing && existing.opId === inFlightOpId) {
      return { queue: [...current, op], removeFileIds: [] };
    }
    // عمليات الأماكن والذرعات تُدمج بمنطقها الخاص، والمصاريف والقفل كما هي.
    return isMeasurementOp(op) ? coalesceMeasurementOps(current, op) : coalesce(current, op);
  });
  for (const id of result.removeFileIds) await deleteFile(id);
  rebuildAll();
  renderSyncBar();
  render();
  syncQueue();
}

function newOp(kind, expenseId, payload, extra = {}) {
  return {
    opId: crypto.randomUUID(),
    userId: user.id,
    kind,
    expenseId,
    payload,
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

async function uploadQueuedInvoice(op) {
  const stored = await getFile(op.fileId);
  if (!stored?.blob) throw new Error('ملف الفاتورة المحفوظ على الجهاز غير موجود');
  const path = `${user.id}/${op.expenseId}-invoice.${op.fileExt || 'bin'}`;
  const { error } = await supabase.storage.from(BUCKET)
    .upload(path, stored.blob, { upsert: true, contentType: op.fileType || stored.type || undefined });
  if (error) throw error;
  return path;
}

async function applyOpToServer(op) {
  if (op.kind === 'spaces-seed') {
    const { error } = await supabase.from('house_measurement_seed')
      .upsert({ user_id: user.id }, { onConflict: 'user_id' });
    if (error) throw error;
    spacesSeededOnServer = true;
    return {};
  } else if (op.kind === 'space-insert') {
    // upsert بمعرف العميل نفسه: إعادة الإرسال لا تكرر المكان أبداً.
    const { error } = await supabase.from('house_measurement_spaces')
      .upsert(op.payload, { onConflict: 'id' });
    if (error) throw error;
    return op.payload;
  } else if (op.kind === 'space-update') {
    const { error } = await supabase.from('house_measurement_spaces')
      .update(op.payload).eq('id', op.expenseId);
    if (error) throw error;
    return op.payload;
  } else if (op.kind === 'space-delete') {
    // الحذف المتسلسل في قاعدة البيانات يحذف ذرعات المكان معه.
    const { error } = await supabase.from('house_measurement_spaces')
      .delete().eq('id', op.expenseId);
    if (error) throw error;
    return {};
  } else if (op.kind === 'measurement-insert') {
    const { error } = await supabase.from('house_measurements')
      .upsert(op.payload, { onConflict: 'id' });
    if (error) throw error;
    return op.payload;
  } else if (op.kind === 'measurement-update') {
    const { error } = await supabase.from('house_measurements')
      .update(op.payload).eq('id', op.expenseId);
    if (error) throw error;
    return op.payload;
  } else if (op.kind === 'measurement-delete') {
    const { error } = await supabase.from('house_measurements')
      .delete().eq('id', op.expenseId);
    if (error) throw error;
    return {};
  } else if (op.kind === 'type-price-set') {
    // upsert على (المستخدم، نوع العمل): إعادة الإرسال لا تكرر الصف أبداً.
    const row = {
      user_id: user.id,
      work_type: op.payload.work_type,
      unit_price: op.payload.unit_price,
    };
    const { error } = await supabase.from('house_measurement_type_prices')
      .upsert(row, { onConflict: 'user_id,work_type' });
    if (error) throw error;
    return { work_type: row.work_type, unit_price: row.unit_price };
  } else if (op.kind === 'type-price-delete') {
    const { error } = await supabase.from('house_measurement_type_prices')
      .delete().eq('user_id', user.id).eq('work_type', op.payload.work_type);
    if (error) throw error;
    return {};
  } else if (op.kind === 'section-lock') {
    // upsert على (المستخدم، القسم): إعادة الإرسال لا تكرر الصف أبداً.
    const { error } = await supabase.from('house_section_locks').upsert({
      user_id: user.id,
      section: op.payload.section,
      locked: Boolean(op.payload.locked),
      locked_at: op.payload.locked ? new Date().toISOString() : null,
    }, { onConflict: 'user_id,section' });
    if (error) throw error;
    return {};
  } else if (op.kind === 'insert') {
    const payload = { ...op.payload };
    if (op.fileId) payload.invoice_path = await uploadQueuedInvoice(op);
    // upsert بمعرف العميل نفسه: إعادة الإرسال لا تكرر الصف أبداً.
    const { error } = await supabase.from('house_expenses').upsert(payload, { onConflict: 'id' });
    if (error) throw error;
    return payload;
  } else if (op.kind === 'update') {
    const payload = { ...op.payload };
    let newPath = null;
    if (op.fileId) {
      newPath = await uploadQueuedInvoice(op);
      payload.invoice_path = newPath;
    }
    if (Object.keys(payload).length) {
      const { error } = await supabase.from('house_expenses').update(payload).eq('id', op.expenseId);
      if (error) throw error;
    }
    if (op.oldInvoicePath && op.oldInvoicePath !== newPath) {
      await supabase.storage.from(BUCKET).remove([op.oldInvoicePath]);
    }
    return payload;
  } else if (op.kind === 'delete') {
    if (op.oldInvoicePath) await supabase.storage.from(BUCKET).remove([op.oldInvoicePath]);
    const { error } = await supabase.from('house_expenses').delete().eq('id', op.expenseId);
    if (error) throw error;
    return {};
  }
  return {};
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    retryDelay = Math.min(retryDelay * 2, 60000);
    syncQueue();
  }, retryDelay);
}

async function syncQueueInner(manual = false, { skipProbe = false } = {}) {
  if (!user) return;
  if (!skipProbe) {
    const reachable = await verifyConnectivity({ force: manual, syncAfter: false });
    if (!reachable) {
      if (manual) setStatus('لا يوجد اتصال إنترنت حقيقي الآن، عملياتك محفوظة وستُزامن تلقائياً', true);
      renderSyncBar();
      return;
    }
  }
  if (!isOnline()) { renderSyncBar(); return; }
  if (!authenticated) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user?.id === user.id) authenticated = true;
    } catch (err) { markNetworkFailure(err); }
    if (!authenticated) {
      syncError = 'يلزم تسجيل الدخول للمزامنة';
      if (manual) setStatus('سجّل خروجك ثم دخولك بنفس حساب مصروفي حتى تتم المزامنة', true);
      renderSyncBar();
      return;
    }
  }
  if (!pendingCount()) {
    try {
      const changed = await refreshFromServer();
      syncError = '';
      setConnectivity('online');
      if (changed) renderPreservingState();
    } catch (err) {
      markNetworkFailure(err);
    }
    renderSyncBar();
    return;
  }
  syncError = '';
  renderSyncBar();
  try {
    while (pendingCount()) {
      const op = myOps()[0];
      inFlightOpId = op.opId;
      const resultPayload = await applyOpToServer(op);
      // ندمج النتيجة في نسخة الخادم المحلية ونحفظها قبل حذف العملية من
      // الطابور، فيبقى المصروف ظاهراً في القائمة والإجماليات بلا وميض
      // فراغ بين زوال علامة الانتظار ووصول جلب الخادم التالي. إن انقطع
      // التطبيق بين الحفظ والحذف أُعيد تطبيق العملية بأمان دون تكرار.
      serverExpenses = mergeAppliedOp(serverExpenses, expenses, op, resultPayload);
      await setMeta(`cache:${user.id}`, serverExpenses);
      if (isMeasurementOp(op)) {
        ({ spaces: serverSpaces, measurements: serverMeasurements, typePrices: serverTypePrices } =
          mergeAppliedMeasurementOp(
            serverSpaces, serverMeasurements, op, resultPayload, serverTypePrices,
          ));
        await setMeta(`spaces:${user.id}`, serverSpaces);
        await setMeta(`measurements:${user.id}`, serverMeasurements);
        await setMeta(`typePrices:${user.id}`, serverTypePrices);
      }
      if (op.kind === 'section-lock') {
        // تثبيت حالة القفل محلياً قبل حذف العملية من الطابور حتى لا
        // يومض تبويب القسم ظاهراً لحظة بين المزامنة والجلب التالي.
        serverLocks = { ...serverLocks, [op.payload.section]: Boolean(op.payload.locked) };
        await setMeta(`locks:${user.id}`, serverLocks);
      }
      await updateQueue((current) => current.filter((o) => o.opId !== op.opId));
      inFlightOpId = null;
      if (op.fileId) await deleteFile(op.fileId);
      retryDelay = 5000;
      rebuildAll();
      renderSyncBar();
      renderPreservingState();
    }
    if (!pendingCount()) {
      const changed = await refreshFromServer();
      syncError = '';
      setConnectivity('online');
      if (changed) renderPreservingState();
      setStatus('تمت المزامنة، كل شيء مثبت في قاعدة البيانات');
    }
  } catch (err) {
    const networkFailure = markNetworkFailure(err);
    syncError = err?.message || 'خطأ غير معروف';
    if (manual) {
      setStatus(networkFailure
        ? 'لا يوجد اتصال إنترنت حقيقي الآن، عملياتك محفوظة وستُزامن تلقائياً'
        : 'تعذرت المزامنة الآن، سأعيد المحاولة تلقائياً', true);
    }
    scheduleRetry();
  } finally {
    inFlightOpId = null;
    renderSyncBar();
  }
}

// قفل واحد للمزامنة من بدايتها حتى نهايتها حتى لا تتزامن نسختان معاً،
// وإن أُدخلت عملية جديدة أثناء مزامنة جارية انطلقت مزامنتها فور انتهائها
// بدل انتظار دورة التحقق التالية.
async function syncQueue(manual = false, options = {}) {
  if (!user || syncing) return;
  syncing = true;
  try {
    await syncQueueInner(manual, options);
  } finally {
    syncing = false;
    renderSyncBar();
    if (pendingCount() && isOnline() && !syncError) {
      setTimeout(() => syncQueue(false, { skipProbe: true }), 0);
    }
  }
}

// إعادة رسم بعد تحديث خلفي دون قفز: موضع التمرير وحقل البحث وتركيزه
// يبقون كما هم، والنوافذ المفتوحة لا تُلمس إلا تفاصيل العرض الجامد
// التي يحدّثها render نفسه، ونماذج التحرير لا تُستبدل قيمها أبداً.
function renderPreservingState() {
  const scrollY = window.scrollY;
  const active = document.activeElement;
  const searchFocused = active?.id === 'search';
  const caret = searchFocused ? active.selectionStart : null;
  render();
  window.scrollTo({ top: scrollY });
  if (searchFocused) {
    const s = $('#search');
    if (s) {
      s.focus();
      try { s.setSelectionRange(caret, caret); } catch { /* بحث بلا تحديد */ }
    }
  }
}

// التحقق من الجلسة وتجديدها بالخلفية. الخادم وصل ولا جلسة صالحة يعني
// جلسة منتهية نهائياً؛ لا وصول يعني إبقاء العرض المحلي دون اتصال.
async function validateSessionInBackground(reachable) {
  let sessionUserId = null;
  try {
    const { data } = await Promise.race([
      supabase.auth.getSession(),
      new Promise((resolve) => setTimeout(() => resolve({ data: { session: null }, timedOut: true }), 8000)),
    ]);
    sessionUserId = data?.session?.user?.id || null;
    if (!sessionUserId && data?.timedOut) return 'unknown';
  } catch (err) {
    if (markNetworkFailure(err)) return 'unknown';
    return sessionOutcome({ reachable, sessionUserId: null, expectedUserId: user?.id });
  }
  return sessionOutcome({ reachable, sessionUserId, expectedUserId: user?.id });
}

async function clearLocalSnapshot(uid) {
  if (!uid) return;
  await Promise.all(clearSnapshotKeys(uid).map((key) => setMeta(key, null)));
}

// التحديث الخلفي بعد الفتح الفوري وعند عودة الاتصال: تحقق اتصال فعلي،
// تحقق جلسة وتجديدها، ثم مزامنة الطابور وجلب كامل، وكل ذلك بمؤشر
// صغير بجانب كبسولة الاتصال وبلا حجب الشاشة أو لمس ما يحرره المستخدم.
async function backgroundRefresh({ skipProbe = false } = {}) {
  if (!user || backgroundRefreshing) return;
  backgroundRefreshing = true;
  renderSyncBar();
  try {
    const reachable = skipProbe
      ? isOnline()
      : await verifyConnectivity({ force: true, syncAfter: false });
    if (!reachable) {
      if (pendingCount()) {
        setStatus('لا يوجد اتصال إنترنت حقيقي، عملياتك محفوظة على الجهاز وستُزامن تلقائياً');
      }
      return;
    }
    const outcome = await validateSessionInBackground(reachable);
    if (outcome === 'dead') {
      // جلسة منتهية نهائياً: لا تبقى بيانات معروضة بلا جلسة صالحة.
      const uid = user?.id;
      await supabase.auth.signOut().catch(() => {});
      await clearLocalSnapshot(uid);
      showLogin();
      return;
    }
    if (outcome === 'valid') authenticated = true;
    await syncQueue(false, { skipProbe: true });
  } finally {
    backgroundRefreshing = false;
    renderSyncBar();
  }
}

// أحداث الهاتف إشارة لبدء التحقق الفوري فقط، وليست إثباتاً للاتصال.
function verifyNow() {
  retryDelay = 5000;
  if (connectivity !== 'online') setConnectivity('checking');
  verifyConnectivity({ force: true });
}
window.addEventListener('online', verifyNow);
window.addEventListener('offline', () => setConnectivity('offline'));
window.addEventListener('focus', verifyNow);
window.addEventListener('pageshow', verifyNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') verifyNow();
});
// تغير شبكة الهاتف نفسه (واي فاي/شريحة) يطلق تحققاً فورياً إن دعمته المتصفحات.
navigator.connection?.addEventListener?.('change', verifyNow);
// إعادة تحقق دورية لحظية الإحساس: كل ثانيتين عند الانقطاع أو الانتظار، وكل
// أربع ثوانٍ عند اتصال مستقر، بطلب صغير واحد إلى الخادم والتطبيق ظاهر فقط.
// هذا هو الطريق الأساسي لاكتشاف عودة الواي فاي عندما تبقى بيانات الشريحة
// مفعلة فلا يطلق الهاتف أي حدث عودة اتصال.
setInterval(() => {
  if (document.visibilityState !== 'visible' || !user) return;
  if (shouldProbeNow({
    now: Date.now(),
    lastCheckAt: lastConnectivityCheckAt,
    connectivity,
    pending: pendingCount(),
  })) verifyConnectivity();
}, 1000);

function totalsHtml(t) {
  return `<div class="totals">
    ${TYPES.map((ty) => {
      const pct = t.grand ? Math.round((t[ty.key] / t.grand) * 100) : 0;
      const val = fmt(t[ty.key]);
      const numClass = val.length >= 12 ? ' class="num-xlong"' : val.length >= 10 ? ' class="num-long"' : '';
      return `<div class="t"><span class="tname">${ICONS[ty.key]}${ty.name} <span class="pct">${pct}%</span></span><b${numClass}>${val}</b></div>`;
    }).join('')}
  </div>`;
}

function render() {
  // قسم مقفل لا يُدخل إليه من أي طريق: إن بقي العرض عليه رجعنا للرئيسية.
  if (view.name === 'section' && isSectionLocked(view.section)) {
    view = { name: 'home' };
  }
  const isHome = view.name === 'home';
  // حركة انتقال خفيفة عند تبديل القسم فقط، لا عند كل إعادة رسم للمزامنة.
  const viewKey = view.name + ':' + (view.section || view.spaceId || '');
  if (viewKey !== render.lastViewKey) {
    render.lastViewKey = viewKey;
    const contentEl = $('#content');
    contentEl.classList.remove('view-enter');
    void contentEl.offsetWidth;
    contentEl.classList.add('view-enter');
  }
  document.body.classList.toggle('home-fixed', isHome);
  $('#main-view').classList.toggle('home-view', isHome);
  $('#content').classList.toggle('home-content', isHome);
  if (isHome) renderHome();
  else if (view.name === 'measurements') renderMeasurements();
  else if (view.name === 'space') renderSpace(view.spaceId);
  else renderSection(view.section);
  renderBottomNav();
  renderSyncBar();
  // نافذة البحث الشامل إن كانت مفتوحة حدّث نتائجها بالقيم الأحدث
  // (تعديل أو حذف أو زوال علامة الانتظار) دون لمس حقل الكتابة وكلمته.
  if (document.getElementById('global-search-root')) renderGlobalSearchResults();
  // إن كانت نافذة التفاصيل مفتوحة بوضع العرض حدّثها بالقيم الأحدث
  // (مثل زوال علامة الانتظار بعد المزامنة) دون لمس وضع التعديل.
  if (modalState?.kind === 'details' && modalState.mode === 'view') {
    const fresh = expenses.find((e) => e.id === modalState.id);
    if (fresh) openDetails(fresh);
    else closeModal();
  }
  if (modalState?.kind === 'measurement-details' && modalState.mode === 'view') {
    const fresh = measurements.find((m) => m.id === modalState.id);
    if (fresh) openMeasurementDetails(fresh);
    else closeModal();
  }
}

function renderBottomNav() {
  const nav = $('#bottom-nav');
  if (!nav) return;
  // القسم المقفل يختفي تبويبه تماماً من الشريط السفلي فقط، ويرجع عند فتح القفل.
  const locks = effectiveLocks();
  const tabs = [
    { key: 'home', name: 'الرئيسية', icon: ICONS.home, active: view.name === 'home' },
    ...SECTIONS.filter((s) => !locks[s.key]).map((s) => ({
      key: s.key,
      name: s.name,
      icon: ICONS[s.key],
      active: view.name === 'section' && view.section === s.key,
    })),
    // الذرعات تبويب خامس بجانب التشطيب، وليست قابلة للقفل.
    {
      key: 'measurements',
      name: 'الذرعات',
      icon: ICONS.measurements,
      active: view.name === 'measurements' || view.name === 'space',
    },
  ];
  nav.style.gridTemplateColumns = `repeat(${tabs.length}, 1fr)`;
  nav.innerHTML = tabs.map((t) =>
    `<button type="button" class="nav-tab${t.active ? ' active' : ''}" data-nav-tab="${t.key}" aria-current="${t.active ? 'page' : 'false'}">
      <span class="nav-icon">${t.icon}</span>
      <span class="nav-label">${t.name}</span>
    </button>`).join('');
  nav.querySelectorAll('[data-nav-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      view = b.dataset.navTab === 'home'
        ? { name: 'home' }
        : b.dataset.navTab === 'measurements'
          ? { name: 'measurements' }
          : { name: 'section', section: b.dataset.navTab };
      filterType = 'all';
      searchText = '';
      formType = 'materials';
      setStatus('');
      render();
      window.scrollTo({ top: 0 });
    }));
}

function renderHome() {
  const all = totals(expenses);
  $('#content').innerHTML = `
    <section class="card grand">
      <div class="grand-head">
        <span class="grand-label">إجمالي مصاريف البناء — جميع الأقسام</span>
        <button class="pdf-btn" id="pdf-all" type="button">تقرير PDF شامل</button>
      </div>
      <div class="amount">${fmt(all.grand)} <small>دينار</small></div>
      <div class="count">${all.count} مصروف مسجل بكل الأقسام</div>
      ${totalsHtml(all)}
    </section>
    <div class="home-head">
      <h2>إحصائيات الأقسام</h2>
      <p>إجماليات كل قسم ونسبته من الكلي.</p>
    </div>
    ${SECTIONS.map((s) => {
      const list = expenses.filter((e) => e.section === s.key);
      const t = totals(list);
      const pct = all.grand ? Math.round((t.grand / all.grand) * 100) : 0;
      const locked = isSectionLocked(s.key);
      return `<article class="card section-card stat-card" aria-label="إحصائيات قسم ${s.name}${locked ? ' المغلق' : ''}">
        <div class="row">
          <span class="sec-icon">${ICONS[s.key]}</span>
          <span class="sec-titles"><span class="name">${s.name}${locked ? `<span class="locked-badge">${ICONS.lock}مغلق</span>` : ''}<span class="sec-count">${t.count} مصروف</span></span><span class="sub">${s.sub}</span></span>
          <span class="sec-sum"><span class="sum">${fmt(t.grand)}</span><small>دينار · ${pct}% من الكلي</small></span>
        </div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="breakdown">
          <span>مواد <b>${fmt(t.materials)}</b></span>
          <span>عمال <b>${fmt(t.labor)}</b></span>
          <span>آليات <b>${fmt(t.machinery)}</b></span>
          <span>أخرى <b>${fmt(t.other)}</b></span>
        </div>
      </article>`;
    }).join('')}`;
  $('#pdf-all').addEventListener('click', () => exportPdf('تقرير مصاريف بناء البيت الشامل', expenses));
}

function typeRowHtml(current, prefix) {
  return `<div class="type-row">${TYPES.map((t) =>
    `<button type="button" data-${prefix}-type="${t.key}" class="${t.key === current ? 'active' : ''}">${t.name}</button>`).join('')}</div>`;
}

function quickHtml(prefix) {
  return `<div class="quick">${QUICK.map((q) =>
    `<button type="button" data-${prefix}-quick="${q}">+${q >= 1000000 ? '1 مليون' : fmt(q / 1000) + ' ألف'}</button>`).join('')}</div>`;
}

function renderSection(section) {
  const list = expenses.filter((e) => e.section === section);
  const t = totals(list);
  const shown = list.filter((e) =>
    (filterType === 'all' || e.type === filterType) &&
    (!searchText || (e.description + ' ' + (e.note || '')).includes(searchText)));

  $('#content').innerHTML = `
    <div class="back-row">
      <h2>قسم ${sectionName(section)}</h2>
    </div>
    <section class="card">
      <div class="sec-total-head">
        <h2>إجماليات ${sectionName(section)}: ${fmt(t.grand)} دينار</h2>
        <button class="pdf-btn" id="pdf-section" type="button">تقرير PDF</button>
      </div>
      ${totalsHtml(t)}
      <button class="add-btn" id="open-add" type="button">+ تسجيل مصروف جديد</button>
    </section>
    <section class="list-wrap">
      <div class="list-head">
        <h2>المصاريف المسجلة</h2>
        <span class="list-count">${shown.length} مصروف</span>
      </div>
      <div class="toolbar">
        <input id="search" type="search" placeholder="بحث بالوصف أو الملاحظة" value="${esc(searchText)}">
        <select id="filter">
          <option value="all" ${filterType === 'all' ? 'selected' : ''}>كل الأنواع</option>
          ${TYPES.map((ty) => `<option value="${ty.key}" ${filterType === ty.key ? 'selected' : ''}>${ty.name}</option>`).join('')}
        </select>
      </div>
      ${shown.length ? shown.map(expenseHtml).join('') : '<div class="empty card">لا توجد مصاريف مطابقة</div>'}
    </section>`;

  $('#pdf-section').addEventListener('click', () => exportPdf(`تقرير قسم ${sectionName(section)}`, shown));
  $('#open-add').addEventListener('click', () => openAddModal(section));
  $('#search').addEventListener('input', (e) => { searchText = e.target.value.trim(); const pos = e.target.selectionStart; renderSection(section); const s = $('#search'); s.focus(); s.setSelectionRange(pos, pos); });
  $('#filter').addEventListener('change', (e) => { filterType = e.target.value; renderSection(section); });
  bindExpenseButtons();
}

function suggestionsFor(type) {
  return [...new Set([...(SUGGESTIONS[type] || []), ...expenses.filter((e) => e.type === type).map((e) => e.description)])];
}

function openAddModal(section) {
  formType = 'materials';
  openModal(`
    <h2>تسجيل مصروف جديد</h2>
    <form id="add-form">
      ${typeRowHtml(formType, 'form')}
      <label>المبلغ (دينار)
        <span class="voice-field"><input id="f-amount" type="text" inputmode="decimal" autocomplete="off" required placeholder="0">${micBtnHtml('f-amount', 'amount', 'للمبلغ')}</span>
      </label>
      ${quickHtml('form')}
      <label>الوصف
        <span class="voice-field"><input id="f-desc" list="desc-suggestions" required placeholder="مثال: بلوك 2000 بلوكة">${micBtnHtml('f-desc', 'text', 'للوصف')}</span>
        <datalist id="desc-suggestions">${suggestionsFor(formType).map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
      </label>
      <div class="two">
        <label>التاريخ<input id="f-date" type="date" lang="en-GB" value="${today()}" required></label>
        <label>ملاحظة<span class="voice-field"><input id="f-note" placeholder="اختيارية">${micBtnHtml('f-note', 'text', 'للملاحظة')}</span></label>
      </div>
      <p class="voice-status" id="f-voice-status" role="status"></p>
      <p class="muted" id="f-invoice-name"></p>
      <p class="error" id="add-error" role="alert"></p>
      <div class="actions">
        <button type="button" id="add-cancel">إلغاء</button>
        <label class="file-btn">فاتورة<input id="f-invoice" type="file" accept="image/*,application/pdf"></label>
        <button class="primary" type="submit" id="add-btn">تسجيل المصروف</button>
      </div>
    </form>`);
  document.querySelectorAll('[data-form-type]').forEach((b) =>
    b.addEventListener('click', () => {
      formType = b.dataset.formType;
      document.querySelectorAll('[data-form-type]').forEach((x) => x.classList.toggle('active', x === b));
      $('#desc-suggestions').innerHTML = suggestionsFor(formType).map((s) => `<option value="${esc(s)}">`).join('');
    }));
  document.querySelectorAll('[data-form-quick]').forEach((b) =>
    b.addEventListener('click', () => { const input = $('#f-amount'); input.value = formatAmountInput((parseAmountInput(input.value) || 0) + Number(b.dataset.formQuick)); input.focus(); }));
  $('#f-invoice').addEventListener('change', (e) => {
    $('#f-invoice-name').textContent = e.target.files[0] ? `الفاتورة: ${e.target.files[0].name}` : '';
  });
  $('#add-cancel').addEventListener('click', closeModal);
  bindAmountInput($('#f-amount'));
  bindVoiceButtons('f-voice-status');
  $('#add-form').addEventListener('submit', (e) => { e.preventDefault(); addExpense(section); });
  $('#f-amount').focus();
}

function expenseHtml(e, { showSection = false } = {}) {
  const locked = showSection && isSectionLocked(e.section);
  return `<article class="expense type-${esc(e.type)}" role="button" tabindex="0" data-open="${e.id}" aria-label="تفاصيل مصروف ${esc(e.description)}">
    <span class="exp-icon">${ICONS[e.type] || ''}</span>
    <div class="exp-main">
      <div class="desc-row">
        <span class="desc">${esc(e.description)}</span>
        <span class="type-chip">${typeName(e.type)}</span>
        ${showSection ? `<span class="section-chip">قسم ${sectionName(e.section)}</span>` : ''}
        ${locked ? `<span class="locked-badge">${ICONS.lock}مغلق</span>` : ''}
        ${e._pending ? '<span class="pending-badge">بانتظار المزامنة</span>' : ''}
      </div>
      <div class="meta">${esc(e.expense_date)}${e.note ? ' · ' + esc(e.note) : ''}${e.invoice_path ? ' · توجد فاتورة' : ''}</div>
    </div>
    <div class="amt">${fmt(e.amount)}<small>دينار</small></div>
  </article>`;
}

function bindExpenseButtons() {
  const byId = (id) => expenses.find((e) => e.id === id);
  document.querySelectorAll('[data-open]').forEach((card) => {
    card.addEventListener('click', () => openDetails(byId(card.dataset.open)));
    card.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDetails(byId(card.dataset.open)); }
    });
  });
}

// البحث الشامل من الرئيسية: نافذة فوق الإحصائيات تبحث في الوصف والملاحظة
// عبر الأقسام الثلاثة كلها بما فيها المقفل، على المصاريف المحفوظة على
// الجهاز والمدمجة مع المعلقة في الطابور، فتعمل دون إنترنت أيضاً. النتائج
// فورية مع عددها ومجموعها لاختصار الحسابات، والضغط على نتيجة يفتح تفاصيلها
// فوق نافذة البحث، فإغلاق التفاصيل يرجع للنتائج بكلمتها كما هي.
function openGlobalSearch() {
  if (document.getElementById('global-search-root')) {
    document.getElementById('global-search-input')?.focus();
    return;
  }
  const root = document.createElement('div');
  root.id = 'global-search-root';
  root.innerHTML = `<div class="search-back" id="global-search-back">
    <div class="search-modal" role="dialog" aria-modal="true" aria-label="بحث شامل في كل المصاريف">
      <div class="search-head">
        <h2>بحث شامل</h2>
        <button type="button" class="detail-close" id="global-search-close" aria-label="إغلاق البحث">×</button>
      </div>
      <span class="search-field">
        <span class="search-field-icon">${ICONS.search}</span>
        <input id="global-search-input" type="search" placeholder="ابحث في كل المصاريف…" autocomplete="off">
      </span>
      <p class="search-summary" id="global-search-summary" role="status"></p>
      <div class="search-results" id="global-search-results"></div>
    </div>
  </div>`;
  document.body.appendChild(root);
  const input = root.querySelector('#global-search-input');
  input.addEventListener('input', renderGlobalSearchResults);
  root.querySelector('#global-search-close').addEventListener('click', closeGlobalSearch);
  root.querySelector('#global-search-back').addEventListener('click', (ev) => {
    if (ev.target.id === 'global-search-back') closeGlobalSearch();
  });
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeGlobalSearch();
  });
  renderGlobalSearchResults();
  input.focus();
}

function closeGlobalSearch() {
  document.getElementById('global-search-root')?.remove();
  $('#global-search-btn')?.focus();
}

function renderGlobalSearchResults() {
  const input = document.getElementById('global-search-input');
  const summary = document.getElementById('global-search-summary');
  const box = document.getElementById('global-search-results');
  if (!input || !summary || !box) return;
  const query = input.value.trim();
  if (!query) {
    summary.textContent = 'اكتب كلمة وستظهر كل المصاريف التي فيها من جميع الأقسام، مع عددها ومجموعها.';
    box.innerHTML = `<div class="search-examples">${['رمل', 'بلوك', 'حادلة', 'اسمنت', 'حصو'].map((w) =>
      `<button type="button" class="search-example" data-search-example="${w}">${w}</button>`).join('')}</div>`;
    box.querySelectorAll('[data-search-example]').forEach((b) =>
      b.addEventListener('click', () => {
        input.value = b.dataset.searchExample;
        renderGlobalSearchResults();
        input.focus();
      }));
    return;
  }
  const { results, count, total } = searchExpenses(expenses, query);
  if (!count) {
    summary.textContent = '';
    box.innerHTML = `<div class="empty card">لا توجد مصاريف فيها «${esc(query)}» في أي قسم. جرّب كلمة أخرى.</div>`;
    return;
  }
  const countText = count === 1 ? 'مصروف واحد' : count === 2 ? 'مصروفان'
    : count <= 10 ? `${count} مصاريف` : `${count} مصروفاً`;
  summary.innerHTML = `وجدت ${countText}، مجموعها <b>${fmt(total)} دينار</b>`;
  box.innerHTML = results.map((e) => expenseHtml(e, { showSection: true })).join('');
  box.querySelectorAll('[data-open]').forEach((card) => {
    const open = () => openDetails(expenses.find((e) => e.id === card.dataset.open));
    card.addEventListener('click', open);
    card.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); }
    });
  });
}

// نافذة تفاصيل المصروف: وضع عرض جامد لا يُعدَّل، وأزراره في الأسفل،
// وزر التعديل يحوّل النافذة نفسها إلى وضع تحرير يظهر فيه زر الحفظ.
function openDetails(e) {
  if (!e) return;
  modalState = { kind: 'details', id: e.id, mode: 'view' };
  // مصروف في قسم مقفل (يُفتح من البحث الشامل) للاطلاع فقط: لا تعديل
  // ولا حذف ولا فاتورة جديدة حتى يُفتح قفل قسمه من الرئيسية.
  const locked = isSectionLocked(e.section);
  const row = (label, value) => `<div class="detail-row"><span class="detail-label">${label}</span><span class="detail-value">${value}</span></div>`;
  openModal(`
    <div class="detail-head">
      <span class="exp-icon type-${esc(e.type)}">${ICONS[e.type] || ''}</span>
      <div class="detail-titles">
        <h2>تفاصيل المصروف</h2>
        <div class="detail-sub"><span class="type-chip type-${esc(e.type)}">${typeName(e.type)}</span><span>${esc(e.expense_date)}</span>${e._pending ? '<span class="pending-badge">بانتظار المزامنة</span>' : ''}</div>
      </div>
      <button type="button" class="detail-close" id="dt-close" aria-label="إغلاق">×</button>
    </div>
    <div class="detail-amount">
      <span class="detail-amount-label">المبلغ الإجمالي</span>
      <span class="detail-amount-value">${fmt(e.amount)} <small>دينار</small></span>
    </div>
    <div class="detail-rows">
      ${row('الوصف', esc(e.description))}
      ${row('النوع', typeName(e.type))}
      ${row('القسم', sectionName(e.section) + (locked ? ' (مغلق)' : ''))}
      ${row('التاريخ', esc(e.expense_date))}
      ${row('الملاحظة', e.note ? esc(e.note) : '—')}
      ${row('الفاتورة', e.invoice_path ? (e._pendingFile ? 'مرفقة على الجهاز بانتظار الرفع' : 'مرفقة') : 'لا توجد فاتورة')}
      ${row('المزامنة', e._pending ? 'بانتظار المزامنة' : 'مثبت في قاعدة البيانات')}
    </div>
    ${locked ? `<p class="muted detail-locked-note">قسم ${sectionName(e.section)} مغلق، فهذا المصروف للاطلاع فقط. افتح قفل القسم من زر قفل الأقسام في الرئيسية إن أردت تعديله.</p>` : ''}
    <div class="detail-actions">
      ${locked ? '' : `<button type="button" class="primary" id="dt-edit">تعديل</button>
      <button type="button" class="detail-delete" id="dt-delete">حذف</button>`}
      ${e.invoice_path ? `<button type="button" id="dt-view-invoice">عرض الفاتورة</button>
      <button type="button" id="dt-download-invoice">تنزيل الفاتورة</button>
      ${locked ? '' : `<button type="button" id="dt-replace-invoice">استبدال الفاتورة</button>
      <button type="button" id="dt-delete-invoice">حذف الفاتورة</button>`}`
      : (locked ? '' : '<button type="button" id="dt-attach-invoice">إرفاق فاتورة</button>')}
      <button type="button" id="dt-cancel">إلغاء</button>
    </div>`, true);
  const fresh = () => expenses.find((x) => x.id === e.id) || e;
  $('#dt-close').addEventListener('click', closeModal);
  $('#dt-cancel').addEventListener('click', closeModal);
  $('#dt-edit')?.addEventListener('click', () => openEdit(fresh()));
  $('#dt-delete')?.addEventListener('click', () => confirmDelete(fresh()));
  $('#dt-attach-invoice')?.addEventListener('click', () => attachInvoice(fresh()));
  $('#dt-replace-invoice')?.addEventListener('click', () => attachInvoice(fresh()));
  $('#dt-view-invoice')?.addEventListener('click', () => openInvoice(fresh(), false));
  $('#dt-download-invoice')?.addEventListener('click', () => openInvoice(fresh(), true));
  $('#dt-delete-invoice')?.addEventListener('click', () => confirmDeleteInvoice(fresh()));
}

function attachInvoice(e) {
  if (!e) return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*,application/pdf';
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const meta = invoiceMeta(file);
      await enqueue(newOp('update', e.id, {}, meta), file);
      setStatus(isOnline() ? 'جارٍ إرفاق الفاتورة ومزامنتها' : 'حُفظت الفاتورة على الجهاز وستُرفع عند عودة الإنترنت');
    } catch (err) { setStatus('تعذر إرفاق الفاتورة: ' + err.message, true); }
  });
  input.click();
}


// تنبيه الاشتباه بخطأ النوع فقط: لا يظهر في الحالات الطبيعية أو الغامضة،
// ويُعرض فوق نافذة التسجيل نفسها حتى تبقى البيانات والفاتورة كما هي.
function showTypeWarning({ amount, description, note, section, chosen, suggested, onSwitch, onKeep }) {
  document.querySelector('.warn-back')?.remove();
  const back = document.createElement('div');
  back.className = 'warn-back';
  back.innerHTML = `<div class="warn-modal" role="alertdialog" aria-modal="true" aria-label="تنبيه اشتباه بخطأ النوع">
    <div class="warn-head"><span class="exp-icon warn-icon">${ICONS.warning}</span>
      <div><h2 class="warn-title">انتبه يا هشام!</h2>
      <p>الوصف يشبه <b class="warn-suggested">${typeName(suggested)}</b> وأنت مختار <b class="warn-chosen">${typeName(chosen)}</b>، هل هذا مقصود؟</p></div>
    </div>
    <div class="detail-rows">
      <div class="detail-row"><span class="detail-label">الوصف</span><span class="detail-value">${esc(description)}</span></div>
      ${note ? `<div class="detail-row"><span class="detail-label">الملاحظة</span><span class="detail-value">${esc(note)}</span></div>` : ''}
      <div class="detail-row"><span class="detail-label">المبلغ</span><span class="detail-value">${fmt(amount)} دينار</span></div>
      <div class="detail-row"><span class="detail-label">القسم</span><span class="detail-value">${sectionName(section)}</span></div>
      <div class="detail-row"><span class="detail-label">النوع المختار</span><span class="detail-value warn-chosen">${typeName(chosen)}</span></div>
    </div>
    <div class="warn-actions">
      <button type="button" class="primary warn-switch" id="warn-switch">بدّل إلى ${typeName(suggested)} واحفظ</button>
      <button type="button" id="warn-keep">احفظ كما هو على ${typeName(chosen)}</button>
      <button type="button" id="warn-back-btn">رجوع للتعديل</button>
    </div>
  </div>`;
  document.body.appendChild(back);
  const close = () => back.remove();
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  back.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  back.querySelector('#warn-back-btn').addEventListener('click', close);
  back.querySelector('#warn-switch').addEventListener('click', () => { close(); onSwitch(); });
  back.querySelector('#warn-keep').addEventListener('click', () => { close(); onKeep(); });
  back.querySelector('#warn-switch').focus();
}

async function addExpense(section, typeOverride = null, skipTypeCheck = false) {
  const btn = $('#add-btn');
  btn.disabled = true;
  try {
    const id = crypto.randomUUID();
    const payload = {
      id,
      user_id: user.id,
      section,
      type: typeOverride || formType,
      amount: parseAmountInput($('#f-amount').value),
      description: $('#f-desc').value.trim(),
      expense_date: $('#f-date').value,
      note: $('#f-note').value.trim(),
      invoice_path: null,
      created_at: new Date().toISOString(),
    };
    if (!(payload.amount > 0) || !payload.description) throw new Error('أدخل مبلغاً ووصفاً صحيحين');
    if (!skipTypeCheck) {
      const suspect = suggestType(payload.description, payload.note, payload.type);
      if (suspect) {
        btn.disabled = false;
        showTypeWarning({
          amount: payload.amount, description: payload.description, note: payload.note,
          section, chosen: payload.type, suggested: suspect.suggested,
          onSwitch: () => addExpense(section, suspect.suggested, true),
          onKeep: () => addExpense(section, payload.type, true),
        });
        return;
      }
    }
    const file = $('#f-invoice').files[0] || null;
    const meta = invoiceMeta(file);
    await enqueue(newOp('insert', id, payload, meta), file);
    closeModal();
    setStatus(isOnline()
      ? 'تم تسجيل المصروف وجارٍ تثبيته في قاعدة البيانات'
      : 'تم تسجيل المصروف على الجهاز، وسيُثبت في قاعدة البيانات عند عودة الإنترنت');
  } catch (err) {
    const errEl = $('#add-error');
    if (errEl) errEl.textContent = 'تعذر التسجيل: ' + err.message;
    setStatus('تعذر التسجيل: ' + err.message, true);
    btn.disabled = false;
  }
}

function openModal(html, keepState = false) {
  if (!keepState) modalState = null;
  // حركة الفتح عند أول ظهور فقط، لا عند تحديث نافذة مفتوحة بعد مزامنة.
  const wasOpen = $('#modal-root').innerHTML.trim() !== '';
  $('#modal-root').innerHTML = `<div class="modal-back" id="modal-back"><div class="modal${wasOpen ? '' : ' modal-enter'}" role="dialog" aria-modal="true">${html}</div></div>`;
  $('#modal-back').addEventListener('click', (e) => { if (e.target.id === 'modal-back') closeModal(); });
  $('#modal-back').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
}
function closeModal() { stopVoice(); modalState = null; $('#modal-root').innerHTML = ''; }

function openEdit(e) {
  if (!e) return;
  editType = e.type;
  modalState = { kind: 'details', id: e.id, mode: 'edit' };
  openModal(`
    <h2>تعديل المصروف</h2>
    <form id="edit-form">
      <label>القسم
        <select id="e-section">${SECTIONS.map((s) => {
          const lockedElsewhere = isSectionLocked(s.key) && s.key !== e.section;
          return `<option value="${s.key}" ${s.key === e.section ? 'selected' : ''} ${lockedElsewhere ? 'disabled' : ''}>${s.name}${lockedElsewhere ? ' (مغلق)' : ''}</option>`;
        }).join('')}</select>
      </label>
      ${typeRowHtml(editType, 'edit')}
      <label>المبلغ (دينار)<span class="voice-field"><input id="e-amount" type="text" inputmode="decimal" autocomplete="off" value="${formatAmountInput(e.amount)}" required>${micBtnHtml('e-amount', 'amount', 'للمبلغ')}</span></label>
      ${quickHtml('edit')}
      <label>الوصف<span class="voice-field"><input id="e-desc" value="${esc(e.description)}" required>${micBtnHtml('e-desc', 'text', 'للوصف')}</span></label>
      <div class="two">
        <label>التاريخ<input id="e-date" type="date" lang="en-GB" value="${esc(e.expense_date)}" required></label>
        <label>ملاحظة<span class="voice-field"><input id="e-note" value="${esc(e.note || '')}">${micBtnHtml('e-note', 'text', 'للملاحظة')}</span></label>
      </div>
      <p class="voice-status" id="e-voice-status" role="status"></p>
      <label>${e.invoice_path ? 'استبدال الفاتورة' : 'إرفاق فاتورة'}
        <input id="e-invoice" type="file" accept="image/*,application/pdf">
      </label>
      <p class="error" id="edit-error" role="alert"></p>
      <div class="actions">
        <button type="button" id="e-cancel">إلغاء</button>
        <button class="primary" type="submit" id="e-save">حفظ</button>
      </div>
    </form>`, true);
  document.querySelectorAll('[data-edit-type]').forEach((b) =>
    b.addEventListener('click', () => { editType = b.dataset.editType; document.querySelectorAll('[data-edit-type]').forEach((x) => x.classList.toggle('active', x === b)); }));
  document.querySelectorAll('[data-edit-quick]').forEach((b) =>
    b.addEventListener('click', () => { const input = $('#e-amount'); input.value = formatAmountInput((parseAmountInput(input.value) || 0) + Number(b.dataset.editQuick)); input.focus(); }));
  bindAmountInput($('#e-amount'));
  bindVoiceButtons('e-voice-status');
  $('#e-cancel').addEventListener('click', () => openDetails(expenses.find((x) => x.id === e.id) || e));
  const saveEdit = async (typeOverride = null, skipTypeCheck = false) => {
    const save = $('#e-save');
    save.disabled = true;
    try {
      const amount = parseAmountInput($('#e-amount').value);
      const description = $('#e-desc').value.trim();
      if (!(amount > 0) || !description) throw new Error('أدخل مبلغاً ووصفاً صحيحين');
      const chosenType = typeOverride || editType;
      if (!skipTypeCheck) {
        const suspect = suggestType(description, $('#e-note').value.trim(), chosenType);
        if (suspect) {
          save.disabled = false;
          showTypeWarning({
            amount, description, note: $('#e-note').value.trim(),
            section: $('#e-section').value, chosen: chosenType, suggested: suspect.suggested,
            onSwitch: () => saveEdit(suspect.suggested, true),
            onKeep: () => saveEdit(chosenType, true),
          });
          return;
        }
      }
      const file = $('#e-invoice').files[0] || null;
      const meta = invoiceMeta(file);
      const oldInvoicePath = file && e.invoice_path && e.invoice_path !== 'pending' ? e.invoice_path : null;
      await enqueue(newOp('update', e.id, {
        section: $('#e-section').value,
        type: chosenType,
        amount,
        description,
        expense_date: $('#e-date').value,
        note: $('#e-note').value.trim(),
      }, { ...meta, oldInvoicePath }), file);
      openDetails(expenses.find((x) => x.id === e.id) || e);
      setStatus(isOnline()
        ? 'تم حفظ التعديل وجارٍ مزامنته'
        : 'حُفظ التعديل على الجهاز وسيُزامن عند عودة الإنترنت');
    } catch (err) {
      const errEl = $('#edit-error');
      if (errEl) errEl.textContent = 'تعذر الحفظ: ' + err.message;
      setStatus('تعذر الحفظ: ' + err.message, true);
      save.disabled = false;
    }
  };
  $('#edit-form').addEventListener('submit', (ev) => { ev.preventDefault(); saveEdit(); });
}

function confirmDelete(e) {
  if (!e) return;
  openModal(`
    <h2>حذف المصروف نهائياً؟</h2>
    <p><b>${esc(e.description)}</b></p>
    <p class="muted">${fmt(e.amount)} دينار · ${typeName(e.type)} · قسم ${sectionName(e.section)} · ${esc(e.expense_date)}</p>
    <p>الحذف نهائي ولا يمكن التراجع عنه${e.invoice_path ? '، وستُحذف الفاتورة المرفقة أيضاً' : ''}.</p>
    <div class="actions">
      <button type="button" id="d-cancel">إلغاء</button>
      <button class="danger" type="button" id="d-confirm">إي، احذف نهائياً</button>
    </div>`);
  $('#d-cancel').addEventListener('click', () => openDetails(expenses.find((x) => x.id === e.id) || e));
  $('#d-confirm').addEventListener('click', async () => {
    try {
      const oldInvoicePath = e.invoice_path && e.invoice_path !== 'pending' ? e.invoice_path : null;
      await enqueue(newOp('delete', e.id, {}, { oldInvoicePath }));
      closeModal();
      setStatus(isOnline()
        ? 'تم حذف المصروف وجارٍ مزامنة الحذف'
        : 'حُذف المصروف على الجهاز وسيُزامن الحذف عند عودة الإنترنت');
    } catch (err) { setStatus('تعذر الحذف: ' + err.message, true); }
  });
}

function confirmDeleteInvoice(e) {
  if (!e?.invoice_path) return;
  openModal(`
    <h2>حذف الفاتورة نهائياً؟</h2>
    <p>ستُحذف فاتورة «${esc(e.description)}» فقط، ويبقى المصروف كما هو.</p>
    <div class="actions">
      <button type="button" id="di-cancel">إلغاء</button>
      <button class="danger" type="button" id="di-confirm">إي، احذف الفاتورة</button>
    </div>`);
  $('#di-cancel').addEventListener('click', () => openDetails(expenses.find((x) => x.id === e.id) || e));
  $('#di-confirm').addEventListener('click', async () => {
    try {
      const oldInvoicePath = e.invoice_path !== 'pending' ? e.invoice_path : null;
      await enqueue(newOp('update', e.id, { invoice_path: null }, { invoiceDelete: true, oldInvoicePath }));
      openDetails(expenses.find((x) => x.id === e.id) || e);
      setStatus(isOnline()
        ? 'تم حذف الفاتورة وجارٍ مزامنة الحذف'
        : 'حُذفت الفاتورة على الجهاز وسيُزامن الحذف عند عودة الإنترنت');
    } catch (err) { setStatus('تعذر حذف الفاتورة: ' + err.message, true); }
  });
}

async function openInvoice(e, download) {
  if (!e?.invoice_path) return;
  if (e._pendingFile) {
    const op = myOps().find((o) => o.expenseId === e.id && o.fileId);
    const stored = op ? await getFile(op.fileId) : null;
    if (!stored?.blob) { setStatus('ملف الفاتورة المحفوظ على الجهاز غير موجود', true); return; }
    const url = URL.createObjectURL(stored.blob);
    if (download) {
      const a = document.createElement('a');
      a.href = url;
      a.download = stored.name || 'invoice';
      a.click();
    } else {
      window.open(url, '_blank', 'noopener');
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  if (!isOnline()) { setStatus('الفاتورة على الخادم وتحتاج إنترنت لفتحها', true); return; }
  const options = download ? { download: true } : undefined;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(e.invoice_path, 120, options);
  if (error) {
    markNetworkFailure(error);
    setStatus('تعذر فتح الفاتورة: ' + error.message, true);
    return;
  }
  setConnectivity('online');
  window.open(data.signedUrl, '_blank', 'noopener');
}

// ===== قسم الذرعات =====
// أماكن معزولة وداخل كل مكان ذرعاته، بمجاميع كل نوع عمل في البيت كله
// لشراء المادة مرة واحدة. الكلفة التقديرية للاطلاع فقط ولا تنضاف
// للمصاريف ولا تمس إجمالياتها أبداً.

const spaceMeasurements = (spaceId) => measurements.filter((m) => m.space_id === spaceId);
const spaceById = (id) => spaces.find((s) => s.id === id);

function spaceDimsText(space) {
  if (space.length_m && space.width_m) return `${fmtDim(space.length_m)} × ${fmtDim(space.width_m)} م`;
  if (space.length_m) return `طول ${fmtDim(space.length_m)} م`;
  if (space.width_m) return `عرض ${fmtDim(space.width_m)} م`;
  return 'بلا أبعاد مثبتة';
}

function renderMeasurements() {
  const byType = totalsByWorkType(measurements, typePrices);
  $('#content').innerHTML = `
    <div class="back-row"><h2>الذرعات</h2></div>
    <section class="card">
      <div class="sec-total-head">
        <h2>مجموع كل نوع في البيت كله</h2>
        <button class="pdf-btn" id="pdf-measurements" type="button">تقرير PDF</button>
      </div>
      ${byType.length ? `<div class="measure-type-totals">${byType.map((t) => {
        const pricePending = myOps().some((o) =>
          (o.kind === 'type-price-set' || o.kind === 'type-price-delete')
          && o.payload?.work_type === t.key);
        return `
        <div class="measure-type-row measure-type-total">
          <div class="measure-type-line">
            <span class="measure-type-name">${esc(t.name)}</span>
            <span class="measure-type-nums"><b>${fmtArea(t.purchase)} <span class="measure-unit">م2</span></b></span>
          </div>
          <div class="measure-type-line measure-type-cost-line">
            <span class="type-price-wrap">
              <button type="button" class="type-price-btn" data-type-price="${esc(t.key)}">${t.generalPrice !== null
                ? `سعر المتر ${fmt(t.generalPrice)} دينار`
                : 'حدد سعر المتر'}</button>
              ${pricePending ? '<span class="pending-badge">بانتظار المزامنة</span>' : ''}
            </span>
            <span class="measure-type-cost">التكلفة <b>${t.pricedCount ? `${fmt(t.cost)} دينار` : '—'}</b>${t.unpricedCount && t.pricedCount
              ? ' <span class="price-warn">بعض الذرعات بلا سعر</span>'
              : (t.unpricedCount ? ' <span class="price-warn">بلا سعر</span>' : '')}</span>
          </div>
        </div>`;
      }).join('')}</div>`
      : '<p class="muted">لا ذرعات بعد. افتح أي مكان وثبّت ذرعاته، وستظهر هنا مجاميع كل نوع في البيت كله.</p>'}
      <button class="add-btn" id="open-add-space" type="button">+ مكان جديد</button>
    </section>
    <section class="list-wrap">
      <div class="list-head"><h2>الأماكن</h2><span class="list-count">${spaces.length} مكان</span></div>
      ${spaces.length ? spaces.map((space) => {
        const surfaces = surfaceTotals(spaceMeasurements(space.id));
        return `<article class="expense measure-space" role="button" tabindex="0" data-open-space="${space.id}" aria-label="ذرعات ${esc(space.name)}">
          <span class="exp-icon">${ICONS.measurements}</span>
          <div class="exp-main">
            <div class="desc-row">
              <span class="desc">${esc(space.name)}</span>
              ${space._pending ? '<span class="pending-badge">بانتظار المزامنة</span>' : ''}
            </div>
            ${surfaces.length ? `<div class="measure-surface-row">${['wall', 'other', 'floor'].map((key) => {
              const s = surfaces.find((x) => x.key === key);
              return s
                ? `<span class="measure-surface-item is-${key}"><span>${s.name}</span><b dir="ltr">${fmtArea(s.purchase)} <span class="measure-unit">م2</span></b></span>`
                : `<span class="measure-surface-item is-${key} is-empty" aria-hidden="true"></span>`;
            }).join('')}
            </div>` : '<div class="meta">لا ذرعات بعد</div>'}
          </div>
        </article>`;
      }).join('') : '<div class="empty card">لا أماكن بعد</div>'}
    </section>`;
  $('#pdf-measurements').addEventListener('click', () => exportMeasurementsPdf());
  $('#open-add-space').addEventListener('click', () => openSpaceModal());
  document.querySelectorAll('[data-type-price]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const row = byType.find((t) => t.key === btn.dataset.typePrice);
      if (row) openTypePriceModal(row);
    });
  });
  document.querySelectorAll('[data-open-space]').forEach((card) => {
    const open = () => {
      view = { name: 'space', spaceId: card.dataset.openSpace };
      setStatus('');
      render();
      window.scrollTo({ top: 0 });
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); }
    });
  });
}

// نافذة السعر العام لنوع عمل واحد: يُكتب مرة من الخارج فيشمل كل ذرعات
// النوع في كل الأماكن، إلا ذرعة لها سعر خاص بها من داخل مكانها.
function openTypePriceModal(row) {
  const current = typePrices.find((r) => r.work_type === row.key);
  const currentPrice = current ? Number(current.unit_price) : null;
  const wasOnServer = serverTypePrices.some((r) => r.work_type === row.key);
  openModal(`
    <h2>سعر متر ${esc(row.name)}</h2>
    <p class="muted">هذا السعر العام يشمل كل ذرعات ${esc(row.name)} في البيت كله،
      إلا ذرعة كتبت لها سعراً خاصاً من داخل مكانها فيبقى سعرها الخاص كما هو.</p>
    <form id="type-price-form">
      <label>سعر المتر (دينار)
        <span class="voice-field"><input id="tp-price" type="text" inputmode="decimal" autocomplete="off" placeholder="مثال: 15,000" value="${currentPrice !== null ? formatAmountInput(currentPrice) : ''}">${micBtnHtml('tp-price', 'amount', 'لسعر المتر')}</span>
      </label>
      <p class="voice-status" id="tp-voice-status" role="status"></p>
      <p class="error" id="tp-error" role="alert"></p>
      <div class="actions">
        <button type="button" id="tp-cancel">إلغاء</button>
        ${currentPrice !== null ? '<button type="button" class="detail-delete" id="tp-clear">مسح السعر العام</button>' : ''}
        <button class="primary" type="submit" id="tp-save">حفظ</button>
      </div>
    </form>`);
  bindAmountInput($('#tp-price'));
  bindVoiceButtons('tp-voice-status');
  $('#tp-cancel').addEventListener('click', closeModal);
  $('#tp-clear')?.addEventListener('click', async () => {
    try {
      await enqueue(newOp('type-price-delete', `type-price:${row.key}`,
        { work_type: row.key }, { wasOnServer }));
      closeModal();
      setStatus(isOnline()
        ? `مُسح السعر العام لـ${row.name} وجارٍ مزامنة المسح`
        : `مُسح السعر العام لـ${row.name} على الجهاز وسيُزامن عند عودة الإنترنت`);
    } catch (err) {
      $('#tp-error').textContent = 'تعذر المسح: ' + err.message;
    }
  });
  $('#type-price-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#tp-save');
    btn.disabled = true;
    try {
      const raw = $('#tp-price').value.trim();
      const price = raw ? parseAmountInput(raw) : NaN;
      if (!Number.isFinite(price) || price < 0) {
        throw new Error('اكتب سعر متر صحيحاً بالدينار، أو امسح السعر العام');
      }
      await enqueue(newOp('type-price-set', `type-price:${row.key}`,
        { work_type: row.key, unit_price: price }, { wasOnServer }));
      closeModal();
      setStatus(isOnline()
        ? `تم حفظ سعر متر ${row.name} العام وجارٍ تثبيته في قاعدة البيانات`
        : `حُفظ سعر متر ${row.name} العام على الجهاز وسيُزامن عند عودة الإنترنت`);
    } catch (err) {
      $('#tp-error').textContent = 'تعذر الحفظ: ' + err.message;
      btn.disabled = false;
    }
  });
  $('#tp-price').focus();
}

function measurementHtml(m) {
  const c = calcMeasurement(m, typePrices);
  const secondLabel = isWallType(m.work_type) ? 'ارتفاع' : 'عرض';
  return `<article class="expense measure-item" role="button" tabindex="0" data-open-measurement="${m.id}" aria-label="تفاصيل ذرعة ${esc(workTypeName(m))}">
    <span class="exp-icon">${ICONS.measurements}</span>
    <div class="exp-main">
      <div class="desc-row">
        <span class="desc">${esc(workTypeName(m))}</span>
        <span class="type-chip">${statusName(m.status)}</span>
        ${m._pending ? '<span class="pending-badge">بانتظار المزامنة</span>' : ''}
      </div>
      <div class="meta">طول ${fmtDim(m.length_m)} × ${secondLabel} ${fmtDim(m.width_m)} م${c.opening ? ` · خصم فتحة ${fmtArea(c.opening)} م2` : ''} · صافية ${fmtArea(c.net)} م2${Number(m.waste_percent) ? ` · زيادة ${fmtDim(m.waste_percent)}%` : ''}${c.cost !== null ? ` · كلفة ${fmt(c.cost)} دينار (${c.priceSource === 'special' ? 'بسعر خاص' : 'بالسعر العام'})` : ''}${m.note ? ' · ' + esc(m.note) : ''}</div>
    </div>
    <div class="amt">${fmtArea(c.purchase)}<small>م2 شراء</small></div>
  </article>`;
}

function renderSpace(spaceId) {
  const space = spaceById(spaceId);
  if (!space) {
    view = { name: 'measurements' };
    renderMeasurements();
    return;
  }
  const list = spaceMeasurements(space.id);
  const t = measurementTotals(list, typePrices);
  const byType = totalsByWorkType(list, typePrices);
  $('#content').innerHTML = `
    <div class="back-row">
      <button type="button" class="ghost" id="back-measurements">→ الذرعات</button>
      <h2>${esc(space.name)}</h2>
    </div>
    <section class="card">
      <div class="sec-total-head">
        <h2>${esc(space.name)}: ${spaceDimsText(space)}</h2>
        <button class="pdf-btn" id="pdf-space" type="button">تقرير PDF</button>
      </div>
      ${byType.length ? `<div class="measure-type-totals">${byType.map((row) => `
        <div class="measure-type-row">
          <span class="measure-type-name">${esc(row.name)} <span class="muted">(${row.count})</span></span>
          <span class="measure-type-nums">صافية <b>${fmtArea(row.net)} م2</b> · شراء <b>${fmtArea(row.purchase)} م2</b>${row.pricedCount ? ` · كلفة <b>${fmt(row.cost)} دينار</b>` : ''}${row.unpricedCount ? ` <span class="price-warn">${row.pricedCount ? 'بعض الذرعات بلا سعر' : 'بلا سعر'}</span>` : ''}</span>
        </div>`).join('')}</div>
      <p class="muted measure-grand">مجموع ${esc(space.name)}: صافية ${fmtArea(t.net)} م2 · كمية شراء ${fmtArea(t.purchase)} م2${t.pricedCount ? ` · كلفة تقديرية ${fmt(t.cost)} دينار` : ''}${t.unpricedCount ? ` <span class="price-warn">${t.pricedCount ? 'بعض الذرعات بلا سعر' : 'بلا سعر'}</span>` : ''}</p>`
      : '<p class="muted">لا ذرعات في هذا المكان بعد.</p>'}
      <div class="measure-space-actions">
        <button class="add-btn" id="open-add-measurement" type="button">+ ذرعة جديدة</button>
        <button type="button" class="ghost" id="edit-space">تعديل المكان</button>
        <button type="button" class="ghost measure-delete-space" id="delete-space">حذف المكان</button>
      </div>
    </section>
    <section class="list-wrap">
      <div class="list-head"><h2>ذرعات ${esc(space.name)}</h2><span class="list-count">${list.length} ذرعة</span></div>
      ${list.length ? list.map(measurementHtml).join('') : '<div class="empty card">لا ذرعات مسجلة هنا بعد</div>'}
    </section>`;
  $('#back-measurements').addEventListener('click', () => {
    view = { name: 'measurements' };
    setStatus('');
    render();
    window.scrollTo({ top: 0 });
  });
  $('#pdf-space').addEventListener('click', () => exportMeasurementsPdf(space));
  $('#open-add-measurement').addEventListener('click', () => openMeasurementModal(space));
  $('#edit-space').addEventListener('click', () => openSpaceModal(space));
  $('#delete-space').addEventListener('click', () => confirmDeleteSpace(space));
  document.querySelectorAll('[data-open-measurement]').forEach((card) => {
    const open = () => openMeasurementDetails(measurements.find((m) => m.id === card.dataset.openMeasurement));
    card.addEventListener('click', open);
    card.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); }
    });
  });
}

const parseDimInput = (value) => {
  const clean = normalizeAmountText(value).replace(/,/g, '').trim();
  return clean === '' || clean === '.' ? null : Number(clean);
};

function openSpaceModal(space = null) {
  const editing = Boolean(space);
  openModal(`
    <h2>${editing ? 'تعديل المكان' : 'مكان جديد'}</h2>
    <form id="space-form">
      <label>اسم المكان
        <span class="voice-field"><input id="sp-name" required placeholder="مثال: حمام" value="${esc(space?.name || '')}">${micBtnHtml('sp-name', 'text', 'لاسم المكان')}</span>
      </label>
      <div class="two">
        <label>الطول (متر)<input id="sp-length" type="text" inputmode="decimal" autocomplete="off" placeholder="اختياري" value="${space?.length_m ? fmtDim(space.length_m) : ''}"></label>
        <label>العرض (متر)<input id="sp-width" type="text" inputmode="decimal" autocomplete="off" placeholder="اختياري" value="${space?.width_m ? fmtDim(space.width_m) : ''}"></label>
      </div>
      <p class="muted">الأبعاد اختيارية، وتُملأ وحدها عند إضافة ذرعة جديدة في هذا المكان.</p>
      <p class="voice-status" id="sp-voice-status" role="status"></p>
      <p class="error" id="space-error" role="alert"></p>
      <div class="actions">
        <button type="button" id="space-cancel">إلغاء</button>
        <button class="primary" type="submit" id="space-save">${editing ? 'حفظ' : 'إضافة المكان'}</button>
      </div>
    </form>`);
  bindVoiceButtons('sp-voice-status');
  $('#space-cancel').addEventListener('click', closeModal);
  $('#space-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#space-save');
    btn.disabled = true;
    try {
      const input = {
        name: $('#sp-name').value.trim(),
        length_m: parseDimInput($('#sp-length').value),
        width_m: parseDimInput($('#sp-width').value),
      };
      const error = validateSpace(input);
      if (error) throw new Error(error);
      if (editing) {
        await enqueue(newOp('space-update', space.id, input));
      } else {
        const id = crypto.randomUUID();
        const sortOrder = spaces.reduce((max, s) => Math.max(max, Number(s.sort_order) || 0), -1) + 1;
        await enqueue(newOp('space-insert', id, {
          id, user_id: user.id, ...input, sort_order: sortOrder,
          created_at: new Date().toISOString(),
        }));
      }
      closeModal();
      setStatus(isOnline()
        ? 'تم حفظ المكان وجارٍ تثبيته في قاعدة البيانات'
        : 'حُفظ المكان على الجهاز وسيُزامن عند عودة الإنترنت');
    } catch (err) {
      $('#space-error').textContent = 'تعذر الحفظ: ' + err.message;
      btn.disabled = false;
    }
  });
  $('#sp-name').focus();
}

function confirmDeleteSpace(space) {
  const count = spaceMeasurements(space.id).length;
  openModal(`
    <h2>حذف مكان ${esc(space.name)} نهائياً؟</h2>
    <p>سيُحذف المكان${count ? ` وذرعاته الـ${count} كلها` : ''} نهائياً ولا يمكن التراجع.</p>
    <div class="actions">
      <button type="button" id="dsp-cancel">إلغاء</button>
      <button class="danger" type="button" id="dsp-confirm">إي، احذف نهائياً</button>
    </div>`);
  $('#dsp-cancel').addEventListener('click', closeModal);
  $('#dsp-confirm').addEventListener('click', async () => {
    try {
      await enqueue(newOp('space-delete', space.id, { space_id: space.id }));
      view = { name: 'measurements' };
      closeModal();
      render();
      setStatus(isOnline()
        ? 'تم حذف المكان وجارٍ مزامنة الحذف'
        : 'حُذف المكان على الجهاز وسيُزامن الحذف عند عودة الإنترنت');
    } catch (err) { setStatus('تعذر الحذف: ' + err.message, true); }
  });
}

// نموذج ذرعة جديدة أو تعديل ذرعة: نوع العمل والأبعاد وخصم الفتحة
// والزيادة وسعر المتر والحالة والملاحظة، مع حساب حي أثناء الكتابة.
function openMeasurementModal(space, existing = null) {
  const editing = Boolean(existing);
  const initialType = existing?.work_type || 'porcelain_floor';
  openModal(`
    <h2>${editing ? 'تعديل الذرعة' : `ذرعة جديدة في ${esc(space.name)}`}</h2>
    <form id="measurement-form">
      <label>نوع العمل
        <select id="m-type">${WORK_TYPES.map((t) =>
          `<option value="${t.key}" ${t.key === initialType ? 'selected' : ''}>${t.name}</option>`).join('')}</select>
      </label>
      <label id="m-custom-wrap" ${initialType === 'custom' ? '' : 'hidden'}>اسم النوع المخصص
        <span class="voice-field"><input id="m-custom" placeholder="مثال: كاشي عراقي" value="${esc(existing?.custom_type || '')}">${micBtnHtml('m-custom', 'text', 'لاسم النوع')}</span>
      </label>
      <div class="two">
        <label>الطول (متر)<input id="m-length" type="text" inputmode="decimal" autocomplete="off" required value="${existing ? fmtDim(existing.length_m) : (space.length_m ? fmtDim(space.length_m) : '')}"></label>
        <label><span id="m-width-label">${isWallType(initialType) ? 'الارتفاع' : 'العرض'} (متر)</span><input id="m-width" type="text" inputmode="decimal" autocomplete="off" required value="${existing ? fmtDim(existing.width_m) : (space.width_m ? fmtDim(space.width_m) : '')}"></label>
      </div>
      <div class="two">
        <label>خصم فتحة: طولها (متر)<input id="m-open-length" type="text" inputmode="decimal" autocomplete="off" placeholder="اختياري" value="${existing?.opening_length_m ? fmtDim(existing.opening_length_m) : ''}"></label>
        <label>خصم فتحة: عرضها (متر)<input id="m-open-width" type="text" inputmode="decimal" autocomplete="off" placeholder="اختياري" value="${existing?.opening_width_m ? fmtDim(existing.opening_width_m) : ''}"></label>
      </div>
      <div class="two">
        <label>زيادة هالك %<input id="m-waste" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${existing && Number(existing.waste_percent) ? fmtDim(existing.waste_percent) : ''}"></label>
        <label>سعر خاص لهذه الذرعة (دينار)<input id="m-price" type="text" inputmode="decimal" autocomplete="off" placeholder="اختياري" value="${existing?.unit_price ? formatAmountInput(existing.unit_price) : ''}">
          <span class="price-hint" id="m-price-hint"></span>
          <button type="button" class="ghost clear-special-btn" id="m-price-clear" hidden>رجوع للسعر العام</button>
        </label>
      </div>
      <label>الحالة
        <select id="m-status">${MEASUREMENT_STATUSES.map((s) =>
          `<option value="${s.key}" ${s.key === (existing?.status || 'planned') ? 'selected' : ''}>${s.name}</option>`).join('')}</select>
      </label>
      <label>ملاحظة
        <span class="voice-field"><input id="m-note" placeholder="اختيارية" value="${esc(existing?.note || '')}">${micBtnHtml('m-note', 'text', 'للملاحظة')}</span>
      </label>
      <p class="measure-preview" id="m-preview" role="status"></p>
      <p class="voice-status" id="m-voice-status" role="status"></p>
      <p class="error" id="measurement-error" role="alert"></p>
      <div class="actions">
        <button type="button" id="m-cancel">إلغاء</button>
        <button class="primary" type="submit" id="m-save">${editing ? 'حفظ' : 'تسجيل الذرعة'}</button>
      </div>
    </form>`, editing);

  const readInput = () => ({
    work_type: $('#m-type').value,
    custom_type: $('#m-type').value === 'custom' ? $('#m-custom').value.trim() : '',
    length_m: parseDimInput($('#m-length').value),
    width_m: parseDimInput($('#m-width').value),
    opening_length_m: parseDimInput($('#m-open-length').value),
    opening_width_m: parseDimInput($('#m-open-width').value),
    waste_percent: parseDimInput($('#m-waste').value) ?? 0,
    unit_price: $('#m-price').value.trim() ? parseAmountInput($('#m-price').value) : null,
    status: $('#m-status').value,
    note: $('#m-note').value.trim(),
  });
  const preview = () => {
    const input = readInput();
    const general = generalPriceFor(input, typePrices);
    const hint = $('#m-price-hint');
    if (hint) {
      hint.textContent = input.unit_price !== null && !Number.isNaN(input.unit_price)
        ? 'سعر خاص بهذه الذرعة فقط'
        : (general !== null
          ? `فارغ = بالسعر العام ${fmt(general)} دينار`
          : 'فارغ = بلا سعر، أو حدد السعر العام من بطاقة مجاميع الأنواع');
    }
    const clearBtn = $('#m-price-clear');
    if (clearBtn) clearBtn.hidden = !$('#m-price').value.trim();
    const error = validateMeasurement(input);
    const box = $('#m-preview');
    if (error) { box.textContent = ''; return; }
    const c = calcMeasurement(input, typePrices);
    box.innerHTML = `المساحة <b>${fmtArea(c.area)} م2</b>${c.opening ? ` − خصم <b>${fmtArea(c.opening)} م2</b>` : ''} = صافية <b>${fmtArea(c.net)} م2</b> · كمية الشراء <b>${fmtArea(c.purchase)} م2</b>${c.cost !== null ? ` · كلفة تقديرية <b>${fmt(c.cost)} دينار</b> (${c.priceSource === 'special' ? 'بسعر خاص' : 'بالسعر العام'})` : ''}`;
  };
  $('#m-type').addEventListener('change', () => {
    const type = $('#m-type').value;
    $('#m-custom-wrap').hidden = type !== 'custom';
    $('#m-width-label').textContent = `${isWallType(type) ? 'الارتفاع' : 'العرض'} (متر)`;
    preview();
  });
  ['m-custom', 'm-length', 'm-width', 'm-open-length', 'm-open-width', 'm-waste', 'm-price']
    .forEach((id) => document.getElementById(id).addEventListener('input', preview));
  bindAmountInput($('#m-price'));
  bindVoiceButtons('m-voice-status');
  $('#m-price-clear').addEventListener('click', () => {
    $('#m-price').value = '';
    preview();
    $('#m-price').focus();
  });
  preview();
  $('#m-cancel').addEventListener('click', () => {
    if (editing) openMeasurementDetails(measurements.find((m) => m.id === existing.id) || existing);
    else closeModal();
  });
  $('#measurement-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#m-save');
    btn.disabled = true;
    try {
      const input = readInput();
      const error = validateMeasurement(input);
      if (error) throw new Error(error);
      if (editing) {
        await enqueue(newOp('measurement-update', existing.id, { ...input, space_id: existing.space_id }));
        openMeasurementDetails(measurements.find((m) => m.id === existing.id) || existing);
      } else {
        const id = crypto.randomUUID();
        await enqueue(newOp('measurement-insert', id, {
          id, user_id: user.id, space_id: space.id, ...input,
          created_at: new Date().toISOString(),
        }));
        closeModal();
      }
      setStatus(isOnline()
        ? 'تم حفظ الذرعة وجارٍ تثبيتها في قاعدة البيانات'
        : 'حُفظت الذرعة على الجهاز وستُزامن عند عودة الإنترنت');
    } catch (err) {
      $('#measurement-error').textContent = 'تعذر الحفظ: ' + err.message;
      btn.disabled = false;
    }
  });
  $('#m-length').focus();
}

// نافذة تفاصيل الذرعة: وضع عرض جامد ثم تعديل وحذف، مثل تفاصيل المصروف.
function openMeasurementDetails(m) {
  if (!m) return;
  modalState = { kind: 'measurement-details', id: m.id, mode: 'view' };
  const space = spaceById(m.space_id);
  const c = calcMeasurement(m, typePrices);
  const secondLabel = isWallType(m.work_type) ? 'الارتفاع' : 'العرض';
  const row = (label, value) => `<div class="detail-row"><span class="detail-label">${label}</span><span class="detail-value">${value}</span></div>`;
  openModal(`
    <div class="detail-head">
      <span class="exp-icon">${ICONS.measurements}</span>
      <div class="detail-titles">
        <h2>تفاصيل الذرعة</h2>
        <div class="detail-sub"><span class="type-chip">${esc(workTypeName(m))}</span><span>${esc(space?.name || '')}</span><span>${statusName(m.status)}</span>${m._pending ? '<span class="pending-badge">بانتظار المزامنة</span>' : ''}</div>
      </div>
      <button type="button" class="detail-close" id="md-close" aria-label="إغلاق">×</button>
    </div>
    <div class="detail-amount">
      <span class="detail-amount-label">كمية الشراء</span>
      <span class="detail-amount-value">${fmtArea(c.purchase)} <small>م2</small></span>
    </div>
    <div class="detail-rows">
      ${row('المكان', esc(space?.name || '—'))}
      ${row('نوع العمل', esc(workTypeName(m)))}
      ${row('الطول', `${fmtDim(m.length_m)} متر`)}
      ${row(secondLabel, `${fmtDim(m.width_m)} متر`)}
      ${row('المساحة', `${fmtArea(c.area)} م2`)}
      ${row('خصم الفتحة', c.opening ? `${fmtDim(m.opening_length_m)} × ${fmtDim(m.opening_width_m)} = ${fmtArea(c.opening)} م2` : 'لا يوجد')}
      ${row('المساحة الصافية', `${fmtArea(c.net)} م2`)}
      ${row('زيادة الهالك', `${fmtDim(m.waste_percent || 0)}%`)}
      ${row('كمية الشراء', `${fmtArea(c.purchase)} م2`)}
      ${row('سعر المتر', c.unitPrice !== null
        ? `${fmt(c.unitPrice)} دينار (${c.priceSource === 'special' ? 'سعر خاص' : 'بالسعر العام'})`
        : '—')}
      ${row('الكلفة التقديرية', c.cost !== null ? `${fmt(c.cost)} دينار` : '—')}
      ${row('الحالة', statusName(m.status))}
      ${row('الملاحظة', m.note ? esc(m.note) : '—')}
      ${row('المزامنة', m._pending ? 'بانتظار المزامنة' : 'مثبتة في قاعدة البيانات')}
    </div>
    <div class="detail-actions">
      <button type="button" class="primary" id="md-edit">تعديل</button>
      <button type="button" class="detail-delete" id="md-delete">حذف</button>
      <button type="button" id="md-cancel">إلغاء</button>
    </div>`, true);
  const fresh = () => measurements.find((x) => x.id === m.id) || m;
  $('#md-close').addEventListener('click', closeModal);
  $('#md-cancel').addEventListener('click', closeModal);
  $('#md-edit').addEventListener('click', () => {
    modalState = { kind: 'measurement-details', id: m.id, mode: 'edit' };
    openMeasurementModal(spaceById(fresh().space_id) || space, fresh());
  });
  $('#md-delete').addEventListener('click', () => confirmDeleteMeasurement(fresh()));
}

function confirmDeleteMeasurement(m) {
  if (!m) return;
  const space = spaceById(m.space_id);
  openModal(`
    <h2>حذف الذرعة نهائياً؟</h2>
    <p><b>${esc(workTypeName(m))}</b> في ${esc(space?.name || '')}</p>
    <p>الحذف نهائي ولا يمكن التراجع عنه.</p>
    <div class="actions">
      <button type="button" id="dm-cancel">إلغاء</button>
      <button class="danger" type="button" id="dm-confirm">إي، احذف نهائياً</button>
    </div>`);
  $('#dm-cancel').addEventListener('click', () =>
    openMeasurementDetails(measurements.find((x) => x.id === m.id) || m));
  $('#dm-confirm').addEventListener('click', async () => {
    try {
      await enqueue(newOp('measurement-delete', m.id, { space_id: m.space_id }));
      closeModal();
      setStatus(isOnline()
        ? 'تم حذف الذرعة وجارٍ مزامنة الحذف'
        : 'حُذفت الذرعة على الجهاز وسيُزامن الحذف عند عودة الإنترنت');
    } catch (err) { setStatus('تعذر الحذف: ' + err.message, true); }
  });
}

// تصدير PDF للذرعات كلها أو لمكان واحد عبر نافذة طباعة المتصفح.
function exportMeasurementsPdf(onlySpace = null) {
  const chosenSpaces = onlySpace ? [onlySpace] : spaces;
  const chosen = onlySpace ? spaceMeasurements(onlySpace.id) : measurements;
  const grand = measurementTotals(chosen, typePrices);
  const byType = totalsByWorkType(chosen, typePrices);
  const rowsFor = (space) => spaceMeasurements(space.id).map((m) => {
    const c = calcMeasurement(m, typePrices);
    return `<tr>
      <td>${esc(space.name)}</td><td>${esc(workTypeName(m))}</td>
      <td>${fmtDim(m.length_m)} × ${fmtDim(m.width_m)}</td>
      <td>${c.opening ? fmtArea(c.opening) : '—'}</td>
      <td>${fmtArea(c.net)}</td><td>${fmtDim(m.waste_percent || 0)}%</td>
      <td>${fmtArea(c.purchase)}</td>
      <td>${c.unitPrice !== null ? `${fmt(c.unitPrice)} (${c.priceSource === 'special' ? 'خاص' : 'عام'})` : '—'}</td>
      <td>${c.cost !== null ? fmt(c.cost) : '—'}</td>
      <td>${statusName(m.status)}</td><td>${esc(m.note || '')}</td></tr>`;
  }).join('');
  const spaceSubtotals = chosenSpaces.map((space) => {
    const t = measurementTotals(spaceMeasurements(space.id), typePrices);
    return `<p>مجموع ${esc(space.name)}: صافية ${fmtArea(t.net)} م2 · شراء ${fmtArea(t.purchase)} م2${t.pricedCount ? ` · كلفة ${fmt(t.cost)} دينار` : ''}${t.unpricedCount ? ` (${t.pricedCount ? 'بعض الذرعات بلا سعر' : 'بلا سعر'})` : ''}</p>`;
  }).join('');
  $('#print-report').innerHTML = `
    <h1>${onlySpace ? `تقرير ذرعات ${esc(onlySpace.name)}` : 'تقرير ذرعات بناء البيت'}</h1>
    <p>تاريخ التقرير: ${today()}</p>
    <p class="sum">المجموع: صافية ${fmtArea(grand.net)} م2 · كمية شراء ${fmtArea(grand.purchase)} م2${grand.pricedCount ? ` · كلفة تقديرية ${fmt(grand.cost)} دينار` : ''}${grand.unpricedCount ? ` (${grand.pricedCount ? 'بعض الذرعات بلا سعر' : 'بلا سعر'})` : ''}</p>
    ${byType.map((t) => `<p>مجموع ${esc(t.name)}: صافية ${fmtArea(t.net)} م2 · شراء ${fmtArea(t.purchase)} م2${t.generalPrice !== null ? ` · السعر العام ${fmt(t.generalPrice)} دينار` : ''}${t.pricedCount ? ` · كلفة ${fmt(t.cost)} دينار` : ''}${t.unpricedCount ? ` (${t.pricedCount ? 'بعض الذرعات بلا سعر' : 'بلا سعر'})` : ''}</p>`).join('')}
    ${onlySpace ? '' : spaceSubtotals}
    <table><thead><tr><th>المكان</th><th>نوع العمل</th><th>الأبعاد (متر)</th><th>خصم فتحة (م2)</th><th>صافية (م2)</th><th>زيادة</th><th>شراء (م2)</th><th>سعر المتر</th><th>الكلفة</th><th>الحالة</th><th>ملاحظة</th></tr></thead>
    <tbody>${chosenSpaces.map(rowsFor).join('') || '<tr><td colspan="11">لا ذرعات</td></tr>'}</tbody></table>`;
  window.print();
}

function exportPdf(title, list) {
  const t = totals(list);
  const rows = [...list]
    .sort((a, b) => a.expense_date.localeCompare(b.expense_date))
    .map((e) => `<tr><td>${esc(e.expense_date)}</td><td>${sectionName(e.section)}</td><td>${typeName(e.type)}</td><td>${esc(e.description)}</td><td>${esc(e.note || '')}</td><td>${fmt(e.amount)}</td></tr>`)
    .join('');
  $('#print-report').innerHTML = `
    <h1>${esc(title)}</h1>
    <p>تاريخ التقرير: ${today()}</p>
    <p class="sum">المجموع الكلي: ${fmt(t.grand)} دينار</p>
    <p>مواد: ${fmt(t.materials)} · عمال: ${fmt(t.labor)} · آليات: ${fmt(t.machinery)} · أخرى: ${fmt(t.other)} · عدد المصاريف: ${t.count}</p>
    <table><thead><tr><th>التاريخ</th><th>القسم</th><th>النوع</th><th>الوصف</th><th>ملاحظة</th><th>المبلغ (دينار)</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">لا توجد مصاريف</td></tr>'}</tbody></table>`;
  window.print();
}

// تحميل النسخة المحلية كلها بالتوازي من IndexedDB: المصاريف والأقسام
// والذرعات وأماكنها وأسعارها وقفل الأقسام والطابور، لعرض فوري.
async function loadLocalSnapshot(uid) {
  const keys = snapshotKeys(uid);
  const [loadedQueue, expensesMeta, locksMeta, spacesMeta, measurementsMeta, pricesMeta, seededMeta, savedAtMeta] =
    await Promise.all([
      loadQueue(),
      getMeta(keys.expenses), getMeta(keys.locks), getMeta(keys.spaces),
      getMeta(keys.measurements), getMeta(keys.typePrices),
      getMeta(keys.spacesSeeded), getMeta(keys.savedAt),
    ]);
  queue = loadedQueue;
  const snapshot = normalizeSnapshot({
    expenses: expensesMeta, locks: locksMeta, spaces: spacesMeta,
    measurements: measurementsMeta, typePrices: pricesMeta,
    spacesSeeded: seededMeta, savedAt: savedAtMeta,
  });
  serverExpenses = snapshot.expenses;
  serverLocks = snapshot.locks;
  serverSpaces = snapshot.spaces;
  serverMeasurements = snapshot.measurements;
  serverTypePrices = snapshot.typePrices;
  spacesSeededOnServer = snapshot.spacesSeeded;
  return snapshot;
}

// الفتح الفوري: العرض من النسخة المحلية أولاً بلا انتظار شبكة، ثم
// التحديث الكامل بالخلفية بمؤشره الصغير. التنقل بين الأقسام لحظي لأن
// كل البيانات في الذاكرة من لحظة الفتح.
async function showApp(sessionUser, isAuthenticated = true) {
  user = sessionUser;
  authenticated = isAuthenticated;
  $('#login-view').hidden = true;
  $('#main-view').hidden = false;
  try {
    await loadLocalSnapshot(user.id);
    await setMeta('lastUserId', user.id);
    rebuildAll();
    render();
    setConnectivity(browserSaysOnline() ? 'checking' : 'offline');
    backgroundRefresh();
  } catch (err) {
    setStatus('تعذر تحميل المصاريف: ' + err.message, true);
    render();
    renderSyncBar();
  }
}

function showLogin() {
  user = null;
  authenticated = false;
  expenses = [];
  serverExpenses = [];
  serverLocks = {};
  spaces = [];
  serverSpaces = [];
  measurements = [];
  serverMeasurements = [];
  typePrices = [];
  serverTypePrices = [];
  spacesSeededOnServer = false;
  lockMenuOpen = false;
  document.body.classList.remove('home-fixed');
  $('#main-view').hidden = true;
  $('#login-view').hidden = false;
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#login-btn');
  btn.disabled = true;
  $('#login-error').textContent = '';
  const { data, error } = await supabase.auth.signInWithPassword({
    email: $('#login-email').value.trim(),
    password: $('#login-password').value,
  });
  btn.disabled = false;
  if (error) {
    const networkFailure = markNetworkFailure(error) || !(await verifyConnectivity({ force: true, syncAfter: false }));
    $('#login-error').textContent = networkFailure
      ? 'لا يوجد اتصال إنترنت حقيقي لتسجيل الدخول أول مرة. اتصل ثم حاول مجدداً.'
      : 'تعذر تسجيل الدخول. تأكد من البريد وكلمة سر مصروفي.';
    return;
  }
  setConnectivity('online');
  await showApp(data.user);
});

$('#logout-btn').addEventListener('click', async () => {
  if (pendingCount() && !confirm(`عندك ${pendingCount()} عملية لم تُزامن بعد. ستبقى محفوظة على الجهاز ولن تُزامن إلا بعد تسجيل دخولك بنفس الحساب. تريد الخروج؟`)) return;
  const uid = user?.id;
  await supabase.auth.signOut().catch(() => {});
  // الخروج يمسح النسخة المحلية المعروضة حتى لا تظهر لحساب آخر.
  await clearLocalSnapshot(uid);
  showLogin();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// بدء التشغيل: جلسة مخزونة محلياً تعني فتحاً فورياً من النسخة المحلية
// بلا انتظار تحقق أو تجديد جلسة، والتحديث كله بالخلفية. بلا جلسة
// مخزونة لا تُعرض أي بيانات محلية، وتظهر شاشة تسجيل الدخول كما هي.
const storedSession = readStoredSession(window.localStorage);
if (storedSession) {
  await showApp({ id: storedSession.userId, email: storedSession.email }, false);
} else {
  let session = null;
  try {
    ({ data: { session } } = await Promise.race([
      supabase.auth.getSession(),
      new Promise((resolve) => setTimeout(() => resolve({ data: { session: null } }), 2500)),
    ]));
  } catch { session = null; }
  if (session?.user) await showApp(session.user);
  else showLogin();
}
