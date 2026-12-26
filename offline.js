// طابور مزامنة دون اتصال: منطق نقي قابل للاختبار + تخزين IndexedDB دائم.

export function applyOps(serverExpenses, ops) {
  const byId = new Map();
  for (const e of serverExpenses || []) byId.set(e.id, { ...e });
  for (const op of ops || []) {
    if (op.kind === 'insert') {
      byId.set(op.expenseId, {
        ...op.payload,
        _pending: true,
        _pendingFile: Boolean(op.fileId),
        invoice_path: op.payload.invoice_path || (op.fileId ? 'pending' : null),
      });
    } else if (op.kind === 'update') {
      const current = byId.get(op.expenseId);
      if (!current) continue;
      const merged = { ...current, ...op.payload, _pending: true };
      if (op.fileId) {
        merged._pendingFile = true;
        if (!merged.invoice_path) merged.invoice_path = 'pending';
      }
      if (op.invoiceDelete) {
        merged._pendingFile = false;
        merged.invoice_path = null;
      }
      byId.set(op.expenseId, merged);
    } else if (op.kind === 'delete') {
      byId.delete(op.expenseId);
    }
  }
  return [...byId.values()].sort((a, b) =>
    String(b.expense_date).localeCompare(String(a.expense_date)) ||
    String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

// دمج عملية جديدة في الطابور دون تناقض. يعيد الطابور الجديد ومعرفات ملفات لم تعد لازمة.
export function coalesce(queue, op) {
  const removeFileIds = [];
  const ops = (queue || []).map((o) => ({ ...o, payload: { ...(o.payload || {}) } }));
  const idx = ops.findIndex((o) => o.expenseId === op.expenseId && o.userId === op.userId);
  const existing = idx >= 0 ? ops[idx] : null;

  const dropFile = (o) => { if (o?.fileId) removeFileIds.push(o.fileId); };
  const clearFile = (o) => {
    dropFile(o);
    delete o.fileId; delete o.fileName; delete o.fileType; delete o.fileExt;
  };
  const takeFile = (target, source) => {
    if (!source.fileId) return;
    if (target.fileId && target.fileId !== source.fileId) dropFile(target);
    target.fileId = source.fileId;
    target.fileName = source.fileName;
    target.fileType = source.fileType;
    target.fileExt = source.fileExt;
  };

  if (!existing) {
    if (op.kind === 'update' && op.invoiceDelete && !op.oldInvoicePath) {
      return { queue: ops, removeFileIds }; // لا فاتورة خادم ولا ملف معلق: لا شيء لمزامنته
    }
    ops.push(op);
    return { queue: ops, removeFileIds };
  }

  if (op.kind === 'delete') {
    if (existing.kind === 'insert') {
      clearFile(existing);
      ops.splice(idx, 1);
      return { queue: ops, removeFileIds };
    }
    const serverInvoice = op.oldInvoicePath || existing.oldInvoicePath || null;
    clearFile(existing);
    ops.splice(idx, 1);
    ops.push({ ...op, oldInvoicePath: serverInvoice });
    return { queue: ops, removeFileIds };
  }

  if (op.kind === 'update' && existing.kind === 'insert') {
    const { invoice_path, ...rest } = op.payload || {};
    Object.assign(existing.payload, rest);
    if (op.invoiceDelete) {
      clearFile(existing);
      existing.payload.invoice_path = null;
    } else {
      takeFile(existing, op);
    }
    return { queue: ops, removeFileIds };
  }

  if (op.kind === 'update' && existing.kind === 'update') {
    Object.assign(existing.payload, op.payload || {});
    if (op.invoiceDelete) {
      clearFile(existing);
      existing.payload.invoice_path = null;
      existing.invoiceDelete = true;
      existing.oldInvoicePath = existing.oldInvoicePath || op.oldInvoicePath || null;
    } else {
      if (op.fileId) {
        takeFile(existing, op);
        delete existing.invoiceDelete;
        if (existing.payload.invoice_path === null) delete existing.payload.invoice_path;
        existing.oldInvoicePath = existing.oldInvoicePath || op.oldInvoicePath || null;
      }
    }
    return { queue: ops, removeFileIds };
  }

  if (op.kind === 'insert') {
    clearFile(existing);
    ops[idx] = op;
    return { queue: ops, removeFileIds };
  }

  return { queue: ops, removeFileIds };
}

const DB_NAME = 'house-expenses-offline';
const DB_VERSION = 1;
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'seq', autoIncrement: true });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(store, mode, run) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = run(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  }));
}

export async function loadQueue() {
  const all = await tx('queue', 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => a.seq - b.seq);
}

// إعادة كتابة الطابور كاملاً (صغير الحجم) مع الحفاظ على الترتيب.
export async function saveQueue(ops) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction('queue', 'readwrite');
    const store = transaction.objectStore('queue');
    store.clear();
    for (const op of ops) {
      const { seq, ...rest } = op;
      store.add(rest);
    }
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  return loadQueue();
}

export async function putFile(id, blob, name, type) {
  await tx('files', 'readwrite', (s) => s.put({ id, blob, name, type }));
}
export async function getFile(id) {
  return tx('files', 'readonly', (s) => s.get(id));
}
export async function deleteFile(id) {
  if (!id) return;
  await tx('files', 'readwrite', (s) => s.delete(id));
}
export async function getMeta(key) {
  const row = await tx('meta', 'readonly', (s) => s.get(key));
  return row?.value ?? null;
}
export async function setMeta(key, value) {
  if (value === null || value === undefined) {
    await tx('meta', 'readwrite', (s) => s.delete(key));
  } else {
    await tx('meta', 'readwrite', (s) => s.put({ key, value }));
  }
}

// فاصل إعادة التحقق الفعلي: قصير جداً عند الانقطاع أو وجود عمليات منتظرة حتى
// يبدو التحول لحظياً، وقصير أيضاً عند الاتصال حتى يُكتشف الانقطاع بسرعة.
// مهم لأن تفعيل بيانات الشريحة يجعل الهاتف يقول «متصل» دائماً، فلا يطلق حدث
// عودة اتصال عند تشغيل الواي فاي، ويبقى التحقق الدوري هو طريق الاكتشاف الوحيد.
export function connectivityPollInterval({ connectivity, pending }) {
  return connectivity !== 'online' || pending ? 2000 : 4000;
}

export function shouldProbeNow({ now, lastCheckAt, connectivity, pending }) {
  return now - lastCheckAt >= connectivityPollInterval({ connectivity, pending });
}

// كشف اتصال حقيقي: حالة الهاتف إشارة أولية فقط، ولا يُعد متصلاً إلا إذا وصل رد فعلي من الخادم.
export async function probeConnectivity({ browserOnline, fetchImpl, url, headers = {}, timeoutMs = 4000 }) {
  if (!browserOnline) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetchImpl(url, {
      method: 'GET',
      cache: 'no-store',
      headers,
      signal: controller.signal,
    });
    return true; // أي رد HTTP، حتى لو خطأ صلاحيات، يثبت الوصول إلى الخادم.
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// تمييز انقطاع الشبكة عن رد خادم وصل فعلاً مثل 401 أو 403 أو 500.
export function isNetworkFailure(error) {
  if (!error) return false;
  const status = Number(error.status ?? error.statusCode ?? error.code);
  if (Number.isFinite(status) && status >= 400) return false;
  const name = String(error.name || '');
  const message = String(error.message || error).toLowerCase();
  return status === 0
    || name === 'AbortError'
    || name === 'AuthRetryableFetchError'
    || message.includes('failed to fetch')
    || message.includes('fetch failed')
    || message.includes('networkerror')
    || message.includes('network request failed')
    || message.includes('load failed')
    || message.includes('err_internet_disconnected')
    || message.includes('err_network_changed')
    || message.includes('err_name_not_resolved')
    || message.includes('err_connection');
}
