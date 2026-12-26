import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const BUCKET = 'house-invoices';

const SECTIONS = [
  { key: 'cube', name: 'التكعيب' },
  { key: 'structure', name: 'الهيكل' },
  { key: 'finishing', name: 'التشطيب' },
];
const TYPES = [
  { key: 'materials', name: 'مواد' },
  { key: 'labor', name: 'عمال' },
  { key: 'machinery', name: 'آليات' },
];
const QUICK = [5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
const SUGGESTIONS = {
  materials: ['بلوك', 'اسمنت', 'رمل', 'حصو', 'حديد', 'تيكله', 'طابوق', 'سيراميك', 'صبغ'],
  labor: ['عمال بناء', 'خلفة', 'نجار', 'حداد', 'كهربائي', 'سباك', 'صباغ'],
  machinery: ['شفل', 'حادلة', 'تنكر', 'كرين', 'خلاطة', 'حفارة'],
};

let user = null;
let expenses = [];
let view = { name: 'home' };
let formType = 'materials';
let editType = 'materials';
let filterType = 'all';
let searchText = '';

const $ = (sel) => document.querySelector(sel);
const fmt = (n) => new Intl.NumberFormat('ar-IQ').format(Math.round(Number(n) || 0));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sectionName = (k) => SECTIONS.find((s) => s.key === k)?.name || k;
const typeName = (k) => TYPES.find((t) => t.key === k)?.name || k;
const today = () => new Date().toISOString().slice(0, 10);

function setStatus(msg, isError = false) {
  const el = $('#status');
  el.textContent = msg || '';
  el.classList.toggle('err', isError);
}

function totals(list) {
  const t = { grand: 0, materials: 0, labor: 0, machinery: 0, count: list.length };
  for (const e of list) { t.grand += Number(e.amount); t[e.type] += Number(e.amount); }
  return t;
}

async function loadExpenses() {
  const { data, error } = await supabase
    .from('house_expenses')
    .select('*')
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  expenses = data || [];
}

function totalsHtml(t) {
  return `<div class="totals">
    ${TYPES.map((ty) => `<div class="t">${ty.name}<b>${fmt(t[ty.key])}</b></div>`).join('')}
  </div>`;
}

function render() {
  if (view.name === 'home') renderHome();
  else renderSection(view.section);
}

function renderHome() {
  const all = totals(expenses);
  $('#content').innerHTML = `
    <section class="card grand">
      <div>الإجمالي العام لجميع الأقسام</div>
      <div class="amount">${fmt(all.grand)} دينار</div>
      <div>${all.count} مصروف</div>
    </section>
    <section class="card">${totalsHtml(all)}
      <div class="actions"><button class="primary" id="pdf-all" type="button">تصدير PDF شامل</button></div>
    </section>
    ${SECTIONS.map((s) => {
      const list = expenses.filter((e) => e.section === s.key);
      const t = totals(list);
      const pct = all.grand ? Math.round((t.grand / all.grand) * 100) : 0;
      return `<button class="card section-card" type="button" data-section="${s.key}">
        <div class="row"><span class="name">${s.name}</span><span class="sum">${fmt(t.grand)} دينار</span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="breakdown">
          <span>${pct}% من الكلي</span><span>${t.count} مصروف</span>
          <span>مواد ${fmt(t.materials)}</span><span>عمال ${fmt(t.labor)}</span><span>آليات ${fmt(t.machinery)}</span>
        </div>
      </button>`;
    }).join('')}`;
  document.querySelectorAll('[data-section]').forEach((b) =>
    b.addEventListener('click', () => { view = { name: 'section', section: b.dataset.section }; filterType = 'all'; searchText = ''; formType = 'materials'; render(); }));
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
  const suggestions = [...new Set([...(SUGGESTIONS[formType] || []), ...expenses.filter((e) => e.type === formType).map((e) => e.description)])];

  $('#content').innerHTML = `
    <div class="back-row">
      <button class="ghost" id="back-btn" type="button">→ الرئيسية</button>
      <h2>قسم ${sectionName(section)}</h2>
    </div>
    <section class="card">
      <h2>تسجيل مصروف جديد</h2>
      <form id="add-form">
        ${typeRowHtml(formType, 'form')}
        <label>المبلغ (دينار)
          <input id="f-amount" type="number" inputmode="numeric" min="1" step="any" required placeholder="0">
        </label>
        ${quickHtml('form')}
        <label>الوصف
          <input id="f-desc" list="desc-suggestions" required placeholder="مثال: بلوك 2000 بلوكة">
          <datalist id="desc-suggestions">${suggestions.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
        </label>
        <div class="two">
          <label>التاريخ<input id="f-date" type="date" value="${today()}" required></label>
          <label>ملاحظة<input id="f-note" placeholder="اختيارية"></label>
        </div>
        <div class="actions">
          <label class="file-btn">فاتورة<input id="f-invoice" type="file" accept="image/*,application/pdf"></label>
          <button class="primary" type="submit" id="add-btn">تسجيل المصروف</button>
        </div>
        <p class="muted" id="f-invoice-name"></p>
      </form>
    </section>
    <section class="card">
      <h2>إجماليات ${sectionName(section)}: ${fmt(t.grand)} دينار</h2>
      ${totalsHtml(t)}
      <div class="actions"><button class="primary" id="pdf-section" type="button">تصدير PDF للقسم</button></div>
    </section>
    <section class="card">
      <h2>المصاريف (${shown.length})</h2>
      <div class="toolbar">
        <input id="search" type="search" placeholder="بحث بالوصف أو الملاحظة" value="${esc(searchText)}">
        <select id="filter">
          <option value="all" ${filterType === 'all' ? 'selected' : ''}>كل الأنواع</option>
          ${TYPES.map((ty) => `<option value="${ty.key}" ${filterType === ty.key ? 'selected' : ''}>${ty.name}</option>`).join('')}
        </select>
      </div>
      ${shown.length ? shown.map(expenseHtml).join('') : '<div class="empty">لا توجد مصاريف مطابقة</div>'}
    </section>`;

  $('#back-btn').addEventListener('click', () => { view = { name: 'home' }; render(); });
  $('#pdf-section').addEventListener('click', () => exportPdf(`تقرير قسم ${sectionName(section)}`, shown));
  document.querySelectorAll('[data-form-type]').forEach((b) =>
    b.addEventListener('click', () => { formType = b.dataset.formType; const keep = collectAddForm(); renderSection(section); restoreAddForm(keep); }));
  document.querySelectorAll('[data-form-quick]').forEach((b) =>
    b.addEventListener('click', () => { const input = $('#f-amount'); input.value = (Number(input.value) || 0) + Number(b.dataset.formQuick); }));
  $('#f-invoice').addEventListener('change', (e) => {
    $('#f-invoice-name').textContent = e.target.files[0] ? `الفاتورة: ${e.target.files[0].name}` : '';
  });
  $('#search').addEventListener('input', (e) => { searchText = e.target.value.trim(); const pos = e.target.selectionStart; renderSection(section); const s = $('#search'); s.focus(); s.setSelectionRange(pos, pos); });
  $('#filter').addEventListener('change', (e) => { filterType = e.target.value; renderSection(section); });
  $('#add-form').addEventListener('submit', (e) => { e.preventDefault(); addExpense(section); });
  bindExpenseButtons();
}

function collectAddForm() {
  return { amount: $('#f-amount')?.value, desc: $('#f-desc')?.value, date: $('#f-date')?.value, note: $('#f-note')?.value };
}
function restoreAddForm(v) {
  if (!v) return;
  if (v.amount) $('#f-amount').value = v.amount;
  if (v.desc) $('#f-desc').value = v.desc;
  if (v.date) $('#f-date').value = v.date;
  if (v.note) $('#f-note').value = v.note;
}

function expenseHtml(e) {
  return `<article class="expense">
    <div>
      <div class="desc">${esc(e.description)} <span class="badge">${typeName(e.type)}</span></div>
      <div class="meta">${esc(e.expense_date)}${e.note ? ' · ' + esc(e.note) : ''}${e.invoice_path ? ' · توجد فاتورة' : ''}</div>
      <div class="ops">
        <button type="button" data-edit="${e.id}">تعديل</button>
        <button type="button" data-delete="${e.id}">حذف</button>
        ${e.invoice_path ? `<button type="button" data-view-invoice="${e.id}">عرض الفاتورة</button>
        <button type="button" data-download-invoice="${e.id}">تنزيل الفاتورة</button>
        <button type="button" data-delete-invoice="${e.id}">حذف الفاتورة</button>` : ''}
      </div>
    </div>
    <div class="amt">${fmt(e.amount)} دينار</div>
  </article>`;
}

function bindExpenseButtons() {
  const byId = (id) => expenses.find((e) => e.id === id);
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openEdit(byId(b.dataset.edit))));
  document.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => confirmDelete(byId(b.dataset.delete))));
  document.querySelectorAll('[data-view-invoice]').forEach((b) => b.addEventListener('click', () => openInvoice(byId(b.dataset.viewInvoice), false)));
  document.querySelectorAll('[data-download-invoice]').forEach((b) => b.addEventListener('click', () => openInvoice(byId(b.dataset.downloadInvoice), true)));
  document.querySelectorAll('[data-delete-invoice]').forEach((b) => b.addEventListener('click', () => confirmDeleteInvoice(byId(b.dataset.deleteInvoice))));
}

async function uploadInvoice(expenseId, file) {
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = `${user.id}/${expenseId}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw error;
  return path;
}

async function addExpense(section) {
  const btn = $('#add-btn');
  btn.disabled = true;
  try {
    const payload = {
      user_id: user.id,
      section,
      type: formType,
      amount: Number($('#f-amount').value),
      description: $('#f-desc').value.trim(),
      expense_date: $('#f-date').value,
      note: $('#f-note').value.trim(),
    };
    if (!(payload.amount > 0) || !payload.description) throw new Error('أدخل مبلغاً ووصفاً صحيحين');
    const { data, error } = await supabase.from('house_expenses').insert(payload).select().single();
    if (error) throw error;
    const file = $('#f-invoice').files[0];
    if (file) {
      const path = await uploadInvoice(data.id, file);
      const { error: upErr } = await supabase.from('house_expenses').update({ invoice_path: path }).eq('id', data.id);
      if (upErr) throw upErr;
    }
    await loadExpenses();
    setStatus('تم تسجيل المصروف');
    render();
  } catch (err) {
    setStatus('تعذر التسجيل: ' + err.message, true);
    btn.disabled = false;
  }
}

function openModal(html) {
  $('#modal-root').innerHTML = `<div class="modal-back" id="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  $('#modal-back').addEventListener('click', (e) => { if (e.target.id === 'modal-back') closeModal(); });
}
function closeModal() { $('#modal-root').innerHTML = ''; }

function openEdit(e) {
  if (!e) return;
  editType = e.type;
  openModal(`
    <h2>تعديل المصروف</h2>
    <form id="edit-form">
      <label>القسم
        <select id="e-section">${SECTIONS.map((s) => `<option value="${s.key}" ${s.key === e.section ? 'selected' : ''}>${s.name}</option>`).join('')}</select>
      </label>
      ${typeRowHtml(editType, 'edit')}
      <label>المبلغ (دينار)<input id="e-amount" type="number" inputmode="numeric" min="1" step="any" value="${e.amount}" required></label>
      ${quickHtml('edit')}
      <label>الوصف<input id="e-desc" value="${esc(e.description)}" required></label>
      <div class="two">
        <label>التاريخ<input id="e-date" type="date" value="${esc(e.expense_date)}" required></label>
        <label>ملاحظة<input id="e-note" value="${esc(e.note || '')}"></label>
      </div>
      <label>${e.invoice_path ? 'استبدال الفاتورة' : 'إرفاق فاتورة'}
        <input id="e-invoice" type="file" accept="image/*,application/pdf">
      </label>
      <div class="actions">
        <button type="button" id="e-cancel">إلغاء</button>
        <button class="primary" type="submit" id="e-save">حفظ</button>
      </div>
    </form>`);
  document.querySelectorAll('[data-edit-type]').forEach((b) =>
    b.addEventListener('click', () => { editType = b.dataset.editType; document.querySelectorAll('[data-edit-type]').forEach((x) => x.classList.toggle('active', x === b)); }));
  document.querySelectorAll('[data-edit-quick]').forEach((b) =>
    b.addEventListener('click', () => { const input = $('#e-amount'); input.value = (Number(input.value) || 0) + Number(b.dataset.editQuick); }));
  $('#e-cancel').addEventListener('click', closeModal);
  $('#edit-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const save = $('#e-save');
    save.disabled = true;
    try {
      const file = $('#e-invoice').files[0];
      let invoicePath = e.invoice_path;
      if (file) invoicePath = await uploadInvoice(e.id, file);
      const { error } = await supabase.from('house_expenses').update({
        section: $('#e-section').value,
        type: editType,
        amount: Number($('#e-amount').value),
        description: $('#e-desc').value.trim(),
        expense_date: $('#e-date').value,
        note: $('#e-note').value.trim(),
        invoice_path: invoicePath,
      }).eq('id', e.id);
      if (error) throw error;
      if (file && e.invoice_path && e.invoice_path !== invoicePath) {
        await supabase.storage.from(BUCKET).remove([e.invoice_path]);
      }
      await loadExpenses();
      closeModal();
      setStatus('تم حفظ التعديل');
      render();
    } catch (err) {
      setStatus('تعذر الحفظ: ' + err.message, true);
      save.disabled = false;
    }
  });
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
  $('#d-cancel').addEventListener('click', closeModal);
  $('#d-confirm').addEventListener('click', async () => {
    try {
      if (e.invoice_path) await supabase.storage.from(BUCKET).remove([e.invoice_path]);
      const { error } = await supabase.from('house_expenses').delete().eq('id', e.id);
      if (error) throw error;
      await loadExpenses();
      closeModal();
      setStatus('تم حذف المصروف');
      render();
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
  $('#di-cancel').addEventListener('click', closeModal);
  $('#di-confirm').addEventListener('click', async () => {
    try {
      const { error: rmErr } = await supabase.storage.from(BUCKET).remove([e.invoice_path]);
      if (rmErr) throw rmErr;
      const { error } = await supabase.from('house_expenses').update({ invoice_path: null }).eq('id', e.id);
      if (error) throw error;
      await loadExpenses();
      closeModal();
      setStatus('تم حذف الفاتورة');
      render();
    } catch (err) { setStatus('تعذر حذف الفاتورة: ' + err.message, true); }
  });
}

async function openInvoice(e, download) {
  if (!e?.invoice_path) return;
  const options = download ? { download: true } : undefined;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(e.invoice_path, 120, options);
  if (error) { setStatus('تعذر فتح الفاتورة: ' + error.message, true); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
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
    <p>مواد: ${fmt(t.materials)} · عمال: ${fmt(t.labor)} · آليات: ${fmt(t.machinery)} · عدد المصاريف: ${t.count}</p>
    <table><thead><tr><th>التاريخ</th><th>القسم</th><th>النوع</th><th>الوصف</th><th>ملاحظة</th><th>المبلغ (دينار)</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">لا توجد مصاريف</td></tr>'}</tbody></table>`;
  window.print();
}

async function showApp(sessionUser) {
  user = sessionUser;
  $('#login-view').hidden = true;
  $('#main-view').hidden = false;
  try {
    await loadExpenses();
    render();
  } catch (err) {
    setStatus('تعذر تحميل المصاريف: ' + err.message, true);
  }
}

function showLogin() {
  user = null;
  expenses = [];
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
    $('#login-error').textContent = 'تعذر تسجيل الدخول. تأكد من البريد وكلمة سر مصروفي.';
    return;
  }
  await showApp(data.user);
});

$('#logout-btn').addEventListener('click', async () => {
  await supabase.auth.signOut();
  showLogin();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

const { data: { session } } = await supabase.auth.getSession();
if (session?.user) await showApp(session.user);
else showLogin();
