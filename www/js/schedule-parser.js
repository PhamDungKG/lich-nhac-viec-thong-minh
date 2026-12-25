/* ==========================================================================
   SCHEDULE-PARSER.JS — BỘ ĐỌC THỜI KHOÁ BIỂU NHIỀU ĐỊNH DẠNG (100% OFFLINE)
   - Excel (.xlsx / .xls / .ods), CSV / TSV, Word (.docx), PDF, văn bản dán, HTML
   - Tự nhận dạng dòng tiêu đề Thứ / Tiết / Giờ / Môn
   - Dạng LƯỚI (cột = Thứ, hàng = Tiết / Khung giờ), dạng XOAY (hàng = Thứ)
     và dạng DANH SÁCH (mỗi dòng 1 mục)
   - Tách ô gộp (merge) của Excel / Word, gộp ô kéo dài nhiều tiết thành 1 mục
   - Nhận Thứ dạng "Thứ 2", "T2", "T.2", "Thứ hai", "Thứ 2 (15/12)", "CN"...
   - Nhận khối nhiều giáo viên ("Giáo viên: ..."), ngày áp dụng ("Có tác dụng 14/12/26")
   Hàm thuần (không đụng DOM) để chạy được cả trong trình duyệt lẫn Node (kiểm thử).
   ========================================================================== */

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScheduleParser = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // KHUNG GIỜ TIẾT HỌC MẶC ĐỊNH (Sáng 07:00, Chiều 13:00 — giống TKB THPT mẫu)
  // ---------------------------------------------------------------------------
  const PERIOD_PRESETS = {
    standard_700: {
      morning: [
        ['07:00', '07:45'], ['08:10', '08:55'], ['09:00', '09:45'], ['09:50', '10:35'], ['10:40', '11:25'],
      ],
      afternoon: [
        ['13:00', '13:45'], ['13:55', '14:40'], ['14:55', '15:40'], ['15:45', '16:30'], ['16:35', '17:20'],
      ],
      evening: [
        ['18:00', '18:45'], ['18:50', '19:35'], ['19:40', '20:25'], ['20:30', '21:15'], ['21:20', '22:05'],
      ],
    },
    standard_715: {
      morning: [
        ['07:15', '08:00'], ['08:05', '08:50'], ['09:05', '09:50'], ['09:55', '10:40'], ['10:45', '11:30'],
      ],
      afternoon: [
        ['13:30', '14:15'], ['14:20', '15:05'], ['15:20', '16:05'], ['16:10', '16:55'], ['17:00', '17:45'],
      ],
      evening: [
        ['18:00', '18:45'], ['18:50', '19:35'], ['19:40', '20:25'], ['20:30', '21:15'], ['21:20', '22:05'],
      ],
    },
  };

  // Khung giờ tự chỉnh (mỗi trường mỗi khác): giờ vào tiết 1 từng buổi + số phút mỗi tiết + phút nghỉ
  const CUSTOM_PERIODS_KEY = 'lnv_custom_periods';
  const DEFAULT_CUSTOM_PERIODS = { morning: '07:00', afternoon: '13:00', evening: '18:00', minutes: 45, brk: 5 };

  function buildPeriods(cfg) {
    const c = { ...DEFAULT_CUSTOM_PERIODS, ...(cfg || {}) };
    const len = Math.max(20, Math.min(120, Number(c.minutes) || 45));
    const brk = Math.max(0, Math.min(60, Number(c.brk) || 0));
    const fmt = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const one = (start) => {
      const mt = String(start || '').match(/^(\d{1,2}):(\d{2})$/);
      let t = mt ? Number(mt[1]) * 60 + Number(mt[2]) : 7 * 60;
      const out = [];
      for (let i = 0; i < 6; i++) {
        out.push([fmt(t), fmt(t + len)]);
        t += len + brk;
      }
      return out;
    };
    return { morning: one(c.morning), afternoon: one(c.afternoon), evening: one(c.evening) };
  }

  function loadCustomPeriods() {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_CUSTOM_PERIODS };
      return { ...DEFAULT_CUSTOM_PERIODS, ...JSON.parse(localStorage.getItem(CUSTOM_PERIODS_KEY) || '{}') };
    } catch (e) {
      return { ...DEFAULT_CUSTOM_PERIODS };
    }
  }

  function setCustomPeriods(cfg, save = true) {
    const c = { ...DEFAULT_CUSTOM_PERIODS, ...(cfg || {}) };
    PERIOD_PRESETS.custom = buildPeriods(c);
    if (save && typeof localStorage !== 'undefined') {
      try { localStorage.setItem(CUSTOM_PERIODS_KEY, JSON.stringify(c)); } catch (e) { /* bỏ qua */ }
    }
    return c;
  }
  setCustomPeriods(loadCustomPeriods(), false);

  const WEEKDAY_LABELS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];

  // ---------------------------------------------------------------------------
  // TIỆN ÍCH CHUỖI
  // ---------------------------------------------------------------------------
  function norm(s) {
    return String(s ?? '')
      .normalize('NFC')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  function fold(s) {
    return String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function oneLine(s) {
    return norm(s).replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // ---------------------------------------------------------------------------
  // NGÀY THÁNG
  // ---------------------------------------------------------------------------
  function normalizeYear(y, fallbackYear) {
    if (y === undefined || y === null || y === '') return fallbackYear || new Date().getFullYear();
    const n = Number(y);
    if (n < 100) return 2000 + n;
    return n;
  }

  function isValidDate(y, m, d) {
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function toISO(y, m, d) {
    return `${y}-${pad2(m)}-${pad2(d)}`;
  }

  function isoWeekdayMonday0(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return (new Date(y, m - 1, d).getDay() + 6) % 7;
  }

  /** Tìm ngày đầu tiên trong chuỗi: 15/12/2026, 15-12-26, 15/12, 2026-12-15 */
  function findDate(text, fallbackYear) {
    const s = String(text ?? '');
    let m = s.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (m) {
      const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
      if (isValidDate(y, mo, d)) return toISO(y, mo, d);
    }
    m = s.match(/(?:^|[^\d.])(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?(?![\d])/);
    if (m) {
      // "1.1+1.2" (phòng) hay "2.2" không phải ngày: chỉ chấp nhận dấu chấm khi có năm
      if (!m[3] && !/\d\/\d/.test(m[0])) return '';
      const d = Number(m[1]); const mo = Number(m[2]);
      const y = normalizeYear(m[3], fallbackYear);
      if (isValidDate(y, mo, d)) return toISO(y, mo, d);
    }
    return '';
  }

  /** Giá trị ô ngày tháng của Excel (số serial) -> ISO */
  function excelSerialToISO(serial) {
    const ms = Math.round((Number(serial) - 25569) * 86400 * 1000);
    const dt = new Date(ms);
    return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  // ---------------------------------------------------------------------------
  // THỨ TRONG TUẦN
  // ---------------------------------------------------------------------------
  const WEEKDAY_WORDS = [
    [/^(?:hai|2)$/, 0], [/^(?:ba|3)$/, 1], [/^(?:tu|4)$/, 2], [/^(?:nam|5)$/, 3],
    [/^(?:sau|6)$/, 4], [/^(?:bay|7)$/, 5],
  ];

  /**
   * Nhận dạng Thứ ở ĐẦU chuỗi. Trả về { weekday, rest, date } hoặc null.
   * strict = true: cả ô chỉ được là Thứ (+ ngày tháng) — dùng cho dòng tiêu đề.
   */
  function matchWeekday(text, opts = {}) {
    const raw = oneLine(text);
    if (!raw) return null;
    const f = fold(raw);
    let m;
    let wd = -1;
    let consumed = 0;

    if ((m = f.match(/^(?:chu\s*nhat|c\.?\s*nhat|cn)(?![a-z0-9])/))) {
      wd = 6; consumed = m[0].length;
    } else if ((m = f.match(/^(?:ngay\s+)?thu\s*[.:\-]?\s*(hai|ba|tu|nam|sau|bay|bay|[2-7])(?![a-z0-9])/))) {
      for (const [re, val] of WEEKDAY_WORDS) if (re.test(m[1])) wd = val;
      consumed = m[0].length;
    } else if ((m = f.match(/^t\s*[.\-]?\s*([2-7])(?![0-9a-z])/))) {
      wd = Number(m[1]) - 2; consumed = m[0].length;
    } else if (/^[A-Za-z]{3}/.test(raw) && (m = f.match(/^(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\.?(?![a-z0-9])/))) {
      wd = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(m[1]); consumed = m[0].length;
    }
    if (wd < 0) return null;

    // fold() giữ nguyên độ dài theo từng ký tự với chuỗi NFC tiếng Việt => cắt được trên raw
    const rest = raw.slice(consumed).trim();
    const dm = rest.match(/^[\s(:\-–,]*(?:ngày\s*)?((?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})|(?:\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?))/i);
    const date = dm ? findDate(dm[1], opts.fallbackYear) : '';
    if (opts.strict) {
      const leftover = fold(rest)
        .replace(/\b(20\d{2})[-/.]\d{1,2}[-/.]\d{1,2}\b/g, '')
        .replace(/\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?/g, '')
        .replace(/\bngay\b|[()[\]\-–:,.\s]/g, '');
      if (leftover.length > 0) return null;
    }
    return { weekday: wd, rest, date };
  }

  /** Thứ từ một ô bất kỳ trong cột "Thứ" của dạng danh sách */
  function parseWeekdayValue(val, fallbackYear) {
    if (val === null || val === undefined) return null;
    if (typeof val === 'number' && val >= 2 && val <= 8 && Number.isInteger(val)) {
      return { weekday: val === 8 ? 6 : val - 2, date: '' };
    }
    const s = oneLine(val);
    if (/^[2-8]$/.test(s)) return { weekday: s === '8' ? 6 : Number(s) - 2, date: '' };
    const w = matchWeekday(s, { fallbackYear });
    if (w) return { weekday: w.weekday, date: w.date };
    const iso = findDate(s, fallbackYear);
    if (iso) return { weekday: isoWeekdayMonday0(iso), date: iso };
    return null;
  }

  // ---------------------------------------------------------------------------
  // GIỜ
  // ---------------------------------------------------------------------------
  /** Excel lưu giờ dạng phân số ngày (0.5 = 12:00) */
  function fractionToHHMM(v) {
    const total = Math.round((Number(v) % 1) * 1440);
    return `${pad2(Math.floor(total / 60) % 24)}:${pad2(total % 60)}`;
  }

  const TIME_RE = /(\d{1,2})\s*(?:(?:giờ|gio|h|g|:)(?:\s*(\d{2}))?|[.](\d{2}))(?:\s*(?:p|phút|phut|'))?(?:\s*(am|pm|sáng|sang|chiều|chieu|tối|toi))?/gi;

  function hm(h, m, ampm) {
    let hh = Number(h);
    const mm = Number(m || 0);
    const ap = fold(ampm || '');
    if ((ap === 'pm' || ap === 'chieu' || ap === 'toi') && hh < 12) hh += 12;
    if (ap === 'am' && hh === 12) hh = 0;
    if (hh > 23 || mm > 59) return '';
    return `${pad2(hh)}:${pad2(mm)}`;
  }

  /** Tất cả mốc giờ trong chuỗi, có vị trí */
  function findTimes(text) {
    const s = String(text ?? '');
    const out = [];
    TIME_RE.lastIndex = 0;
    let m;
    while ((m = TIME_RE.exec(s))) {
      const before = s[m.index - 1] || '';
      // tránh ăn vào mã lớp / số khác: "12A14", "1.1+1.2", ngày "15.12"
      if (/[0-9A-Za-z.,/]/.test(before)) continue;
      const usesDot = m[3] !== undefined;
      if (usesDot) {
        const after = s[m.index + m[0].length] || '';
        if (/[\d.+/]/.test(after)) continue;
        if (!/^\s*(?:-|–|—|đến|den|to)/i.test(s.slice(m.index + m[0].length)) && !/(?:-|–|—|đến|den|to)\s*$/i.test(s.slice(0, m.index))) continue;
      }
      // "giờ" đứng một mình sau số nhỏ ("2 giờ") vẫn là giờ; còn "h" phải sát số
      const after = s[m.index + m[0].length] || '';
      if (!m[2] && !m[3] && /[A-Za-z0-9À-ỹ]/.test(after)) continue; // "9G2", "10Hà" không phải giờ
      const t = hm(m[1], m[2] || m[3], m[4]);
      if (!t) continue;
      out.push({ time: t, index: m.index, length: m[0].length, raw: m[0] });
    }
    return out;
  }

  /** Khoảng giờ "7h-8h30", "13:00 - 13:45", "Từ 13h45-16h45", "từ 16h" */
  function parseTimeRange(text) {
    const s = String(text ?? '');
    const times = findTimes(s);
    if (!times.length) return null;
    const first = times[0];
    let end = '';
    if (times.length >= 2) {
      const between = s.slice(first.index + first.length, times[1].index);
      if (/^\s*(?:-|–|—|~|đến|den|to|>|→)\s*$/i.test(between)) end = times[1].time;
    }
    let start = first.time;
    // Không ai học lúc 1-5 giờ sáng: "1h30-3h" => 13:30-15:00
    const h0 = Number(start.slice(0, 2));
    if (h0 >= 1 && h0 < 6) start = `${pad2(h0 + 12)}${start.slice(2)}`;
    if (end && Number(end.slice(0, 2)) >= 1 && Number(end.slice(0, 2)) < 6) end = `${pad2(Number(end.slice(0, 2)) + 12)}${end.slice(2)}`;
    if (end) {
      // "1h30-3h" buổi chiều viết tắt: nếu giờ kết thúc nhỏ hơn bắt đầu thì cộng 12 cho cả hai
      if (end < start && Number(end.slice(0, 2)) < 12) {
        end = `${pad2(Number(end.slice(0, 2)) + 12)}${end.slice(2)}`;
      }
    }
    const lastUsed = end ? times[1] : first;
    return {
      start,
      end,
      matchStart: first.index,
      matchEnd: lastUsed.index + lastUsed.length,
    };
  }

  function addMinutes(hhmm, mins) {
    const [h, m] = hhmm.split(':').map(Number);
    const t = h * 60 + m + mins;
    return `${pad2(Math.floor(t / 60) % 24)}:${pad2(t % 60)}`;
  }

  /** Giờ ở ô cột "Giờ bắt đầu" (số Excel, Date, chuỗi) */
  function parseTimeValue(val) {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date) return `${pad2(val.getHours())}:${pad2(val.getMinutes())}`;
    if (typeof val === 'number') {
      if (val >= 0 && val < 1) return fractionToHHMM(val);
      if (val >= 1 && val < 24 && Number.isInteger(val)) return `${pad2(val)}:00`;
      if (val > 1 && val % 1 !== 0) return fractionToHHMM(val);
      return '';
    }
    const s = oneLine(val);
    if (/^\d{1,2}$/.test(s) && Number(s) < 24) return `${pad2(s)}:00`;
    const r = parseTimeRange(s);
    if (r) return r.start;
    const m = s.match(/^(\d{1,2})[.](\d{2})$/);
    if (m) return hm(m[1], m[2]);
    return '';
  }

  // ---------------------------------------------------------------------------
  // NHÃN HÀNG / CỘT (Tiết, Ca, Buổi, Khung giờ)
  // ---------------------------------------------------------------------------
  function detectSession(text) {
    const f = fold(text);
    if (/\b(sang|morning|am)\b/.test(f)) return 'morning';
    if (/\b(chieu|afternoon)\b/.test(f)) return 'afternoon';
    if (/\b(toi|evening|dem)\b/.test(f)) return 'evening';
    return '';
  }

  /**
   * Phân tích nhãn hàng: "1", "Tiết 3", "Chiều 2", "Ca tối 1", "7h-8h30", "Sáng", "17h45-19h15"
   * Trả về { period, session, start, end, label } hoặc null nếu không phải nhãn.
   */
  function parseRowLabel(text) {
    const raw = oneLine(text);
    if (!raw) return null;
    const f = fold(raw);
    if (f.length > 40) return null;
    const out = { period: 0, session: detectSession(raw), start: '', end: '', label: raw };
    const tr = parseTimeRange(raw);
    if (tr) { out.start = tr.start; out.end = tr.end; }
    let m = f.match(/^(?:tiet|t\.?|period|p\.?)?\s*(\d{1,2})$/);
    if (m && !tr) { out.period = Number(m[1]); return out.period > 0 && out.period <= 15 ? out : null; }
    m = f.match(/(?:tiet|ca|kip|period|buoi\s+(?:sang|chieu|toi)|sang|chieu|toi)\s*(?:sang|chieu|toi)?\s*(\d{1,2})\b/);
    if (m) out.period = Number(m[1]);
    if (out.period || out.start || out.session) {
      if (!out.period && !out.start && f.length > 18) return null;
      return out;
    }
    if (/^(?:dau gio|ra choi|nghi|giai lao)/.test(f)) return { ...out, skip: true };
    return null;
  }

  function periodTimes(period, session, periods) {
    const preset = periods || PERIOD_PRESETS.standard_700;
    let p = Number(period);
    let ses = session === 'evening' ? (preset.evening ? 'evening' : 'afternoon') : session === 'afternoon' ? 'afternoon' : 'morning';
    if (!session && p > preset.morning.length) { // đánh số liên tục 1..10
      p -= preset.morning.length;
      ses = 'afternoon';
    }
    const row = preset[ses][p - 1];
    if (!row) return null;
    return { start: row[0], end: row[1], session: ses, period: p };
  }

  function periodLabel(period, session) {
    if (!period) return '';
    const ses = session === 'afternoon' ? ' (Chiều)' : session === 'evening' ? ' (Tối)' : session === 'morning' ? ' (Sáng)' : '';
    return `Tiết ${period}${ses}`;
  }

  // ---------------------------------------------------------------------------
  // TÁCH NỘI DUNG Ô
  // ---------------------------------------------------------------------------
  /**
   * Từ nội dung 1 ô -> { title, subtitle, start, end }.
   * - Giờ ghi trong ô ("Từ 13h45-16h45", "Từ 16h") ghi đè giờ của hàng.
   * - Nhiều dòng trong ô (nhiều lớp cùng ca) nối bằng " • ".
   */
  function splitCellContent(text) {
    let s = norm(text);
    if (!s) return null;
    let start = '';
    let end = '';
    // tìm mốc giờ có chữ "Từ"/"lúc" phía trước hoặc dạng khoảng "13h45-16h45"
    const times = findTimes(s);
    for (const t of times) {
      const sub = parseTimeRange(s.slice(t.index));
      if (!sub) continue;
      const absStart = t.index + sub.matchStart;
      const absEnd = t.index + sub.matchEnd;
      const pre = s.slice(Math.max(0, absStart - 8), absStart);
      const isFrom = /(?:từ|tu|lúc|luc|bắt đầu|bat dau)\s*$/i.test(pre);
      if (isFrom || sub.end) {
        start = sub.start; end = sub.end;
        s = (s.slice(0, absStart).replace(/(?:từ|tu|lúc|luc|bắt đầu|bat dau)\s*$/i, '') + ' ' + s.slice(absEnd)).trim();
        break;
      }
    }
    const lines = s.split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!lines.length) return null;
    const title = lines.join(' • ').replace(/^[-–•.,:;\s]+|[-–•,:;\s]+$/g, '');
    if (!title || title.length < 2 || /^[-–—.x/\\]+$/i.test(title)) return null;
    return { title, start, end };
  }

  // ---------------------------------------------------------------------------
  // CÁC DÒNG THÔNG TIN KÈM THEO (Giáo viên, Có tác dụng, Buổi sáng/chiều)
  // ---------------------------------------------------------------------------
  function parseMetaRow(cells, fallbackYear) {
    const nonEmpty = cells.map(oneLine).filter(Boolean);
    if (!nonEmpty.length || nonEmpty.length > 4) return null;
    const joined = nonEmpty.join(' ');
    const f = fold(joined);
    const meta = {};
    let m = joined.match(/(?:giáo\s*viên|giao\s*vien|gv|họ\s*tên|ho\s*ten|teacher)\s*[:.\-]?\s*(.*)$/i);
    if (m && /^(?:giao vien|gv|ho ten|teacher)/.test(f)) {
      const name = m[1].replace(/[:\-–]+/g, ' ').trim();
      if (name && name.length < 60) meta.teacher = name;
    }
    if (/(co tac dung|ap dung|hieu luc|tu ngay|effective)/.test(f)) {
      const d = findDate(joined, fallbackYear);
      if (d) meta.effectiveFrom = d;
    }
    if (/^buoi\s+(sang|chieu|toi)$|^(sang|chieu|toi)$/.test(f)) meta.session = detectSession(joined);
    return Object.keys(meta).length ? meta : null;
  }

  // ---------------------------------------------------------------------------
  // DẠNG DANH SÁCH: ánh xạ tiêu đề cột
  // ---------------------------------------------------------------------------
  const HEADER_RULES = [
    ['ppct_order', /tiet thu trong tuan|thu tu tiet ppct/],
    ['ppct_grade', /khoi ppct|^khoi$/],
    ['group_type', /^nhom lich|loai lich|^nhom$/],
    ['place_label', /ten don vi|don vi|co so|noi lam|^truong$|^noi$/],
    ['date', /^ngay|^date|ngay thang/],
    ['weekday', /^thu(?: trong tuan| \/ ngay|\/ngay)?$|^thu\b(?!.*tiet)|^weekday|^day$/],
    ['start_time', /gio bat dau|bat dau|^tu gio|^start|gio vao/],
    ['end_time', /gio ket thuc|ket thuc|^den gio|^end|gio ra/],
    ['time', /^gio|^thoi gian|khung gio|^time/],
    ['period', /^tiet|^ca\b|^buoi|^kip|^period|tiet \/ ca/],
    ['title', /noi dung|^mon|^lop|cong viec|hoat dong|^subject|^ten (?:mon|lop|cong viec)|^viec/],
    ['location', /dia diem|^phong|^location|^room/],
    ['subtitle', /ghi chu|chi tiet|^note/],
    ['teacher', /giao vien|^gv\b/],
  ];

  function mapHeaderRow(cells) {
    const map = {};
    let nonEmpty = 0;
    let mapped = 0;
    let bad = false;
    cells.forEach((c, idx) => {
      const f = fold(oneLine(c));
      if (!f) return;
      nonEmpty++;
      // ô tiêu đề không chứa số (trừ "YYYY-MM-DD") và không quá dài
      if (f.length > 50 || /\d/.test(f.replace(/yyyy|mm|dd/g, ''))) { if (/\d/.test(f)) bad = true; return; }
      for (const [key, re] of HEADER_RULES) {
        if (re.test(f)) {
          if (map[key] === undefined) { map[key] = idx; mapped++; }
          break;
        }
      }
    });
    if (bad && mapped < 4) return {};
    if (nonEmpty && mapped / nonEmpty < 0.5) return {};
    return map;
  }

  function looksLikeListHeader(map) {
    const hasWhen = map.weekday !== undefined || map.date !== undefined;
    const hasWhat = map.title !== undefined;
    const hasTime = map.start_time !== undefined || map.time !== undefined || map.period !== undefined;
    return hasWhen && hasWhat && (hasTime || Object.keys(map).length >= 3);
  }

  function parseGroupType(val) {
    const f = fold(val);
    if (!f) return '';
    if (/trung tam|day them|secondary|ca phu|buoi toi/.test(f)) return 'secondary';
    if (/ca nhan|personal|rieng|co so khac|lich thi/.test(f)) return 'personal';
    if (/truong|chinh|primary|co quan/.test(f)) return 'primary';
    return '';
  }

  function parseListBlock(grid, headerRow, map, ctx) {
    const items = [];
    let lastWeekday = null;
    let lastDate = '';
    for (let r = headerRow + 1; r < grid.length; r++) {
      const row = grid[r] || [];
      const cell = (k) => (map[k] !== undefined ? row[map[k]] : '');
      const titleRaw = norm(cell('title'));
      // Gặp dòng tiêu đề mới -> dừng khối
      const maybeHeader = mapHeaderRow(row.map((x) => oneLine(x)));
      if (looksLikeListHeader(maybeHeader) && Object.keys(maybeHeader).length >= 3 && !titleRaw.match(/\d/)) break;
      if (!titleRaw) continue;
      if (/^(?:ví dụ|vi du)\s*:/i.test(titleRaw) && ctx.skipExamples) continue;

      let weekday = null;
      let date = '';
      if (map.date !== undefined) {
        const dv = cell('date');
        if (typeof dv === 'number' && dv > 30000) date = excelSerialToISO(dv);
        else if (dv instanceof Date) date = toISO(dv.getFullYear(), dv.getMonth() + 1, dv.getDate());
        else date = findDate(oneLine(dv), ctx.fallbackYear);
        if (date) weekday = isoWeekdayMonday0(date);
      }
      if (weekday === null && map.weekday !== undefined) {
        const w = parseWeekdayValue(cell('weekday'), ctx.fallbackYear);
        if (w) { weekday = w.weekday; date = date || w.date; }
      }
      if (weekday === null) {
        // ô Thứ bị gộp (để trống) => dùng Thứ của dòng trên
        if (lastWeekday === null) continue;
        weekday = lastWeekday;
        date = date || (map.date !== undefined ? lastDate : '');
      }
      lastWeekday = weekday;
      lastDate = date;

      let start = parseTimeValue(cell('start_time'));
      let end = parseTimeValue(cell('end_time'));
      if (!start && map.time !== undefined) {
        const tv = cell('time');
        const tr = typeof tv === 'number' ? { start: parseTimeValue(tv), end: '' } : parseTimeRange(oneLine(tv));
        if (tr) { start = tr.start; end = end || tr.end; }
      }
      const pRaw = oneLine(cell('period'));
      let pLabel = pRaw;
      if (!start && pRaw) {
        const lab = parseRowLabel(pRaw);
        if (lab) {
          if (lab.start) { start = lab.start; end = end || lab.end; }
          else if (lab.period) {
            const pt = periodTimes(lab.period, lab.session || ctx.session, ctx.periods);
            if (pt) { start = pt.start; end = end || pt.end; pLabel = pRaw || periodLabel(pt.period, pt.session); }
          }
        }
      }
      const content = splitCellContent(titleRaw);
      if (content && content.start && !start) { start = content.start; end = end || content.end; }

      const gtype = parseGroupType(cell('group_type')) || ctx.groupType || '';
      items.push(makeItem({
        weekday,
        task_date: date,
        hasExplicitDate: !!date && map.date !== undefined,
        period_label: pLabel,
        start_time: start,
        end_time: end,
        title: content ? content.title : oneLine(titleRaw),
        location: oneLine(cell('location')),
        subtitle: oneLine(cell('subtitle')),
        group_type: gtype,
        place_label: oneLine(cell('place_label')),
        teacher: oneLine(cell('teacher')) || ctx.teacher || '',
        ppct_grade: parseInt(cell('ppct_grade'), 10) || 0,
        ppct_order: parseInt(cell('ppct_order'), 10) || 0,
        source: 'list',
      }));
    }
    return items;
  }

  function makeItem(o) {
    const it = {
      weekday: Number(o.weekday) || 0,
      task_date: o.task_date || '',
      hasExplicitDate: !!o.hasExplicitDate,
      period_label: o.period_label || '',
      start_time: o.start_time || '',
      end_time: o.end_time || '',
      title: o.title || '',
      location: o.location || '',
      subtitle: o.subtitle || '',
      group_type: o.group_type || '',
      place_label: o.place_label || '',
      teacher: o.teacher || '',
      ppct_grade: o.ppct_grade || 0,
      ppct_order: o.ppct_order || 0,
      source: o.source || '',
    };
    if (it.start_time && !it.end_time && o.defaultDuration) it.end_time = addMinutes(it.start_time, o.defaultDuration);
    it.needs_review = !it.start_time;
    return it;
  }

  // ---------------------------------------------------------------------------
  // DẠNG LƯỚI
  // ---------------------------------------------------------------------------
  /** Dòng tiêu đề lưới: >= 2 ô là Thứ (chặt). Trả về { cols: {c: {weekday,date}}, minCol } */
  function findDayHeader(row, fallbackYear) {
    const cols = {};
    let count = 0;
    const seen = new Set();
    (row || []).forEach((cell, c) => {
      const w = matchWeekday(cell, { strict: true, fallbackYear });
      if (w) { cols[c] = { weekday: w.weekday, date: w.date }; count++; seen.add(w.weekday); }
    });
    if (count >= 2 && seen.size >= 2) {
      const keys = Object.keys(cols).map(Number);
      return { cols, minCol: Math.min(...keys), maxCol: Math.max(...keys) };
    }
    return null;
  }

  function parseGridBlock(grid, origin, h, header, ctx, stopRows) {
    const items = [];
    const labelCol = (() => {
      for (let c = header.minCol - 1; c >= 0; c--) {
        // cột nhãn = cột gần nhất bên trái có nhãn Tiết/giờ ở các hàng dưới
        let hits = 0;
        for (let r = h + 1; r < Math.min(grid.length, h + 14); r++) if (parseRowLabel((grid[r] || [])[c])) hits++;
        if (hits >= 1) return c;
      }
      return header.minCol > 0 ? 0 : -1;
    })();

    let session = ctx.session || detectSession(labelCol >= 0 ? (grid[h] || [])[labelCol] : '');
    let lastLabel = null;
    const lastItemByCol = {};
    let blankRun = 0;

    for (let r = h + 1; r < grid.length; r++) {
      if (stopRows.has(r)) break;
      const row = grid[r] || [];
      const meta = parseMetaRow(row, ctx.fallbackYear);
      if (meta && (meta.teacher || meta.session)) break;

      const dayCells = Object.keys(header.cols).map(Number).filter((c) => oneLine(row[c]));
      const labRaw = labelCol >= 0 ? row[labelCol] : '';
      const lab = parseRowLabel(labRaw);

      if (!dayCells.length) {
        if (!oneLine(labRaw)) { blankRun++; if (blankRun >= 3) break; }
        else if (lab) lastLabel = lab;
        continue;
      }
      blankRun = 0;
      if (lab && lab.skip) continue;
      let useLab = lab;
      if (!useLab) {
        if (oneLine(labRaw) && labelCol >= 0) {
          // nhãn lạ (vd. "Sáng") => coi như nhãn buổi
          const s = detectSession(labRaw);
          if (s) { session = s; useLab = { period: 0, session: s, start: '', end: '', label: oneLine(labRaw) }; }
        }
        if (!useLab) useLab = lastLabel; // ô nhãn bị gộp / để trống => hàng phụ của khung giờ trên
      }
      lastLabel = useLab || lastLabel;

      let rowStart = '';
      let rowEnd = '';
      let pLabel = '';
      if (useLab) {
        pLabel = useLab.label;
        if (useLab.start) { rowStart = useLab.start; rowEnd = useLab.end; }
        else if (useLab.period && !/^(?:sang|chieu|toi|ca)/.test(fold(useLab.label))) {
          const pt = periodTimes(useLab.period, useLab.session || session, ctx.periods);
          if (pt) { rowStart = pt.start; rowEnd = pt.end; pLabel = periodLabel(pt.period, pt.session); }
        }
      }

      for (const c of dayCells) {
        const content = splitCellContent(row[c]);
        if (!content) continue;
        const day = header.cols[c];
        const org = origin && origin[r] ? origin[r][c] : null;
        const prev = lastItemByCol[c];
        if (org && prev && prev.origin === org) {
          // ô gộp dọc kéo dài nhiều tiết => nối giờ kết thúc
          if (!content.start && rowEnd) prev.item.end_time = rowEnd;
          continue;
        }
        const start = content.start || rowStart;
        const end = content.start ? content.end || (content.start === rowStart ? rowEnd : '') : rowEnd;
        const it = makeItem({
          weekday: day.weekday,
          task_date: day.date,
          hasExplicitDate: !!day.date,
          period_label: pLabel,
          start_time: start,
          end_time: end,
          title: content.title,
          teacher: ctx.teacher || '',
          group_type: ctx.groupType || '',
          source: 'grid',
        });
        items.push(it);
        lastItemByCol[c] = { origin: org, item: it };
      }
    }
    return items;
  }

  /** Dạng xoay: cột đầu = Thứ, dòng tiêu đề = Tiết / Khung giờ */
  function parseTransposedGrid(grid, ctx) {
    const items = [];
    const width = Math.max(0, ...grid.map((r) => (r || []).length));
    for (let c = 0; c < Math.min(width, 3); c++) {
      const dayRows = [];
      grid.forEach((row, r) => {
        const w = matchWeekday((row || [])[c], { strict: true, fallbackYear: ctx.fallbackYear });
        if (w) dayRows.push({ r, ...w });
      });
      if (dayRows.length < 2) continue;
      // dòng tiêu đề = dòng gần nhất phía trên có >= 2 nhãn tiết/giờ
      let hRow = -1;
      let colLabels = {};
      for (let r = dayRows[0].r - 1; r >= Math.max(0, dayRows[0].r - 5); r--) {
        const labs = {};
        (grid[r] || []).forEach((cell, cc) => {
          if (cc <= c) return;
          const lab = parseRowLabel(cell);
          if (lab && !lab.skip) labs[cc] = lab;
        });
        if (Object.keys(labs).length >= 2) { hRow = r; colLabels = labs; break; }
      }
      if (hRow < 0) continue;
      let current = null;
      for (let r = hRow + 1; r < grid.length; r++) {
        const row = grid[r] || [];
        const w = matchWeekday(row[c], { strict: true, fallbackYear: ctx.fallbackYear });
        if (w) current = w;
        else if (oneLine(row[c])) continue;
        if (!current) continue;
        for (const ccStr of Object.keys(colLabels)) {
          const cc = Number(ccStr);
          const content = splitCellContent(row[cc]);
          if (!content) continue;
          const lab = colLabels[cc];
          let start = lab.start; let end = lab.end; let pLabel = lab.label;
          if (!start && lab.period) {
            const pt = periodTimes(lab.period, lab.session || ctx.session, ctx.periods);
            if (pt) { start = pt.start; end = pt.end; pLabel = periodLabel(pt.period, pt.session); }
          }
          items.push(makeItem({
            weekday: current.weekday,
            task_date: current.date,
            hasExplicitDate: !!current.date,
            period_label: pLabel,
            start_time: content.start || start,
            end_time: content.start ? content.end : end,
            title: content.title,
            teacher: ctx.teacher || '',
            group_type: ctx.groupType || '',
            source: 'transposed',
          }));
        }
      }
      if (items.length) return items;
    }
    return items;
  }

  // ---------------------------------------------------------------------------
  // CHUẨN HOÁ LƯỚI TỪ OCR (ảnh chụp): dòng không kẻ khung bị dồn vào 1 ô,
  // chữ "Thứ 3" đọc sai thành "Thịr 3", số tiết "1" đọc thành "Ị", "L", "J"...
  // ---------------------------------------------------------------------------
  function lenientWeekday(text) {
    const f = fold(text).replace(/[§$]/g, '5').replace(/[|!]/g, '1');
    if (/^(?:chu\s*nhat|cn)\b/.test(f)) return 6;
    const m = f.match(/^(?:th\S{0,2}|t)\s*[.:]?\s*([2-7])\b/);
    if (m) return Number(m[1]) - 2;
    const w = matchWeekday(text, { strict: true });
    return w ? w.weekday : -1;
  }

  function looksLikeWeekdayToken(text) {
    return /^(?:th\S{0,2}|t)\s*\S?$/i.test(fold(text)) || lenientWeekday(text) >= 0;
  }

  function normalizeOcrGrid(grid) {
    const out = [];
    for (const row of grid) {
      const cells = row.map((c) => String(c ?? '').split('\n').map((x) => x.trim()).filter(Boolean));
      const lastLines = cells.map((ls) => (ls.length ? ls[ls.length - 1] : ''));
      const anchors = [];
      lastLines.forEach((t, c) => { const w = lenientWeekday(t); if (w >= 0) anchors.push({ c, w }); });
      if (anchors.length < 2) { out.push(row); continue; }
      // các dòng phía trên dòng tiêu đề (Giáo viên / Có tác dụng / Buổi ...) tách thành hàng riêng
      const maxPre = Math.max(0, ...cells.map((ls, c) => ls.length - (looksLikeWeekdayToken(lastLines[c]) ? 1 : 0)));
      for (let i = 0; i < maxPre; i++) {
        out.push(cells.map((ls, c) => {
          const pre = looksLikeWeekdayToken(lastLines[c]) ? ls.slice(0, -1) : ls;
          return pre[i] || '';
        }));
      }
      // dòng tiêu đề: suy Thứ theo vị trí cột từ các ô đọc được
      const a0 = anchors[0];
      const width = row.length;
      const hdr = Array(width).fill('');
      for (let c = 1; c < width; c++) {
        const wd = a0.w + (c - a0.c);
        if (wd < 0 || wd > 6) continue;
        const own = anchors.find((x) => x.c === c);
        hdr[c] = WEEKDAY_LABELS[own ? own.w : wd];
      }
      out.push(hdr);
    }
    // cột nhãn tiết: thay ký tự đọc sai bằng số thứ tự liên tiếp
    let counter = -1;
    for (let r = 0; r < out.length; r++) {
      const row = out[r];
      if (findDayHeader(row)) { counter = 0; continue; }
      if (counter < 0) continue;
      const lab = oneLine(row[0]);
      const meta = parseMetaRow(row);
      if (meta && (meta.teacher || meta.session)) { counter = -1; continue; }
      const hasBody = row.slice(1).some((x) => oneLine(x));
      const pr = parseRowLabel(lab);
      if (pr && pr.period && !pr.start) { counter = pr.period; continue; }
      if (pr && pr.start) continue;
      if (lab.length <= 2 && (hasBody || lab)) {
        counter++;
        if (counter <= 10) out[r] = [String(counter), ...row.slice(1)];
      }
    }
    return out;
  }

  /**
   * HÀM CHÍNH: phân tích 1 bảng 2 chiều (đã điền ô gộp).
   * grid: mảng hàng, mỗi hàng mảng ô (chuỗi / số / Date)
   * origin: (tuỳ chọn) mảng cùng kích thước, mã ô gốc của vùng gộp ("r:c")
   */
  function parseGrid(grid, opts = {}, origin = null) {
    const ctx = {
      fallbackYear: opts.fallbackYear || new Date().getFullYear(),
      periods: opts.periods || PERIOD_PRESETS[opts.periodPreset] || PERIOD_PRESETS.standard_700,
      groupType: opts.groupType || '',
      skipExamples: opts.skipExamples !== false,
      teacher: '',
      session: '',
    };
    const meta = { teachers: [], effectiveFrom: '', formats: new Set(), warnings: [] };
    const items = [];
    let rows = grid.map((r) => (r || []).map((c) => (typeof c === 'string' ? norm(c) : c)));
    if (opts.ocr) { rows = normalizeOcrGrid(rows); origin = null; }

    // 1) Dạng danh sách
    const listHeaders = [];
    for (let r = 0; r < rows.length; r++) {
      const map = mapHeaderRow(rows[r].map((x) => oneLine(x)));
      if (looksLikeListHeader(map)) listHeaders.push({ r, map });
    }

    // 2) Dạng lưới: duyệt tuần tự để giữ ngữ cảnh Giáo viên / Buổi / Ngày áp dụng
    const headerRows = new Set();
    const dayHeaders = {};
    rows.forEach((row, r) => {
      if (listHeaders.some((h) => h.r === r)) return;
      const hd = findDayHeader(row, ctx.fallbackYear);
      if (hd) { headerRows.add(r); dayHeaders[r] = hd; }
    });

    if (listHeaders.length && !headerRows.size) {
      for (const lh of listHeaders) {
        items.push(...parseListBlock(rows, lh.r, lh.map, ctx));
      }
      meta.formats.add('list');
    } else if (headerRows.size) {
      for (let r = 0; r < rows.length; r++) {
        const m = parseMetaRow(rows[r], ctx.fallbackYear);
        if (m) {
          if (m.teacher) {
            ctx.teacher = m.teacher;
            ctx.session = '';
            if (!meta.teachers.includes(m.teacher)) meta.teachers.push(m.teacher);
          }
          if (m.effectiveFrom) { meta.effectiveFrom = meta.effectiveFrom || m.effectiveFrom; }
          if (m.session) ctx.session = m.session;
        }
        if (headerRows.has(r)) {
          const blockItems = parseGridBlock(rows, origin, r, dayHeaders[r], ctx, headerRows);
          items.push(...blockItems);
          meta.formats.add('grid');
        }
      }
    } else {
      const t = parseTransposedGrid(rows, ctx);
      if (t.length) { items.push(...t); meta.formats.add('transposed'); }
    }

    // Dò thêm ngày áp dụng ở bất cứ đâu nếu chưa có
    if (!meta.effectiveFrom) {
      for (const row of rows.slice(0, 30)) {
        const m = parseMetaRow(row, ctx.fallbackYear);
        if (m && m.effectiveFrom) { meta.effectiveFrom = m.effectiveFrom; break; }
      }
    }
    return { items, meta };
  }

  // ---------------------------------------------------------------------------
  // VĂN BẢN TỰ DO (dán từ Zalo / tin nhắn / đoạn văn trong Word / PDF không kẻ bảng)
  // ---------------------------------------------------------------------------
  function parseText(text, opts = {}) {
    const src = String(text ?? '').replace(/\r\n?/g, '\n');
    const lines = src.split('\n');
    // Dán từ Excel / Google Sheets => có dấu Tab => chuyển thành lưới
    const tabLines = lines.filter((l) => l.includes('\t')).length;
    if (tabLines >= 2) {
      const grid = lines.map((l) => l.split('\t'));
      const res = parseGrid(grid, opts);
      if (res.items.length) return res;
    }
    // CSV dán vào
    const semi = lines.filter((l) => (l.match(/[;,]/g) || []).length >= 3).length;
    if (semi >= 2 && semi >= lines.filter((l) => l.trim()).length * 0.6) {
      const grid = lines.map((l) => splitCsvLine(l, l.includes(';') ? ';' : ','));
      const res = parseGrid(grid, opts);
      if (res.items.length) return res;
    }

    const fallbackYear = opts.fallbackYear || new Date().getFullYear();
    const periods = opts.periods || PERIOD_PRESETS[opts.periodPreset] || PERIOD_PRESETS.standard_700;
    const items = [];
    const meta = { teachers: [], effectiveFrom: '', formats: new Set(['text']), warnings: [] };
    let curDay = null;
    let session = '';
    let teacher = '';

    for (const rawLine of lines) {
      let line = oneLine(rawLine).replace(/^[-•*+·●▪►✔✅📌🔹\d]+[.)]\s+(?=\D)/u, '').replace(/^[-•*·●▪►]\s*/u, '');
      if (!line) continue;
      const m = parseMetaRow([line], fallbackYear);
      if (m) {
        if (m.teacher) { teacher = m.teacher; if (!meta.teachers.includes(teacher)) meta.teachers.push(teacher); }
        if (m.effectiveFrom) meta.effectiveFrom = meta.effectiveFrom || m.effectiveFrom;
        if (m.session) session = m.session;
        if (m.teacher || m.session || /^(co tac dung|ap dung)/.test(fold(line))) continue;
      }
      const w = matchWeekday(line, { fallbackYear });
      if (w) {
        curDay = { weekday: w.weekday, date: w.date };
        line = w.rest.replace(/^[\s:\-–—,(]*(?:ngày\s*)?\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?\s*\)?/i, '').replace(/^[\s:\-–—,.)]+/, '');
        session = detectSession(line.slice(0, 12)) || session;
        if (!line) continue;
      } else {
        const iso = findDate(line.slice(0, 14), fallbackYear);
        if (iso && /^\s*(?:ngày\s*)?\d{1,2}[/\-.]\d{1,2}/i.test(line)) {
          curDay = { weekday: isoWeekdayMonday0(iso), date: iso };
          line = line.replace(/^\s*(?:ngày\s*)?\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?/i, '').replace(/^[\s:\-–—,.)]+/, '');
          if (!line) continue;
        }
      }
      if (!curDay) continue;
      const s0 = detectSession(line.slice(0, 10));
      if (s0 && /^(?:buổi\s*)?(?:sáng|chiều|tối)\s*[:\-–]?\s*$/i.test(line)) { session = s0; continue; }

      const parts = line.split(/\s*[;|]\s*/).filter(Boolean);
      for (let part of parts) {
        let start = ''; let end = ''; let pLabel = '';
        const tr = parseTimeRange(part);
        if (tr && tr.matchStart < 12) {
          start = tr.start; end = tr.end;
          part = (part.slice(0, tr.matchStart).replace(/(?:từ|tu|lúc|luc)\s*$/i, '') + ' ' + part.slice(tr.matchEnd)).trim();
        }
        const pm = part.match(/^(?:tiết|tiet|t\.)\s*(\d{1,2})(?:\s*(?:[-–,&]|và|den|đến)\s*(\d{1,2}))?\s*(?:\(?\s*(sáng|chiều|tối)\s*\)?)?/i);
        if (pm) {
          const ses = pm[3] ? detectSession(pm[3]) : session;
          const p1 = periodTimes(Number(pm[1]), ses, periods);
          const p2 = pm[2] ? periodTimes(Number(pm[2]), ses, periods) : null;
          if (p1 && !start) { start = p1.start; end = (p2 || p1).end; }
          pLabel = pm[2] ? `Tiết ${pm[1]}-${pm[2]}` : periodLabel(Number(pm[1]), p1 ? p1.session : ses);
          part = part.slice(pm[0].length);
        }
        const title = part.replace(/^[\s:\-–—,.]+|[\s:\-–—,.]+$/g, '').trim();
        if (!title || title.length < 2) continue;
        items.push(makeItem({
          weekday: curDay.weekday,
          task_date: curDay.date,
          hasExplicitDate: !!curDay.date,
          period_label: pLabel,
          start_time: start,
          end_time: end,
          title,
          teacher,
          group_type: opts.groupType || '',
          source: 'text',
        }));
      }
    }
    return { items, meta };
  }

  function splitCsvLine(line, sep) {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }

  // ---------------------------------------------------------------------------
  // EXCEL / CSV / ODS / HTML qua SheetJS (điền ô gộp)
  // ---------------------------------------------------------------------------
  function sheetToGrid(XLSX, ws) {
    if (!ws || !ws['!ref']) return { grid: [], origin: [] };
    const range = XLSX.utils.decode_range(ws['!ref']);
    const nR = Math.min(range.e.r - range.s.r + 1, 3000);
    const nC = Math.min(range.e.c - range.s.c + 1, 80);
    const grid = Array.from({ length: nR }, () => Array(nC).fill(''));
    const origin = Array.from({ length: nR }, () => Array(nC).fill(null));
    for (let r = 0; r < nR; r++) {
      for (let c = 0; c < nC; c++) {
        const addr = XLSX.utils.encode_cell({ r: r + range.s.r, c: c + range.s.c });
        const cell = ws[addr];
        if (!cell) continue;
        let v = '';
        if (cell.t === 'n') {
          const isDateFmt = cell.z && XLSX.SSF && XLSX.SSF.is_date && XLSX.SSF.is_date(cell.z);
          if (isDateFmt && cell.v < 1) v = fractionToHHMM(cell.v);
          else if (isDateFmt && cell.v % 1 === 0) v = excelSerialToISO(cell.v);
          else if (isDateFmt) v = cell.w || String(cell.v);
          else v = cell.v;
        } else if (cell.t === 'd' && cell.v instanceof Date) {
          v = cell.v;
        } else if (cell.t === 'b') {
          v = cell.v ? 'Có' : 'Không';
        } else {
          v = cell.w !== undefined && cell.t !== 's' ? cell.w : (cell.v ?? '');
        }
        grid[r][c] = typeof v === 'string' ? norm(v) : v;
      }
    }
    for (const mg of ws['!merges'] || []) {
      const r0 = mg.s.r - range.s.r; const c0 = mg.s.c - range.s.c;
      if (r0 < 0 || c0 < 0 || r0 >= nR || c0 >= nC) continue;
      const val = grid[r0][c0];
      const key = `${r0}:${c0}`;
      for (let r = r0; r <= Math.min(mg.e.r - range.s.r, nR - 1); r++) {
        for (let c = c0; c <= Math.min(mg.e.c - range.s.c, nC - 1); c++) {
          grid[r][c] = val;
          origin[r][c] = key;
        }
      }
    }
    return { grid, origin };
  }

  function parseWorkbook(XLSX, wb, opts = {}) {
    const all = { items: [], meta: { teachers: [], effectiveFrom: '', formats: new Set(), warnings: [] } };
    for (const name of wb.SheetNames) {
      const { grid, origin } = sheetToGrid(XLSX, wb.Sheets[name]);
      if (!grid.length) continue;
      const res = parseGrid(grid, opts, origin);
      res.items.forEach((it) => { it.sheet = name; });
      mergeResult(all, res);
    }
    return all;
  }

  function mergeResult(all, res) {
    all.items.push(...res.items);
    for (const t of res.meta.teachers) if (!all.meta.teachers.includes(t)) all.meta.teachers.push(t);
    if (!all.meta.effectiveFrom && res.meta.effectiveFrom) all.meta.effectiveFrom = res.meta.effectiveFrom;
    res.meta.formats.forEach((f) => all.meta.formats.add(f));
    all.meta.warnings.push(...res.meta.warnings);
  }

  // ---------------------------------------------------------------------------
  // WORD (.docx) — đọc word/document.xml, giữ bảng + ô gộp (gridSpan / vMerge)
  // ---------------------------------------------------------------------------
  function decodeXmlEntities(s) {
    return s
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&amp;/g, '&');
  }

  /**
   * Chuyển document.xml thành các khối theo thứ tự: { type:'p', text } | { type:'table', grid, origin }
   */
  function docxXmlToBlocks(xml) {
    const blocks = [];
    const tagRe = /<(\/?)(w:tbl|w:tr|w:tc|w:p|w:t|w:tab|w:br|w:cr|w:gridSpan|w:vMerge|w:gridBefore|w:hMerge)\b([^>]*?)(\/?)>/g;
    const tblStack = []; // mỗi phần tử: { rows: [ [cell] ], curRow, curCell }
    let para = null;
    let inText = false;
    let textStart = 0;
    let m;
    const attrVal = (attrs) => { const mm = attrs.match(/w:val="([^"]*)"/); return mm ? mm[1] : null; };

    while ((m = tagRe.exec(xml))) {
      const [, close, tag, attrs, selfClose] = m;
      if (tag === 'w:t') {
        if (!close && !selfClose) { inText = true; textStart = tagRe.lastIndex; }
        else if (close && inText) {
          inText = false;
          if (para !== null) para.push(decodeXmlEntities(xml.slice(textStart, m.index)));
        }
        continue;
      }
      const tbl = tblStack[tblStack.length - 1];
      switch (tag) {
        case 'w:p':
          if (!close) { para = []; if (selfClose) { endPara(); } }
          else endPara();
          break;
        case 'w:tab':
          if (para) para.push(' ');
          break;
        case 'w:br': case 'w:cr':
          if (para) para.push('\n');
          break;
        case 'w:tbl':
          if (!close) tblStack.push({ rows: [], curRow: null, curCell: null });
          else {
            const done = tblStack.pop();
            if (tblStack.length) {
              // bảng lồng: dồn chữ vào ô cha
              const parent = tblStack[tblStack.length - 1];
              if (parent.curCell) parent.curCell.lines.push(done.rows.map((r) => r.map((c) => c.lines.join('\n')).join(' ')).join('\n'));
            } else blocks.push({ type: 'table', ...buildDocxGrid(done.rows) });
          }
          break;
        case 'w:tr':
          if (tbl) {
            if (!close) { tbl.curRow = { cells: [], gridBefore: 0 }; }
            else { tbl.rows.push(tbl.curRow); tbl.curRow = null; }
          }
          break;
        case 'w:gridBefore':
          if (tbl && tbl.curRow) tbl.curRow.gridBefore = Number(attrVal(attrs) || 0);
          break;
        case 'w:tc':
          if (tbl && tbl.curRow) {
            if (!close) { tbl.curCell = { lines: [], span: 1, vMerge: null }; }
            else { tbl.curRow.cells.push(tbl.curCell); tbl.curCell = null; }
          }
          break;
        case 'w:gridSpan':
          if (tbl && tbl.curCell) tbl.curCell.span = Math.max(1, Number(attrVal(attrs) || 1));
          break;
        case 'w:vMerge':
          if (tbl && tbl.curCell) tbl.curCell.vMerge = attrVal(attrs) === 'restart' ? 'restart' : 'continue';
          break;
        default:
          break;
      }
    }
    return blocks;

    function endPara() {
      if (para === null) return;
      const text = para.join('').replace(/[ \t]+/g, ' ').trim();
      para = null;
      const tbl = tblStack[tblStack.length - 1];
      if (tbl && tbl.curCell) { if (text) tbl.curCell.lines.push(text); }
      else if (!tbl && text) blocks.push({ type: 'p', text });
    }
  }

  function buildDocxGrid(rows) {
    const grid = [];
    const origin = [];
    rows.forEach((row, r) => {
      grid[r] = [];
      origin[r] = [];
      let c = row.gridBefore || 0;
      for (let k = 0; k < c; k++) { grid[r][k] = ''; origin[r][k] = null; }
      for (const cell of row.cells) {
        const text = cell.lines.join('\n');
        for (let s = 0; s < cell.span; s++) {
          if (cell.vMerge === 'continue' && r > 0) {
            grid[r][c] = grid[r - 1][c] ?? '';
            origin[r][c] = origin[r - 1][c] || `${r - 1}:${c}`;
            if (!origin[r - 1][c]) origin[r - 1][c] = `${r - 1}:${c}`;
          } else {
            grid[r][c] = text;
            origin[r][c] = cell.span > 1 || cell.vMerge === 'restart' ? `${r}:${c - s}` : null;
          }
          c++;
        }
      }
    });
    return { grid, origin };
  }

  function unzipEntry(XLSX, u8, path) {
    const cfb = XLSX.CFB.read(u8, { type: 'array' });
    const entry = XLSX.CFB.find(cfb, path);
    if (!entry || !entry.content) return null;
    const content = entry.content instanceof Uint8Array ? entry.content : new Uint8Array(entry.content);
    return new TextDecoder('utf-8').decode(content);
  }

  function parseDocx(XLSX, arrayBuffer, opts = {}) {
    const u8 = new Uint8Array(arrayBuffer);
    const xml = unzipEntry(XLSX, u8, 'word/document.xml') || unzipEntry(XLSX, u8, '/word/document.xml');
    if (!xml) throw new Error('Không đọc được nội dung tệp Word (.docx).');
    const blocks = docxXmlToBlocks(xml);
    // Ghép thành 1 lưới: đoạn văn = 1 hàng 1 ô (giữ ngữ cảnh "Giáo viên", "Có tác dụng"...)
    const grid = [];
    const origin = [];
    const paraTexts = [];
    for (const b of blocks) {
      if (b.type === 'p') {
        grid.push([b.text]); origin.push([null]); paraTexts.push(b.text);
      } else {
        const off = grid.length;
        b.grid.forEach((row, r) => {
          grid.push(row);
          origin.push(b.origin[r].map((o) => (o ? o.replace(/^(\d+)/, (x) => String(Number(x) + off)) : null)));
        });
      }
    }
    const res = parseGrid(grid, opts, origin);
    if (!res.items.length && paraTexts.length) {
      const t = parseText(paraTexts.join('\n'), opts);
      if (t.items.length) return t;
    }
    return res;
  }

  // ---------------------------------------------------------------------------
  // PDF (có lớp chữ) — dựng lại bảng từ toạ độ chữ
  // ---------------------------------------------------------------------------
  /**
   * words: [{ str, x, y, w, h }] (y tính từ trên xuống) của 1 trang
   * -> lưới các hàng/ô, căn cột theo vị trí các tiêu đề Thứ.
   */
  function positionedWordsToGrid(words) {
    const ws = words.filter((w) => String(w.str || '').trim()).map((w) => ({ ...w, str: String(w.str) }));
    if (!ws.length) return [];
    const hMed = median(ws.map((w) => w.h || 10)) || 10;
    ws.sort((a, b) => a.y - b.y || a.x - b.x);
    // 1) gom dòng
    const lines = [];
    for (const w of ws) {
      const ln = lines.find((l) => Math.abs(l.y - w.y) < hMed * 0.45);
      if (ln) { ln.words.push(w); ln.y = (ln.y * (ln.words.length - 1) + w.y) / ln.words.length; }
      else lines.push({ y: w.y, words: [w] });
    }
    lines.sort((a, b) => a.y - b.y);
    // 2) gom từ thành cụm (đoạn chữ liền nhau)
    for (const ln of lines) {
      ln.words.sort((a, b) => a.x - b.x);
      const segs = [];
      for (const w of ln.words) {
        const last = segs[segs.length - 1];
        if (last && w.x - (last.x + last.w) < hMed * 0.9) {
          last.str += (w.x - (last.x + last.w) > hMed * 0.15 ? ' ' : '') + w.str;
          last.w = w.x + w.w - last.x;
        } else segs.push({ str: w.str, x: w.x, w: w.w });
      }
      ln.segs = segs.map((s) => ({ ...s, str: s.str.replace(/\s+/g, ' ').trim() }));
    }
    // 3) chia vùng bảng: dòng tiêu đề Thứ -> các dòng dưới cho tới tiêu đề / dòng thông tin kế tiếp
    const lineText = (ln) => ln.segs.map((s) => s.str).join(' ');
    const kinds = lines.map((ln) => {
      const dayIdx = ln.segs.map((s, i) => (matchWeekday(s.str, { strict: true }) ? i : -1)).filter((i) => i >= 0);
      if (dayIdx.length >= 2) return { type: 'header', dayIdx };
      const meta = parseMetaRow([lineText(ln)]);
      if (meta && (meta.teacher || meta.session || meta.effectiveFrom)) return { type: 'meta' };
      return { type: 'body' };
    });
    const grid = [];
    let i = 0;
    while (i < lines.length) {
      if (kinds[i].type !== 'header') { grid.push([lineText(lines[i])]); i++; continue; }
      const hdr = lines[i];
      const dayIdx = kinds[i].dayIdx;
      const centers = dayIdx.map((k) => hdr.segs[k].x + hdr.segs[k].w / 2);
      const step = centers.length > 1 ? (centers[centers.length - 1] - centers[0]) / (centers.length - 1) : 80;
      const bounds = [centers[0] - step / 2];
      for (let k = 0; k < centers.length - 1; k++) bounds.push((centers[k] + centers[k + 1]) / 2);
      grid.push(['', ...dayIdx.map((k) => hdr.segs[k].str)]);
      let j = i + 1;
      while (j < lines.length && kinds[j].type === 'body') j++;
      const body = lines.slice(i + 1, j).map((ln) => {
        const cells = Array.from({ length: bounds.length + 1 }, () => []);
        for (const s of ln.segs) {
          const cx = s.x + Math.min(s.w, step * 0.9) / 2;
          let k = 0;
          while (k < bounds.length && cx >= bounds[k]) k++;
          cells[k].push(s.str);
        }
        return { y: ln.y, cells: cells.map((c) => c.join(' ')) };
      });
      const labelRows = body.filter((b) => b.cells[0] && parseRowLabel(b.cells[0]));
      if (!labelRows.length) {
        body.forEach((b) => grid.push(b.cells));
      } else {
        // ranh giới hàng = trung điểm giữa các nhãn (chữ trong ô thường căn giữa theo chiều dọc)
        const ys = labelRows.map((b) => b.y);
        const gap = ys.length > 1 ? (ys[ys.length - 1] - ys[0]) / (ys.length - 1) : hMed * 3;
        const edges = [ys[0] - gap / 2];
        for (let k = 0; k < ys.length - 1; k++) edges.push((ys[k] + ys[k + 1]) / 2);
        edges.push(ys[ys.length - 1] + gap / 2);
        const rowsOut = ys.map(() => Array.from({ length: bounds.length + 1 }, () => []));
        const tail = [];
        for (const b of body) {
          let k = edges.findIndex((e, idx) => idx < edges.length - 1 && b.y >= e && b.y < edges[idx + 1]);
          if (k < 0) {
            if (b.y < edges[0]) k = 0; else { tail.push(b.cells); continue; }
          }
          b.cells.forEach((c, cc) => { if (c) rowsOut[k][cc].push(c); });
        }
        rowsOut.forEach((r) => grid.push(r.map((c) => c.join(' '))));
        tail.forEach((t) => grid.push([t.filter(Boolean).join(' ')]));
      }
      i = j;
    }
    return grid;
  }

  function median(arr) {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  async function parsePdf(pdfjsLib, arrayBuffer, opts = {}) {
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer), isEvalSupported: false }).promise;
    const all = { items: [], meta: { teachers: [], effectiveFrom: '', formats: new Set(), warnings: [] } };
    let textChars = 0;
    const pageTexts = [];
    const maxPages = Math.min(doc.numPages, opts.maxPages || 30);
    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const words = tc.items.map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: vp.height - it.transform[5],
        w: it.width || (it.str.length * Math.abs(it.transform[0]) * 0.5),
        h: Math.abs(it.transform[3]) || it.height || 10,
      }));
      textChars += words.reduce((n, w) => n + String(w.str).trim().length, 0);
      const grid = positionedWordsToGrid(words);
      pageTexts.push(grid.map((r) => r.join('\t')).join('\n'));
      const res = parseGrid(grid, opts);
      mergeResult(all, res);
      if (opts.onProgress) opts.onProgress(Math.round((p / maxPages) * 100), `Đang đọc trang ${p}/${maxPages}...`);
    }
    if (!all.items.length && textChars > 20) {
      const t = parseText(pageTexts.join('\n').replace(/\t/g, ' '), opts);
      mergeResult(all, t);
    }
    all.meta.textChars = textChars;
    all.meta.pdfDoc = doc;
    return all;
  }

  // ---------------------------------------------------------------------------
  // HOÀN THIỆN KẾT QUẢ
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // GỘP CÙNG MÔN HỌC CÁC TIẾT LIỀN NHAU => 1 MỤC (VD Tiết 1 + Tiết 2 Toán => Tiết 1-2 Toán 07:00-08:55)
  // ---------------------------------------------------------------------------
  function toMins(hhmm) {
    const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  }

  function sameText(a, b) {
    const k = (x) => fold(x).replace(/[^a-z0-9]/g, '');
    return k(a) === k(b);
  }

  function mergePeriodLabels(a, b) {
    const re = /^\s*tiết\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(.*)$/i;
    const ma = String(a || '').match(re), mb = String(b || '').match(re);
    if (ma && mb && fold(ma[3]) === fold(mb[3])) {
      const lo = Math.min(Number(ma[1]), Number(mb[1]));
      const hi = Math.max(Number(ma[2] || ma[1]), Number(mb[2] || mb[1]));
      return `Tiết ${lo}-${hi}${ma[3] ? ' ' + ma[3].trim() : ''}`;
    }
    return a || b || '';
  }

  function mergeNotes(a, b) {
    if (!a || !b || sameText(a, b)) return a || b || '';
    return `${a} • ${b}`;
  }

  /**
   * Gộp các mục cùng ngày/thứ, cùng nơi, cùng tên môn, phòng không mâu thuẫn và nối tiếp nhau
   * (giờ bắt đầu mục sau cách giờ kết thúc mục trước <= maxGap phút — giờ ra chơi giữa 2 tiết).
   * fields: tên trường ghi chú ('subtitle' cho TKB, 'notes' cho việc theo ngày).
   */
  function mergeContiguous(list, opts = {}) {
    const maxGap = opts.maxGap ?? 30;
    const noteField = opts.noteField || 'subtitle';
    const keyOf = opts.keyOf || ((x) => [
      x.task_date || '', x.task_date ? '' : x.weekday, x.group_type || x.category || '', x.group_label || '',
      x.place_label || '', x.teacher || '', x.effective_from || '', x.effective_to || '',
    ].join('|'));
    const order = list.map((x, i) => ({ x, i, k: keyOf(x), s: toMins(x.start_time), e: toMins(x.end_time) }));
    const sorted = order.slice().sort((p, q) => (p.k < q.k ? -1 : p.k > q.k ? 1 : (p.s || 0) - (q.s || 0)));
    const out = [];
    const removed = [];
    let cur = null;
    for (const o of sorted) {
      const ok = cur && cur.k === o.k && !Number.isNaN(cur.e) && !Number.isNaN(o.s) &&
        o.s >= cur.e - 1 && o.s - cur.e <= maxGap &&
        sameText(cur.x.title, o.x.title) &&
        (!cur.x.location || !o.x.location || sameText(cur.x.location, o.x.location));
      if (ok) {
        const m = cur.x;
        m.end_time = o.x.end_time || m.end_time;
        m.period_label = mergePeriodLabels(m.period_label, o.x.period_label);
        m.location = m.location || o.x.location || '';
        if (noteField in m || noteField in o.x) m[noteField] = mergeNotes(m[noteField], o.x[noteField]);
        cur.e = Number.isNaN(o.e) ? cur.e : Math.max(cur.e, o.e);
        removed.push(o.x);
        continue;
      }
      cur = { ...o, x: { ...o.x } };
      out.push(cur);
    }
    out.sort((p, q) => p.i - q.i);
    const merged = out.map((o) => o.x);
    merged.removed = removed;
    return merged;
  }

  function finalize(res) {
    const seen = new Set();
    const items = [];
    for (const it of res.items) {
      it.title = oneLine(it.title);
      if (!it.title) continue;
      const key = [it.weekday, it.task_date, it.start_time, fold(it.title), it.teacher].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(it);
    }
    const joined = mergeContiguous(items);
    items.length = 0;
    items.push(...joined);
    items.sort((a, b) =>
      (a.task_date && b.task_date ? a.task_date.localeCompare(b.task_date) : 0) ||
      a.weekday - b.weekday ||
      (a.start_time || '99').localeCompare(b.start_time || '99'));
    const meta = { ...res.meta, formats: [...(res.meta.formats || [])] };
    const missing = items.filter((x) => !x.start_time).length;
    if (missing) meta.warnings.push(`${missing} mục chưa có giờ bắt đầu — vui lòng điền trước khi lưu.`);
    if (meta.teachers.length > 1) meta.warnings.push(`Tệp có ${meta.teachers.length} giáo viên — chọn đúng tên của bạn ở ô "Giáo viên".`);
    return { items, meta };
  }

  function pickTeacher(teachers, displayName) {
    if (!teachers || !teachers.length || !displayName) return '';
    const target = fold(displayName).replace(/^(thay|co|thầy|cô|gv)\s+/, '');
    const exact = teachers.find((t) => fold(t) === target);
    if (exact) return exact;
    const contains = teachers.find((t) => fold(t).includes(target) || target.includes(fold(t)));
    if (contains) return contains;
    const tokens = target.split(' ').filter((x) => x.length >= 2);
    let best = ''; let bestHits = 0;
    for (const t of teachers) {
      const ft = fold(t);
      const hits = tokens.filter((tok) => new RegExp(`\\b${tok}\\b`).test(ft)).length;
      if (hits > bestHits) { best = t; bestHits = hits; }
    }
    return bestHits >= Math.max(2, Math.ceil(tokens.length * 0.66)) ? best : '';
  }

  function extOf(name) {
    const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }

  const SUPPORTED_EXT = ['xlsx', 'xlsm', 'xls', 'ods', 'csv', 'tsv', 'txt', 'docx', 'pdf', 'html', 'htm',
    'jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'heic', 'json'];

  function decodeTextBuffer(buf) {
    const u8 = new Uint8Array(buf);
    let txt = new TextDecoder('utf-8').decode(u8);
    const bad = (txt.match(/\uFFFD/g) || []).length;
    if (bad > 3) {
      try { txt = new TextDecoder('windows-1258').decode(u8); } catch (e) { /* giữ utf-8 */ }
    }
    return txt.replace(/^\uFEFF/, '');
  }

  /**
   * Đọc tệp (File / Blob có .name) không cần mạng. Trả về { items, meta, kind }.
   * deps: { XLSX, pdfjsLib, ocrImage: async (canvasOrImage, opts) => items, renderPdfPageToCanvas }
   */
  async function parseFile(file, opts = {}, deps = {}) {
    const ext = extOf(file.name);
    const type = String(file.type || '');
    const XLSX = deps.XLSX;
    const isImage = /^image\//.test(type) || ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'heic'].includes(ext);

    if (ext === 'doc') throw new Error('Tệp Word cũ (.doc) chưa đọc được. Hãy mở bằng Word và "Lưu thành" .docx hoặc PDF rồi tải lại.');
    if (ext === 'docx') {
      if (!XLSX) throw new Error('Thư viện đọc tệp đang khởi tạo, vui lòng thử lại.');
      return { ...finalize(parseDocx(XLSX, await file.arrayBuffer(), opts)), kind: 'Word (.docx)' };
    }
    if (ext === 'pdf' || type === 'application/pdf') {
      if (!deps.pdfjsLib) throw new Error('Thư viện đọc PDF chưa sẵn sàng.');
      const res = await parsePdf(deps.pdfjsLib, await file.arrayBuffer(), opts);
      if (!res.items.length && res.meta.textChars < 20 && deps.ocrPdf) {
        // PDF scan (chỉ có ảnh) => quét OCR từng trang
        const ocrItems = await deps.ocrPdf(res.meta.pdfDoc, opts);
        const teachers = [...new Set(ocrItems.map((x) => x.teacher).filter(Boolean))];
        delete res.meta.pdfDoc;
        return { ...finalize({ items: ocrItems, meta: { ...res.meta, teachers, formats: new Set(['ocr']) } }), kind: 'PDF (ảnh quét — OCR)' };
      }
      delete res.meta.pdfDoc;
      return { ...finalize(res), kind: 'PDF' };
    }
    if (isImage) {
      if (!deps.ocrImage) throw new Error('Bộ quét ảnh chưa sẵn sàng.');
      const items = await deps.ocrImage(file, opts);
      const teachers = [...new Set((items || []).map((x) => x.teacher).filter(Boolean))];
      return {
        ...finalize({ items: items || [], meta: { teachers, effectiveFrom: '', formats: new Set(['ocr']), warnings: [] } }),
        kind: 'Ảnh (OCR)',
      };
    }
    if (['csv', 'tsv', 'txt'].includes(ext) || /^text\/(plain|csv|tab)/.test(type)) {
      const txt = decodeTextBuffer(await file.arrayBuffer());
      if (ext === 'txt' && !txt.includes('\t')) return { ...finalize(parseText(txt, opts)), kind: 'Văn bản' };
      const sep = ext === 'tsv' || txt.includes('\t') ? '\t' : (txt.split('\n')[0].split(';').length > txt.split('\n')[0].split(',').length ? ';' : ',');
      const grid = txt.replace(/\r\n?/g, '\n').split('\n').map((l) => (sep === '\t' ? l.split('\t') : splitCsvLine(l, sep)));
      let res = parseGrid(grid, opts);
      if (!res.items.length) res = parseText(txt, opts);
      return { ...finalize(res), kind: ext.toUpperCase() };
    }
    // Excel / ODS / HTML
    if (!XLSX) throw new Error('Thư viện đọc Excel đang khởi tạo, vui lòng thử lại.');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false, cellNF: true, cellText: true });
    return { ...finalize(parseWorkbook(XLSX, wb, opts)), kind: ext ? `Excel (.${ext})` : 'Bảng tính' };
  }

  return {
    PERIOD_PRESETS,
    mergeContiguous,
    buildPeriods,
    loadCustomPeriods,
    setCustomPeriods,
    WEEKDAY_LABELS,
    SUPPORTED_EXT,
    fold,
    findDate,
    matchWeekday,
    parseWeekdayValue,
    parseTimeRange,
    parseTimeValue,
    parseRowLabel,
    periodTimes,
    splitCellContent,
    parseGrid,
    parseText,
    sheetToGrid,
    parseWorkbook,
    docxXmlToBlocks,
    parseDocx,
    positionedWordsToGrid,
    parsePdf,
    parseFile,
    finalize,
    pickTeacher,
    isoWeekdayMonday0,
  };
});
