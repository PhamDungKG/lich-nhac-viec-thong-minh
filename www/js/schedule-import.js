/* ==========================================================================
   SCHEDULE-IMPORT.JS — MÀN HÌNH NHẬP & XEM TRƯỚC THỜI KHOÁ BIỂU (MỌI ĐỊNH DẠNG)
   - Chọn tệp (.xlsx .xls .csv .docx .pdf ảnh ...) hoặc dán văn bản
   - Đọc offline bằng ScheduleParser (+ Tesseract tiếng Việt đóng gói sẵn cho ảnh / PDF scan)
   - Hiện bảng xem trước SỬA ĐƯỢC (Thứ, giờ, nội dung, phòng), chọn giáo viên, rồi mới lưu
   ========================================================================== */

(function (global) {
  'use strict';

  const WD = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
  const ACCEPT = '.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.txt,.docx,.pdf,.html,.htm,.json,image/*';

  // ---------------------------------------------------------------------------
  // ĐƯỜNG DẪN THƯ VIỆN ĐÓNG GÓI SẴN (chạy không cần mạng)
  // ---------------------------------------------------------------------------
  function baseUrl() {
    return new URL('./', global.location.href).href;
  }

  const OfflineOcr = {
    options(extra = {}) {
      const b = baseUrl();
      return {
        workerPath: `${b}vendor/tesseract/worker.min.js`,
        corePath: `${b}vendor/tesseract/core`,
        langPath: `${b}vendor/tesseract/lang`,
        gzip: true,
        workerBlobURL: false,
        ...extra,
      };
    },
  };
  global.OfflineOcr = OfflineOcr;

  const scriptCache = {};
  function loadScript(src) {
    if (!scriptCache[src]) {
      scriptCache[src] = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.onload = () => resolve();
        el.onerror = () => { delete scriptCache[src]; reject(new Error(`Không tải được ${src}`)); };
        document.head.appendChild(el);
      });
    }
    return scriptCache[src];
  }

  async function getPdfjs() {
    if (!global.pdfjsLib) await loadScript('./vendor/pdfjs/pdf.min.js');
    const lib = global.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = `${baseUrl()}vendor/pdfjs/pdf.worker.min.js`;
    return lib;
  }

  // ---------------------------------------------------------------------------
  // OCR ẢNH / PDF SCAN (dùng bộ quét lưới có sẵn trong image-schedule-scanner.js)
  // ---------------------------------------------------------------------------
  async function fileToCanvas(file, maxDim = 2600) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('Không mở được ảnh (định dạng ảnh chưa hỗ trợ — hãy dùng JPG/PNG).'));
        im.src = url;
      });
      const sc = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.naturalWidth * sc);
      cv.height = Math.round(img.naturalHeight * sc);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      return cv;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function scannerItemsToParserItems(list) {
    return (list || []).map((it) => {
      const date = it.exact_date || it.task_date || '';
      return {
        weekday: Number(it.weekday) || 0,
        task_date: date,
        hasExplicitDate: !!date,
        period_label: it.period_label || '',
        start_time: it.start_time || '',
        end_time: it.end_time || '',
        title: it.title || '',
        location: it.location || '',
        subtitle: it.subtitle || '',
        group_type: '',
        place_label: it.place_label || '',
        teacher: it.teacher || '',
        source: 'ocr',
        needs_review: !it.start_time,
      };
    });
  }

  async function ocrCanvas(canvas, opts) {
    const S = global.ImageScheduleScanner;
    if (!S || !global.Tesseract) throw new Error('Bộ quét ảnh chưa sẵn sàng.');
    const res = await S.scanWithLocalVietnameseOCR(canvas, opts.groupType || 'primary', opts.onProgress, {
      periodPreset: opts.periodPreset || 'standard_700',
      nameFilter: opts.nameFilter || '',
      fallbackYear: opts.fallbackYear,
    });
    return scannerItemsToParserItems(res);
  }

  async function ocrImage(file, opts) {
    return ocrCanvas(await fileToCanvas(file), opts);
  }

  async function ocrPdf(doc, opts) {
    const out = [];
    const pages = Math.min(doc.numPages, 4);
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(3, 2400 / Math.max(vp1.width, vp1.height));
      const vp = page.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width);
      cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      const prog = opts.onProgress;
      out.push(...(await ocrCanvas(cv, {
        ...opts,
        onProgress: prog ? (pct, msg) => prog(Math.round(((p - 1) + pct / 100) / pages * 100), `Trang ${p}/${pages}: ${msg}`) : null,
      })));
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // TRẠNG THÁI
  // ---------------------------------------------------------------------------
  const st = {
    source: null, // { file } | { text }
    result: null, // { items, meta, kind }
    rows: [],
    teacher: '',
    busy: false,
  };

  const $ = (id) => document.getElementById(id);

  function settings() {
    try { return global.LocalEngine.getBootstrapData().settings || {}; } catch (e) { return {}; }
  }

  function toast(msg, ms) {
    if (typeof global.showToast === 'function') global.showToast(msg, ms);
    else console.log(msg);
  }

  function mondayOf(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function parseOpts(extra = {}) {
    const eff = $('tkbEffectiveDate') && $('tkbEffectiveDate').value;
    return {
      periodPreset: $('tkbPeriodPreset') ? $('tkbPeriodPreset').value : 'standard_700',
      groupType: $('tkbGroupType') ? $('tkbGroupType').value : 'primary',
      fallbackYear: eff ? Number(eff.slice(0, 4)) : new Date().getFullYear(),
      ...extra,
    };
  }

  // ---------------------------------------------------------------------------
  // MỞ / ĐỌC
  // ---------------------------------------------------------------------------
  function openModal() {
    $('tkbImportModal').classList.add('open');
    const card = $('tkbImportModal').querySelector('.modal-card');
    if (card) card.scrollTop = 0;
  }

  function closeModal() {
    $('tkbImportModal').classList.remove('open');
  }

  function setProgress(pct, msg) {
    const wrap = $('tkbProgress');
    if (pct === null) { wrap.style.display = 'none'; return; }
    wrap.style.display = 'block';
    $('tkbProgressText').textContent = msg || 'Đang đọc...';
    $('tkbProgressFill').style.width = `${Math.max(4, Math.min(100, pct))}%`;
  }

  async function runParse() {
    if (!st.source || st.busy) return;
    st.busy = true;
    $('tkbRows').innerHTML = '';
    $('tkbWarnings').innerHTML = '';
    $('tkbResultArea').style.display = 'none';
    setProgress(8, 'Đang đọc nội dung thời khoá biểu...');
    try {
      let res;
      if (st.source.text !== undefined) {
        const r = global.ScheduleParser.finalize(global.ScheduleParser.parseText(st.source.text, parseOpts()));
        res = { ...r, kind: 'Văn bản dán' };
      } else {
        const file = st.source.file;
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        const deps = { ocrImage, ocrPdf };
        if (ext === 'pdf' || file.type === 'application/pdf') {
          setProgress(12, 'Đang mở tệp PDF...');
          deps.pdfjsLib = await getPdfjs();
        }
        res = await global.LocalEngine.parseScheduleFileOffline(file, parseOpts({
          onProgress: (pct, msg) => setProgress(10 + pct * 0.88, msg),
        }), deps);
      }
      st.result = res;
      chooseInitialTeacher();
      if (res.meta.effectiveFrom && $('tkbEffectiveDate')) {
        $('tkbEffectiveDate').value = res.meta.effectiveFrom;
      }
      rebuildRows();
      setProgress(null);
      $('tkbResultArea').style.display = 'block';
      if (!st.rows.length) {
        showWarnings(['Chưa nhận ra mục lịch nào. Kiểm tra tệp có dòng tiêu đề Thứ 2…Thứ 7 / cột Thứ – Giờ – Nội dung, hoặc bấm "+ Thêm dòng" để nhập tay.']);
      }
    } catch (err) {
      setProgress(null);
      $('tkbResultArea').style.display = 'block';
      showWarnings([`Không đọc được: ${err.message || err}`]);
      st.result = { items: [], meta: { teachers: [], warnings: [] }, kind: '' };
      st.rows = [];
      renderRows();
    } finally {
      st.busy = false;
    }
  }

  function chooseInitialTeacher() {
    const teachers = st.result.meta.teachers || [];
    const sel = $('tkbTeacher');
    const wrap = $('tkbTeacherWrap');
    sel.innerHTML = '';
    if (teachers.length <= 1) {
      wrap.style.display = 'none';
      st.teacher = '';
      return;
    }
    wrap.style.display = '';
    const all = document.createElement('option');
    all.value = '';
    all.textContent = `Tất cả giáo viên (${teachers.length})`;
    sel.appendChild(all);
    for (const t of teachers) {
      const o = document.createElement('option');
      o.value = t;
      const n = st.result.items.filter((x) => x.teacher === t).length;
      o.textContent = `${t} — ${n} tiết`;
      sel.appendChild(o);
    }
    st.teacher = global.ScheduleParser.pickTeacher(teachers, settings().display_name || '') || '';
    sel.value = st.teacher;
  }

  function rebuildRows() {
    const items = st.result ? st.result.items : [];
    st.rows = items
      .filter((x) => !st.teacher || x.teacher === st.teacher)
      .map((x) => ({ ...x }));
    renderRows();
  }

  function showWarnings(list) {
    const box = $('tkbWarnings');
    box.innerHTML = '';
    for (const w of list) {
      const p = document.createElement('p');
      p.className = 'tkb-warn';
      p.textContent = `⚠️ ${w}`;
      box.appendChild(p);
    }
  }

  // ---------------------------------------------------------------------------
  // BẢNG XEM TRƯỚC SỬA ĐƯỢC
  // ---------------------------------------------------------------------------
  function el(tag, cls, attrs = {}) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v);
    }
    return e;
  }

  function timeInput(value, placeholder, onChange) {
    const i = el('input', 'tkb-time', { type: 'text', inputmode: 'numeric', placeholder, maxlength: '5' });
    i.value = value || '';
    i.addEventListener('change', () => {
      const v = global.ScheduleParser.parseTimeValue(i.value) || '';
      i.value = v || i.value.trim();
      onChange(v);
    });
    return i;
  }

  function renderRows() {
    const wrap = $('tkbRows');
    wrap.innerHTML = '';
    const r = st.result || { meta: { warnings: [], formats: [] }, kind: '' };
    const src = st.source && st.source.file ? st.source.file.name : 'Văn bản dán';
    const formatsVi = { grid: 'bảng lưới Thứ × Tiết', list: 'danh sách', transposed: 'bảng xoay ngang', text: 'văn bản', ocr: 'quét ảnh' };
    const fm = (r.meta.formats || []).map((f) => formatsVi[f] || f).join(', ');
    $('tkbSrcInfo').textContent = `${src}${r.kind ? ` • ${r.kind}` : ''}${fm ? ` • ${fm}` : ''}`;

    const warnings = [];
    const missing = st.rows.filter((x) => x.title.trim() && !x.start_time).length;
    if (missing) warnings.push(`${missing} mục chưa có giờ bắt đầu (tô đỏ) — điền giờ trước khi lưu.`);
    if ((r.meta.teachers || []).length > 1 && !st.teacher) warnings.push('Tệp có nhiều giáo viên — chọn tên của bạn để chỉ lấy lịch của bạn.');
    if (r.kind && /OCR/.test(r.kind)) warnings.push('Kết quả quét ảnh có thể sai chữ — hãy dò lại tên lớp / môn trước khi lưu.');
    showWarnings(warnings);

    $('tkbCount').textContent = String(st.rows.length);
    $('btnTkbSave').textContent = `💾 Lưu ${st.rows.filter((x) => x.title.trim()).length} mục vào lịch`;

    const order = st.rows.map((row, idx) => ({ row, idx }));
    order.sort((a, b) => a.row.weekday - b.row.weekday || (a.row.start_time || '99').localeCompare(b.row.start_time || '99'));
    let lastWd = -1;
    for (const { row, idx } of order) {
      if (row.weekday !== lastWd) {
        lastWd = row.weekday;
        const n = st.rows.filter((x) => x.weekday === row.weekday).length;
        wrap.appendChild(el('div', 'tkb-day-head', { text: `${WD[row.weekday]} · ${n} mục` }));
      }
      wrap.appendChild(renderRow(row, idx));
    }
  }

  function renderRow(row, idx) {
    const card = el('div', `tkb-row${!row.start_time ? ' tkb-row-warn' : ''}`);

    const when = el('div', 'tkb-cell tkb-when');
    if (row.hasExplicitDate && row.task_date) {
      const d = el('input', 'tkb-date', { type: 'date', title: 'Ngày cụ thể' });
      d.value = row.task_date;
      d.addEventListener('change', () => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d.value)) {
          row.task_date = d.value;
          row.weekday = global.ScheduleParser.isoWeekdayMonday0(d.value);
          renderRows();
        }
      });
      when.appendChild(d);
    } else {
      const s = el('select', 'tkb-wd', { title: 'Thứ' });
      WD.forEach((w, i) => {
        const o = el('option', '', { value: String(i), text: w });
        if (i === row.weekday) o.selected = true;
        s.appendChild(o);
      });
      s.addEventListener('change', () => { row.weekday = Number(s.value); renderRows(); });
      when.appendChild(s);
    }
    if (row.period_label) when.appendChild(el('small', 'tkb-period', { text: row.period_label }));

    const time = el('div', 'tkb-cell tkb-times');
    time.appendChild(timeInput(row.start_time, '07:00', (v) => {
      row.start_time = v;
      card.classList.toggle('tkb-row-warn', !v);
    }));
    time.appendChild(el('span', 'tkb-arrow', { text: '→' }));
    time.appendChild(timeInput(row.end_time, '07:45', (v) => { row.end_time = v; }));

    const title = el('input', 'tkb-title', { type: 'text', placeholder: 'Lớp / Môn / Công việc' });
    title.value = row.title;
    title.addEventListener('input', () => { row.title = title.value; });

    const loc = el('input', 'tkb-loc', { type: 'text', placeholder: 'Phòng / Ghi chú' });
    loc.value = row.location || row.subtitle || '';
    loc.addEventListener('input', () => { row.location = loc.value; });

    const del = el('button', 'tkb-del mini-btn', { type: 'button', title: 'Xoá dòng', 'aria-label': 'Xoá dòng', text: '✕' });
    del.addEventListener('click', () => { st.rows.splice(idx, 1); renderRows(); });

    const main = el('div', 'tkb-cell tkb-main');
    main.appendChild(title);
    main.appendChild(loc);

    card.appendChild(when);
    card.appendChild(time);
    card.appendChild(main);
    card.appendChild(del);
    return card;
  }

  // ---------------------------------------------------------------------------
  // LƯU
  // ---------------------------------------------------------------------------
  function save() {
    const rows = st.rows.filter((x) => String(x.title || '').trim());
    if (!rows.length) { toast('Chưa có mục nào để lưu.'); return; }
    const missing = rows.filter((x) => !x.start_time);
    if (missing.length) {
      toast(`Còn ${missing.length} mục chưa có giờ bắt đầu — vui lòng điền (ô tô đỏ).`);
      renderRows();
      const first = $('tkbRows').querySelector('.tkb-row-warn .tkb-time');
      if (first) first.focus();
      return;
    }
    const gt = $('tkbGroupType').value;
    const place = $('tkbPlaceLabel').value.trim();
    const eff = $('tkbEffectiveDate').value || mondayOf(todayIso());
    const mode = $('tkbSaveMode').value;
    const toEngine = (x) => ({
      weekday: x.weekday,
      task_date: x.hasExplicitDate ? x.task_date : '',
      group_type: x.group_type || gt,
      place_label: x.place_label || place,
      period_label: x.period_label,
      start_time: x.start_time,
      end_time: x.end_time,
      title: x.title.trim(),
      location: (x.location || '').trim(),
      subtitle: x.subtitle || '',
      ppct_grade: x.ppct_grade || 0,
      ppct_order: x.ppct_order || 0,
    });
    const dated = rows.filter((x) => x.hasExplicitDate && x.task_date).map(toEngine);
    const weekly = rows.filter((x) => !(x.hasExplicitDate && x.task_date)).map(toEngine);
    let added = 0;
    let earliest = null;
    if (weekly.length) {
      const r = global.LocalEngine.applyScannedScheduleSmart(weekly, { saveMode: mode, effectiveFrom: eff });
      added += r.added;
      earliest = r.earliestDate;
    }
    if (dated.length) {
      const r = global.LocalEngine.applyScannedScheduleSmart(dated, { saveMode: 'exact_dates' });
      added += r.added;
      earliest = earliest && r.earliestDate && earliest < r.earliestDate ? earliest : (r.earliestDate || earliest);
    }
    closeModal();
    toast(added ? `🎉 Đã lưu ${added} mục thời khoá biểu vào lịch!` : 'Các mục này đã có sẵn trong lịch — không thêm trùng.');
    try {
      if (typeof global.switchView === 'function') global.switchView('view-today');
      if (typeof global.loadDay === 'function') {
        const target = earliest && earliest > todayIso() ? earliest : todayIso();
        global.loadDay(target, true);
      }
    } catch (e) { /* bỏ qua */ }
  }

  // ---------------------------------------------------------------------------
  // API CÔNG KHAI
  // ---------------------------------------------------------------------------
  function prepareForm() {
    const s = settings();
    $('tkbPlaceLabel').value = '';
    $('tkbPlaceLabel').placeholder = `VD: ${s.primary_group_title || 'Trường / Cơ quan'}`;
    if (!$('tkbEffectiveDate').value) $('tkbEffectiveDate').value = mondayOf(todayIso());
  }

  function openWithFile(file) {
    if (!file) return;
    if (/\.json$/i.test(file.name)) { toast('Tệp .json là bản sao lưu — dùng mục "Khôi phục" bên dưới.'); return; }
    st.source = { file };
    prepareForm();
    openModal();
    runParse();
  }

  function openWithText(text) {
    if (!String(text || '').trim()) { toast('Hãy dán nội dung thời khoá biểu trước.'); return; }
    st.source = { text: String(text) };
    prepareForm();
    openModal();
    runParse();
  }

  function init() {
    if (!$('tkbImportModal')) return;
    $('btnCloseTkbImport').addEventListener('click', closeModal);
    $('btnTkbCancel').addEventListener('click', closeModal);
    $('btnTkbSave').addEventListener('click', save);
    $('btnTkbAddRow').addEventListener('click', () => {
      const last = st.rows[st.rows.length - 1];
      st.rows.push({
        weekday: last ? last.weekday : 0, task_date: '', hasExplicitDate: false, period_label: '',
        start_time: '', end_time: '', title: '', location: '', subtitle: '', group_type: '', place_label: '', teacher: st.teacher,
      });
      $('tkbResultArea').style.display = 'block';
      renderRows();
      const inputs = $('tkbRows').querySelectorAll('.tkb-title');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
    $('tkbTeacher').addEventListener('change', () => { st.teacher = $('tkbTeacher').value; rebuildRows(); });
    $('tkbPeriodPreset').addEventListener('change', () => { if (st.source) runParse(); });

    const fi = $('tkbFileInput');
    if (fi) {
      fi.setAttribute('accept', ACCEPT);
      fi.addEventListener('change', () => {
        const f = fi.files && fi.files[0];
        if (f) $('tkbFileLabel').textContent = f.name;
        openWithFile(f);
        fi.value = '';
      });
    }
    const btnText = $('btnTkbParseText');
    if (btnText) btnText.addEventListener('click', () => openWithText($('tkbPasteText').value));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  global.ScheduleImport = { openWithFile, openWithText, ACCEPT };
})(window);
