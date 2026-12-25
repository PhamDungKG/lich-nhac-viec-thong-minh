/* ==========================================================================
   IMAGE-SCHEDULE-SCANNER.JS — ENGINE QUÉT ĐA BIỂU MẪU THỜI KHÓA BIỂU & LỊCH LÀM VIỆC
   Hỗ trợ tải nhiều ảnh TKB từ nhiều nơi khác nhau (Trường học, Trung tâm, Cơ quan, Lịch thi...)
   Tự động nhận diện 5 dạng biểu mẫu (Form) phổ biến tại Việt Nam:
   1. Bảng Cột = Thứ (T2..CN), Hàng = Tiết (1..5 Sáng / Chiều) — Trường THCS/THPT/ĐH
   2. Bảng Cột = Thứ, Hàng = Khung giờ / Ca gộp dòng & Tô màu nền — Trung tâm / Dạy thêm
   3. Bảng Xoay Ngang: Hàng = Thứ / Ngày (dd/mm), Cột = Buổi / Tiết / Khung giờ
   4. Bảng Danh Sách Theo Ngày: Cột Ngày | Thứ | Giờ/Buổi | Nội dung | Phòng/Địa điểm
   5. Ảnh chụp thông báo / Tin nhắn lịch tuần tự do không kẻ khung
   Tự động trích xuất Ngày/Tháng áp dụng ("Có tác dụng 14/12/26", "T2 (15/12)", "20/12/2026")
   để gắn chính xác vào đúng ngày tháng trên Lịch!
   ========================================================================== */

(function (global) {
  // Các bộ khung giờ tiết học chuẩn để tự khớp theo từng trường / đơn vị
  const PERIOD_PRESETS = {
    standard_700: {
      morning: {
        1: { start: '07:00', end: '07:45', label: 'Tiết 1 (Sáng)' },
        2: { start: '08:10', end: '08:55', label: 'Tiết 2 (Sáng)' },
        3: { start: '09:00', end: '09:45', label: 'Tiết 3 (Sáng)' },
        4: { start: '09:50', end: '10:35', label: 'Tiết 4 (Sáng)' },
        5: { start: '10:40', end: '11:25', label: 'Tiết 5 (Sáng)' },
      },
      afternoon: {
        1: { start: '13:00', end: '13:45', label: 'Tiết 1 (Chiều)' },
        2: { start: '13:55', end: '14:40', label: 'Tiết 2 (Chiều)' },
        3: { start: '14:55', end: '15:40', label: 'Tiết 3 (Chiều)' },
        4: { start: '15:45', end: '16:30', label: 'Tiết 4 (Chiều)' },
        5: { start: '16:35', end: '17:20', label: 'Tiết 5 (Chiều)' },
      },
    },
    standard_715: {
      morning: {
        1: { start: '07:15', end: '08:00', label: 'Tiết 1 (Sáng)' },
        2: { start: '08:05', end: '08:50', label: 'Tiết 2 (Sáng)' },
        3: { start: '09:05', end: '09:50', label: 'Tiết 3 (Sáng)' },
        4: { start: '09:55', end: '10:40', label: 'Tiết 4 (Sáng)' },
        5: { start: '10:45', end: '11:30', label: 'Tiết 5 (Sáng)' },
      },
      afternoon: {
        1: { start: '13:30', end: '14:15', label: 'Tiết 1 (Chiều)' },
        2: { start: '14:20', end: '15:05', label: 'Tiết 2 (Chiều)' },
        3: { start: '15:20', end: '16:05', label: 'Tiết 3 (Chiều)' },
        4: { start: '16:10', end: '16:55', label: 'Tiết 4 (Chiều)' },
        5: { start: '17:00', end: '17:45', label: 'Tiết 5 (Chiều)' },
      },
    },
  };

  const DEFAULT_SCHOOL_PERIODS = PERIOD_PRESETS.standard_700;

  // Dùng bộ OCR tiếng Việt đóng gói sẵn trong vendor/tesseract (không cần mạng) nếu có
  function offlineOcrOptions() {
    return global.OfflineOcr ? global.OfflineOcr.options() : {};
  }

  function stripAccents(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  }

  function matchesFuzzyNameFilter(text, rawFilter) {
    if (!rawFilter) return true;
    const normTxt = stripAccents(text);
    const normFilter = stripAccents(rawFilter).trim();
    if (!normFilter) return true;
    if (normTxt.includes(normFilter)) return true;
    const tokens = normFilter.split(/\s+/).filter((t) => t.length >= 2);
    if (tokens.length >= 2) {
      const hits = tokens.filter((tok) => normTxt.includes(tok)).length;
      return hits >= Math.max(2, Math.ceil(tokens.length * 0.66));
    }
    return false;
  }

  function getPeriodsConfig(presetKey) {
    // Khung giờ tự chỉnh / bộ giờ khác nằm trong ScheduleParser (dạng mảng) => đổi sang dạng {1: {start, end, label}}
    const sp = global.ScheduleParser && global.ScheduleParser.PERIOD_PRESETS[presetKey];
    if ((presetKey === 'custom' || !PERIOD_PRESETS[presetKey]) && sp) {
      const conv = (arr, name) => Object.fromEntries((arr || []).map((r, i) => [i + 1, { start: r[0], end: r[1], label: `Tiết ${i + 1} (${name})` }]));
      return { morning: conv(sp.morning, 'Sáng'), afternoon: conv(sp.afternoon, 'Chiều'), evening: conv(sp.evening, 'Tối') };
    }
    return PERIOD_PRESETS[presetKey] || DEFAULT_SCHOOL_PERIODS;
  }

  /**
   * Làm sạch lỗi nhận dạng ký tự phổ biến của OCR Tiếng Việt trong Thời khóa biểu
   */
  function cleanOcrCellText(raw) {
    if (!raw) return '';
    let s = raw
      .replace(/[|¦[\]{}_~`^“”"«»¬=]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    // Xóa tiền tố nhiễu từ viền khung bảng đứng trước mã lớp
    s = s.replace(/^(?:NG|ING|LI|LU|LỤ|LIỤ|NN|[A-Za-z0-9]{7,}|[a-z]{1,2}\d)\s+(?=[I1]\d?[A-Z])/gi, '');
    // Chuẩn hóa mã lớp phổ biến bị nhầm ký tự 1/I/l/J, 2/Z, 5/S
    s = s.replace(/\b[I1][Z2]([A-Z]\d{1,2})/g, '12$1');
    s = s.replace(/11([A-Z])1[lIJ1]4/g, '11$114');
    s = s.replace(/11([A-Z])[lIJ1]4/g, '11$114');
    s = s.replace(/11([A-Z])[lI](?=[-–\s]|$)/g, '11$11');
    s = s.replace(/11([A-Z])([0-9])S\b/g, '11$1$2');
    s = s.replace(/trải\s*nghiêm/gi, 'trải nghiệm');
    s = s.replace(/\b[lI1T][lI1I]([A-Z])\s*\?/g, '11$17');
    s = s.replace(/\b[lI1T][lI1I]([A-Z])/g, '11$1');
    s = s.replace(/\b[lI1]0([A-Z])/g, '10$1');
    s = s.replace(/\b1[O0]([A-Z])/g, '10$1');
    s = s.replace(/\b13([A-Z]14)/g, '12$1');
    s = s.replace(/\b[lI1]2([A-Z])/g, '12$1');
    s = s.replace(/\b1[I1l]2([A-Z]\d{0,2})/g, '12$1');
    s = s.replace(/T+in\s*[-–]?\s*h[ọo]c|Tim\s*h[ọo]c|Tìm\s*h[ọo]c|Trừ\s*h[ọo]c|Tm\s*hục|Tn\s*h[ọo]c|In\.?\s*h[ọo]c/gi, 'Tin học');
    s = s.replace(/([-–]\s*)T(?:ir|ư|ừ|u|r|i)\s*h[ọo]c/g, '$1Tin học');
    s = s.replace(/Tin\s*học\s+học/gi, 'Tin học');
    s = s.replace(/\b(1[012][A-Z]\d{1,2})\s*-\s*Tin$/gi, '$1 - Tin học');
    s = s.replace(/\b(?:GI|GLE|GL)\s+Tr[íi]/g, 'GD Trí');
    s = s.replace(/Tr[íi]\s*tu[ệêýe]\s*[NK]T/gi, 'Trí tuệ NT');
    s = s.replace(/CGD/g, 'GD');
    s = s.replace(/Hoạt\s*đ[ọòo]ng\s*tr[aả]i\s*-?\s*nghi[ệẹê]m/gi, 'Hoạt động trải nghiệm');
    s = s.replace(/(\d{1,2}[A-Z]\d{0,2})\s*[-–]?\s*(?=Tin|GD|Hoạt)/g, '$1 - ');
    s = s.replace(/\s*-\s*-\s*/g, ' - ');
    s = s.replace(/^[-–—•.,:;]+\s*/, '').replace(/\s*[-–—•.,:;]+$/, '');
    return s.trim();
  }

  /**
   * Nhận diện Thứ trong tuần (0 = Thứ Hai .. 6 = Chủ Nhật, -1 = Không rõ)
   */
  function detectWeekdayFromHeader(txt) {
    const s = (txt || '').toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!s) return -1;
    if (/chủ\s*nhật|chu\s*nhat|chúa\s*nhật|\bcn\b|\bsun(?:day)?\b/.test(s)) return 6;
    if (/thứ\s*2|thu\s*2|thứ\s*hai|thu\s*hai|\bt2\b|\bt\.2\b|\bmon(?:day)?\b/.test(s)) return 0;
    if (/thứ\s*3|thu\s*3|thứ\s*ba|thu\s*ba|\bt3\b|\bt\.3\b|\btue(?:sday)?\b/.test(s)) return 1;
    if (/thứ\s*4|thu\s*4|thứ\s*tư|thu\s*tu|\bt4\b|\bt\.4\b|\bwed(?:nesday)?\b/.test(s)) return 2;
    if (/thứ\s*5|thu\s*5|thứ\s*năm|thu\s*nam|\bt5\b|\bt\.5\b|\bthu(?:rsday)?\b/.test(s)) return 3;
    if (/thứ\s*6|thu\s*6|thứ\s*sáu|thu\s*sau|\bt6\b|\bt\.6\b|\bfri(?:day)?\b/.test(s)) return 4;
    if (/thứ\s*7|thu\s*7|thứ\s*bảy|thu\s*bay|thứ\s*bẩy|\bt7\b|\bt\.7\b|\bsat(?:urday)?\b/.test(s)) return 5;
    return -1;
  }

  function normalizeYear(yRaw, fallbackYear) {
    const defY = fallbackYear || new Date().getFullYear();
    if (!yRaw) return defY;
    const y = parseInt(yRaw, 10);
    if (y >= 24 && y <= 38) return 2000 + y;
    if (y >= 2024 && y <= 2038) return y;
    return null;
  }

  function isValidDayMonth(d, m, y) {
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function toISODate(y, m, d) {
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function isoToWeekdayMonday0(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const jsDay = dt.getDay();
    return jsDay === 0 ? 6 : jsDay - 1;
  }

  function addDaysISO(iso, delta) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    return toISODate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  function getMondayOfISO(iso) {
    const wd = isoToWeekdayMonday0(iso);
    return addDaysISO(iso, -wd);
  }

  /**
   * Trích xuất Ngày/Tháng/Năm cụ thể từ tiêu đề, dòng "Có tác dụng: 14/12/26", hoặc ô cột Ngày "15/12/2026"
   * allowShortWithoutKeyword = true khi ô đó nằm trên dòng tiêu đề Thứ hoặc cột Ngày
   */
  function extractExplicitDateFromText(txt, fallbackYear, allowShortWithoutKeyword = false) {
    if (!txt) return null;
    const s = String(txt).normalize('NFC').trim();
    const curYear = fallbackYear || new Date().getFullYear();

    // 1. Dạng đầy đủ DD/MM/YYYY hoặc DD-MM-YY (chỉ chấp nhận dấu '.' khi có năm 4 chữ số 202x để không nhầm mã bài học 1.1+2.1)
    const fullSlashMatch = s.match(/(?:^|\D)(\d{1,2})([\/\-])(\d{1,2})\2(\d{2}|\d{4})(?:\D|$)/);
    if (fullSlashMatch) {
      const d = parseInt(fullSlashMatch[1], 10);
      const m = parseInt(fullSlashMatch[3], 10);
      const y = normalizeYear(fullSlashMatch[4], curYear);
      if (y && isValidDayMonth(d, m, y)) return toISODate(y, m, d);
    }
    const fullDotMatch = s.match(/(?:^|\D)(\d{1,2})\.(\d{1,2})\.(20[23]\d)(?:\D|$)/);
    if (fullDotMatch) {
      const d = parseInt(fullDotMatch[1], 10);
      const m = parseInt(fullDotMatch[2], 10);
      const y = parseInt(fullDotMatch[3], 10);
      if (isValidDayMonth(d, m, y)) return toISODate(y, m, d);
    }

    // 2. Dạng "ngày 14 tháng 12 (năm 2026)"
    const vnMatch = s.match(/ng[àa]y\s*(\d{1,2})\s*th[áa]ng\s*(\d{1,2})(?:\s*n[ăa]m\s*(\d{2,4}))?/i);
    if (vnMatch) {
      const d = parseInt(vnMatch[1], 10);
      const m = parseInt(vnMatch[2], 10);
      const y = normalizeYear(vnMatch[3], curYear);
      if (isValidDayMonth(d, m, y)) return toISODate(y, m, d);
    }

    // 3. Dạng ngắn DD/MM đi kèm Thứ / Ngày / Từ / Áp dụng hoặc trong ô Header/Cột Ngày
    const hasDateContext =
      allowShortWithoutKeyword ||
      /thứ|thu|chủ\s*nhật|cn|\bt[2-7]\b|ngày|ngay|từ|tu|áp\s*dụng|ap\s*dung|tác\s*dụng|tac\s*dung|tuần|tuan/i.test(s);

    if (hasDateContext) {
      // Tránh nhầm với ký hiệu bài học dạng 1.1+1.2 hoặc 2.1+2.2
      if (!/\d+\.\d+\s*\+/.test(s)) {
        const shortMatch = s.match(/(?:^|[\s(])(\d{1,2})[\/\-](\d{1,2})(?:[\s)]|$)/);
        if (shortMatch) {
          const d = parseInt(shortMatch[1], 10);
          const m = parseInt(shortMatch[2], 10);
          if (isValidDayMonth(d, m, curYear)) return toISODate(curYear, m, d);
        }
      }
    }
    return null;
  }

  /**
   * Nhận diện khung giờ linh hoạt của nhiều nơi (VD: "7h-8h30", "17h45-19h15", "Từ 13h15", "Ca sáng", "Tiết 1-2", "18:00 - 19:30")
   */
  function parseTimeRangeFromText(txt, periodsCfg) {
    if (!txt) return null;
    const raw = String(txt).normalize('NFC').trim();
    // Khắc phục chữ in nghiêng trong OCR: I7h45 -> 17h45, 19hI5 -> 19h15, 8h3O -> 8h30
    const fixedDigits = raw
      .replace(/[Il|!](?=\d[hg:])/g, '1')
      .replace(/(?<=[hg:\-–—])[Il|!](?=\d)/g, '1')
      .replace(/(?<=\d)[Il|!](?=[hg:\d]|$)/g, '1')
      .replace(/(?<=\d)[oO](?=\d|[hg:]|$)/g, '0');
    const s = fixedDigits.toLowerCase().replace(/\s+/g, '');
    const pCfg = periodsCfg || DEFAULT_SCHOOL_PERIODS;

    // 1. Khoảng giờ chuẩn: 17h45-19h15, 7h-8h30, 07:00-08:30, 13g30-15g00
    const rangeMatch = s.match(/(\d{1,2})[hg:](\d{0,2})[-–—~đến]+(\d{1,2})[hg:](\d{0,2})/);
    if (rangeMatch) {
      const h1 = parseInt(rangeMatch[1], 10);
      const m1 = parseInt(rangeMatch[2] || '0', 10);
      const h2 = parseInt(rangeMatch[3], 10);
      const m2 = parseInt(rangeMatch[4] || '0', 10);
      if (h1 >= 0 && h1 < 24 && h2 >= 0 && h2 < 24) {
        return {
          start: `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`,
          end: `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`,
        };
      }
    }

    // 2. Dạng rút gọn một bên có h/: (VD: "7-8h30", "18-19h30", "19h30-21")
    const rangeMatch2 = s.match(/(\d{1,2})(?:[hg:](\d{0,2}))?[-–—](\d{1,2})(?:[hg:](\d{0,2}))?/);
    if (rangeMatch2 && /[hg:]/.test(s)) {
      const h1 = parseInt(rangeMatch2[1], 10);
      const m1 = parseInt(rangeMatch2[2] || '0', 10);
      const h2 = parseInt(rangeMatch2[3], 10);
      const m2 = parseInt(rangeMatch2[4] || '0', 10);
      if (h1 >= 5 && h1 <= 22 && h2 >= h1 && h2 <= 23 && (h2 > h1 || m2 > m1)) {
        return {
          start: `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`,
          end: `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`,
        };
      }
    }

    // 3. Dạng "từ 13h15", "lúc 07:30", hoặc giờ đơn "17h45"
    const fromMatch = s.match(/(?:từ|tu|lúc|luc)?(\d{1,2})[hg:](\d{2})/);
    if (fromMatch) {
      const h1 = parseInt(fromMatch[1], 10);
      const m1 = parseInt(fromMatch[2] || '0', 10);
      if (h1 >= 5 && h1 <= 22 && m1 < 60) {
        const totalEnd = h1 * 60 + m1 + 90;
        const h2 = Math.min(23, Math.floor(totalEnd / 60));
        const m2 = totalEnd % 60;
        return {
          start: `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`,
          end: `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`,
        };
      }
    }

    const shortHourMatch = s.match(/(?:từ|tu|lúc|luc)(\d{1,2})[hg]/);
    if (shortHourMatch) {
      const h1 = parseInt(shortHourMatch[1], 10);
      if (h1 >= 5 && h1 <= 22) {
        const totalEnd = h1 * 60 + 90;
        return {
          start: `${String(h1).padStart(2, '0')}:00`,
          end: `${String(Math.floor(totalEnd / 60)).padStart(2, '0')}:${String(totalEnd % 60).padStart(2, '0')}`,
        };
      }
    }

    // 4. Dạng "Tiết 1-2", "Tiết 3,4", "Tiết 6-7" (Đại học / Trường học)
    const tietSpan = raw.match(/ti[ếêe]t\s*(\d{1,2})(?:\s*[-–,→đến]+\s*(\d{1,2}))?/i);
    if (tietSpan) {
      let p1 = parseInt(tietSpan[1], 10);
      let p2 = parseInt(tietSpan[2] || tietSpan[1], 10);
      const isAft = /chi[ềêe]u/i.test(raw) || p1 >= 6;
      const sess = isAft ? pCfg.afternoon : pCfg.morning;
      if (p1 >= 6 && p1 <= 10) p1 -= 5;
      if (p2 >= 6 && p2 <= 10) p2 -= 5;
      const c1 = sess[Math.max(1, Math.min(5, p1))];
      const c2 = sess[Math.max(1, Math.min(5, p2))];
      if (c1 && c2) {
        return { start: c1.start, end: c2.end, label: raw };
      }
    }

    // 5. Dạng tên Ca / Buổi chuẩn của Trung tâm & Cơ quan
    if (/chi[ềêe]u\s*1/i.test(raw)) return { start: '13:15', end: '14:45', label: 'Chiều 1' };
    if (/chi[ềêe]u\s*2/i.test(raw)) return { start: '14:45', end: '16:15', label: 'Chiều 2' };
    if (/chi[ềêe]u\s*3/i.test(raw)) return { start: '16:15', end: '17:45', label: 'Chiều 3' };
    if (/t[ốôo]i\s*1|ca\s*t[ốôo]i\s*1/i.test(raw)) return { start: '17:45', end: '19:15', label: 'Ca Tối 1' };
    if (/t[ốôo]i\s*2|ca\s*t[ốôo]i\s*2/i.test(raw)) return { start: '19:30', end: '21:00', label: 'Ca Tối 2' };
    if (/^(?:ca\s*)?s[áa]ng$/i.test(raw)) return { start: '07:30', end: '11:00', label: 'Buổi sáng' };
    if (/^(?:ca\s*)?chi[ềêe]u$/i.test(raw)) return { start: '13:30', end: '17:00', label: 'Buổi chiều' };
    if (/^(?:ca\s*)?t[ốôo]i$/i.test(raw)) return { start: '18:00', end: '20:30', label: 'Buổi tối' };

    return null;
  }

  /**
   * Phát hiện đường kẻ bảng ngang & dọc trên Canvas
   */
  function detectTableGridLines(canvas) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const imgData = ctx.getImageData(0, 0, W, H).data;

    const isDark = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
      const lum = 0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2];
      // Không đánh dấu nền tô màu sáng (vàng, xanh ngọc, hồng) là đường kẻ
      const maxC = Math.max(imgData[i], imgData[i + 1], imgData[i + 2]);
      const minC = Math.min(imgData[i], imgData[i + 1], imgData[i + 2]);
      const isVividHighlight = (maxC - minC > 75) && lum > 110;
      if (!isVividHighlight && lum < 145) isDark[p] = 1;
    }

    const mergePositions = (positions, minGap) => {
      if (!positions.length) return [];
      const merged = [];
      let sum = positions[0], count = 1, prev = positions[0];
      for (let i = 1; i < positions.length; i++) {
        if (positions[i] - prev <= minGap) {
          sum += positions[i];
          count++;
        } else {
          merged.push(Math.round(sum / count));
          sum = positions[i];
          count = 1;
        }
        prev = positions[i];
      }
      merged.push(Math.round(sum / count));
      return merged;
    };

    const rawYLines = [];
    const minRunX = Math.floor(W * 0.32);
    for (let y = 0; y < H; y++) {
      let maxRun = 0, curRun = 0, totalDark = 0;
      const rowOff = y * W;
      for (let x = 0; x < W; x++) {
        if (isDark[rowOff + x]) {
          curRun++;
          totalDark++;
          if (curRun > maxRun) maxRun = curRun;
        } else {
          curRun = 0;
        }
      }
      // Bỏ qua các dải tô xám đặc nguyên dòng (như dải phân cách dày không phải đường kẻ mảnh)
      if (maxRun >= minRunX || totalDark >= W * 0.50) {
        rawYLines.push(y);
      }
    }

    const rawXLines = [];
    const minRunY = Math.floor(H * 0.20);
    for (let x = 0; x < W; x++) {
      let maxRun = 0, curRun = 0, totalDark = 0;
      for (let y = 0; y < H; y++) {
        if (isDark[y * W + x]) {
          curRun++;
          totalDark++;
          if (curRun > maxRun) maxRun = curRun;
        } else {
          curRun = 0;
        }
      }
      if (maxRun >= minRunY || totalDark >= H * 0.34) {
        rawXLines.push(x);
      }
    }

    const yLines = mergePositions(rawYLines, 9);
    const xLines = mergePositions(rawXLines, 14);

    if (!xLines.length || xLines[0] > W * 0.08) xLines.unshift(0);
    if (xLines[xLines.length - 1] < W * 0.92) xLines.push(W - 1);
    if (!yLines.length || yLines[0] > H * 0.05) yLines.unshift(0);
    if (yLines[yLines.length - 1] < H * 0.95) yLines.push(H - 1);

    return { xLines, yLines, isDark, W, H };
  }

  /**
   * Kiểm tra xem giữa dòng r và r+1 bên trong cột [x0..x1] có thực sự tồn tại đường kẻ ngang không
   * (Giúp giữ nguyên các ô gộp dọc như "17h45-19h15", "19h30-21h" hoặc ca trực 2-3 tiết không bị cắt đôi chữ!)
   */
  function hasHorizontalBorderInCol(grid, yLine, x0, x1) {
    const { isDark, W, H } = grid;
    const spanW = x1 - x0;
    if (spanW < 16) return true;
    const sx = x0 + Math.max(3, Math.floor(spanW * 0.1));
    const ex = x1 - Math.max(3, Math.floor(spanW * 0.1));
    const checkW = Math.max(1, ex - sx);

    let bestHits = 0;
    for (let dy = -2; dy <= 2; dy++) {
      const y = yLine + dy;
      if (y < 0 || y >= H) continue;
      let hits = 0;
      const off = y * W;
      for (let x = sx; x < ex; x++) {
        if (isDark[off + x]) hits++;
      }
      if (hits > bestHits) bestHits = hits;
    }
    return bestHits >= checkW * 0.48;
  }

  /**
   * Chuẩn hóa nền ô đa sắc (xanh cyan, vàng, xám đậm, xanh tiêu đề, chữ đỏ...) sang chữ đen sắc nét trên nền trắng tinh
   * Đồng thời trả về hasInk = true chỉ khi ô thực sự có chữ (bỏ qua 100% ô trống & thanh phân cách xám trơn)
   */
  function buildCleanCellPatch(workCtx, ix, iy, iw, ih) {
    const src = workCtx.getImageData(ix, iy, iw, ih);
    const sd = src.data;

    // Ước lượng độ sáng nền chủ đạo của ô bằng cách lấy mẫu các điểm rìa trong của ô
    const borderLums = [];
    const stepX = Math.max(1, Math.floor(iw / 20));
    const stepY = Math.max(1, Math.floor(ih / 14));
    for (let x = 1; x < iw - 1; x += stepX) {
      for (const y of [1, 2, ih - 3, ih - 2]) {
        if (y >= 0 && y < ih) {
          const idx = (y * iw + x) * 4;
          borderLums.push(0.299 * sd[idx] + 0.587 * sd[idx + 1] + 0.114 * sd[idx + 2]);
        }
      }
    }
    for (let y = 2; y < ih - 2; y += stepY) {
      for (const x of [1, 2, iw - 3, iw - 2]) {
        if (x >= 0 && x < iw) {
          const idx = (y * iw + x) * 4;
          borderLums.push(0.299 * sd[idx] + 0.587 * sd[idx + 1] + 0.114 * sd[idx + 2]);
        }
      }
    }
    borderLums.sort((a, b) => a - b);
    const bgLum = borderLums.length ? borderLums[Math.floor(borderLums.length * 0.65)] : 245;

    // Kiểm tra mực thực sự ở vùng lõi ô
    const cPadY = Math.max(2, Math.floor(ih * 0.13));
    const cPadX = Math.max(2, Math.floor(iw * 0.04));
    let inkCount = 0;
    let coreTotal = 0;
    const isDarkHeaderBg = bgLum < 102;

    for (let y = cPadY; y < ih - cPadY; y++) {
      for (let x = cPadX; x < iw - cPadX; x++) {
        coreTotal++;
        const idx = (y * iw + x) * 4;
        const r = sd[idx], g = sd[idx + 1], b = sd[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const isBlueHeaderFill = b > 135 && r < 85 && g > 85;
        if (isBlueHeaderFill) continue;

        if (isDarkHeaderBg) {
          // Chữ sáng trên nền tối
          if (lum > bgLum + 48) inkCount++;
        } else {
          // Chữ tối hoặc chữ đỏ/xanh đậm trên nền sáng / nền xám vừa / nền tô màu vàng-cyan
          const isColoredText = (r > 130 && g < 75 && b < 75) || (b > 130 && r < 65 && g < 85);
          const lumThresh = Math.min(155, bgLum - 32);
          if (lum < lumThresh || isColoredText) inkCount++;
        }
      }
    }

    if (coreTotal === 0 || inkCount < Math.max(10, coreTotal * 0.011)) {
      return null;
    }

    const zoom = 1.65;
    const pCanvas = document.createElement('canvas');
    pCanvas.width = Math.round(iw * zoom);
    pCanvas.height = Math.round(ih * zoom);
    const pCtx = pCanvas.getContext('2d');
    pCtx.fillStyle = '#ffffff';
    pCtx.fillRect(0, 0, pCanvas.width, pCanvas.height);
    pCtx.drawImage(workCtx.canvas, ix, iy, iw, ih, 0, 0, pCanvas.width, pCanvas.height);

    // Khử các nền tô màu (xanh dương, xanh cyan, vàng, xám đậm, xanh lá nhạt) để Tesseract đọc chữ rõ 100%
    const pImg = pCtx.getImageData(0, 0, pCanvas.width, pCanvas.height);
    const pd = pImg.data;
    for (let i = 0; i < pd.length; i += 4) {
      const r = pd[i], g = pd[i + 1], b = pd[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (isDarkHeaderBg) {
        // Đảo nền tối - chữ trắng thành nền trắng - chữ đen
        if (lum > bgLum + 40) {
          pd[i] = 20; pd[i + 1] = 20; pd[i + 2] = 20;
        } else {
          pd[i] = 255; pd[i + 1] = 255; pd[i + 2] = 255;
        }
        continue;
      }

      // Nền tiêu đề xanh dương (chữ đen) hoặc ô tô màu tươi (cyan, vàng, xanh lá, cam nhạt) hoặc ô tô xám
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      const isRedInk = r > 125 && g < 85 && b < 85 && (r - g > 50);
      const isBlueHeaderBg = b > 130 && r < 95;
      const isBrightHighlightBg = sat > 55 && lum > 118 && !isRedInk;
      const isGrayCellBg = bgLum < 205 && lum > bgLum - 22 && !isRedInk;

      if (isBlueHeaderBg || isBrightHighlightBg || isGrayCellBg) {
        pd[i] = 255; pd[i + 1] = 255; pd[i + 2] = 255;
      } else if (isRedInk) {
        // Chuyển chữ đỏ sang đen đậm để OCR đọc sắc nét như chữ in đen
        pd[i] = 25; pd[i + 1] = 25; pd[i + 2] = 25;
      }
    }
    pCtx.putImageData(pImg, 0, 0);

    return pCanvas;
  }

  /**
   * Thuật toán chính (Offline 100% — Không cần khóa API):
   * Tự động nhận diện đa biểu mẫu TKB + Trích xuất ngày tháng áp dụng
   */
  async function scanWithLocalVietnameseOCR(croppedCanvas, groupType, onProgress, options = {}) {
    if (!global.Tesseract) {
      throw new Error('Thư viện OCR chưa sẵn sàng. Vui lòng thử lại sau giây lát.');
    }

    if (onProgress) onProgress(10, 'Đang phân tích cấu trúc biểu mẫu Thời khóa biểu...');
    const targetW = Math.max(1400, Math.min(2050, Math.round(croppedCanvas.width * 1.55)));
    const scale = targetW / croppedCanvas.width;
    const targetH = Math.round(croppedCanvas.height * scale);

    const workCanvas = document.createElement('canvas');
    workCanvas.width = targetW;
    workCanvas.height = targetH;
    const wCtx = workCanvas.getContext('2d');
    wCtx.fillStyle = '#ffffff';
    wCtx.fillRect(0, 0, targetW, targetH);
    wCtx.drawImage(croppedCanvas, 0, 0, targetW, targetH);

    // Dạng lưới Buổi | Tiết | Thứ 2..CN có ô gộp nhiều tiết (TKB Cao đẳng / Đại học / THPT)
    const tietItems = await scanTietGridForm(workCanvas, groupType, onProgress, { ...options, scale });
    if (tietItems && tietItems.length) return tietItems;

    const grid = detectTableGridLines(workCanvas);
    const hasTableGrid = grid.xLines.length >= 4 && grid.yLines.length >= 3;

    if (hasTableGrid) {
      const gridItems = await recognizeStackedGridCells(workCanvas, grid, groupType, onProgress, options);
      if (gridItems.length > 0) return gridItems;
    }

    // Dự phòng cho biểu mẫu số 5: Ảnh chụp thông báo / Tin nhắn / Văn bản không kẻ khung
    if (onProgress) onProgress(24, 'Đang đọc văn bản Tiếng Việt tự do...');
    const result = await global.Tesseract.recognize(workCanvas, 'vie', offlineOcrOptions());
    const words = (result?.data?.words || []).filter((w) => (w.text || '').trim().length > 0);
    const fullText = result?.data?.text || '';
    return extractFromFreeformOrCoordinates(words, fullText, targetW, targetH, groupType, options);
  }

  async function scanTietGridForm(workCanvas, groupType, onProgress, options = {}) {
    if (!global.TietGridScanner) return null;
    let res = null;
    try {
      res = await global.TietGridScanner.scan(workCanvas, {
        ocrOptions: offlineOcrOptions(),
        periodPreset: options.periodPreset || 'standard_700',
        scale: options.scale || 1,
        onProgress,
      });
    } catch (err) {
      console.warn('TietGridScanner lỗi, dùng bộ quét cũ:', err);
      return null;
    }
    if (!res || !res.items.length) return null;
    const fallbackYear = options.fallbackYear || new Date().getFullYear();
    // "TỪ NGÀY 21/12/2026 ĐẾN NGÀY 27/12/2026" => Thứ Hai đầu tuần
    let anchor = null;
    for (const ln of `${res.topText || ''}\n${res.text || ''}`.split('\n')) {
      const dt = extractExplicitDateFromText(ln, fallbackYear, false);
      if (dt) { anchor = dt; break; }
    }
    // Ngày không ghi năm: chọn năm gần hôm nay nhất (TKB tháng 1 xem từ tháng 12 => năm sau)
    const nearYear = (cd) => {
      if (cd.y) return cd.y;
      const now = new Date();
      let best = now.getFullYear(), bd = Infinity;
      for (const y of [best - 1, best, best + 1]) {
        const dd = Math.abs(new Date(y, cd.m - 1, cd.d) - now);
        if (dd < bd) { bd = dd; best = y; }
      }
      return best;
    };
    let monday = anchor ? getMondayOfISO(anchor) : null;
    // Không có dòng "Từ ngày..." nhưng tiêu đề cột ghi ngày => suy ra tuần
    const withDate = res.items.find((it) => it.col_date);
    if (!monday && withDate) {
      const cd = withDate.col_date;
      monday = getMondayOfISO(toISODate(nearYear(cd), cd.m, cd.d));
      anchor = monday;
    }
    let items = res.items.map((it) => ({
      weekday: it.weekday,
      exact_date: it.col_date
        ? toISODate(nearYear(it.col_date), it.col_date.m, it.col_date.d)
        : (monday ? addDaysISO(monday, it.weekday) : ''),
      group_type: groupType,
      period_label: it.period_label,
      start_time: it.start_time,
      end_time: it.end_time,
      title: String(it.title || '').replace(/[{}[\]|]/g, ' ').replace(/\s+/g, ' ').trim(),
      location: it.location || '',
      subtitle: it.subtitle || '',
    }));
    if (options.nameFilter) {
      const f = items.filter((x) => matchesFuzzyNameFilter(`${x.title} ${x.subtitle}`, options.nameFilter));
      if (f.length) items = f;
    }
    items.sort((a, b) => (a.weekday - b.weekday) || String(a.start_time).localeCompare(String(b.start_time)));
    items.detectedAnchorDate = monday;
    items.rawDetectedDate = anchor;
    return items;
  }

  /**
   * Cắt từng ô có mực (hỗ trợ cả ô gộp dọc!), xếp thành 1 trang dọc sạch và đọc OCR Tiếng Việt 1 lần
   */
  async function recognizeStackedGridCells(workCanvas, grid, groupType, onProgress, options = {}) {
    const { xLines, yLines } = grid;
    const ctx = workCanvas.getContext('2d');
    const numRows = yLines.length - 1;
    const numCols = xLines.length - 1;

    const visitedCell = Array.from({ length: numRows }, () => Array(numCols).fill(false));
    const cellPatches = [];

    for (let r = 0; r < numRows; r++) {
      for (let c = 0; c < numCols; c++) {
        if (visitedCell[r][c]) continue;
        const x0 = xLines[c], x1 = xLines[c + 1];
        const cw = x1 - x0;
        if (cw < 20) {
          visitedCell[r][c] = true;
          continue;
        }

        // Gộp các ô khung giờ gộp dọc ở cột đầu tiên (như "17h45-19h15", "19h30-21h" không có đường kẻ ngang ở cột 0)
        let rEnd = r;
        const maxMergeSpan = c === 0 ? 3 : 1;
        while (
          rEnd + 1 < numRows &&
          (rEnd - r + 1) < maxMergeSpan &&
          (yLines[rEnd + 1] - yLines[r]) < workCanvas.height * 0.28 &&
          !hasHorizontalBorderInCol(grid, yLines[rEnd + 1], x0, x1)
        ) {
          rEnd++;
        }
        for (let rr = r; rr <= rEnd; rr++) visitedCell[rr][c] = true;

        const y0 = yLines[r], y1 = yLines[rEnd + 1];
        const ch = y1 - y0;
        if (ch < 15) continue;

        const padX = Math.max(4, Math.floor(cw * 0.065));
        const padY = Math.max(4, Math.floor(ch * 0.09));
        const ix = x0 + padX, iy = y0 + padY;
        const iw = cw - padX * 2, ih = ch - padY * 2;
        if (iw <= 10 || ih <= 10) continue;

        const pCanvas = buildCleanCellPatch(ctx, ix, iy, iw, ih);
        if (!pCanvas) continue;

        cellPatches.push({ r, rEnd, c, canvas: pCanvas });
      }
    }

    if (!cellPatches.length) return [];

    const GAP_Y = cellPatches.length > 35 ? 36 : 56;
    const MARGIN_X = 36;
    let maxPatchW = 320;
    let totalStackH = GAP_Y;
    for (const p of cellPatches) {
      if (p.canvas.width > maxPatchW) maxPatchW = p.canvas.width;
      p.yTop = totalStackH;
      p.yBottom = totalStackH + p.canvas.height;
      totalStackH += p.canvas.height + GAP_Y;
    }

    const stackCanvas = document.createElement('canvas');
    stackCanvas.width = maxPatchW + MARGIN_X * 2;
    stackCanvas.height = totalStackH;
    const sCtx = stackCanvas.getContext('2d');
    sCtx.fillStyle = '#ffffff';
    sCtx.fillRect(0, 0, stackCanvas.width, stackCanvas.height);

    for (const p of cellPatches) {
      sCtx.drawImage(p.canvas, MARGIN_X, p.yTop);
    }

    if (onProgress) onProgress(22, `Đang đọc ${cellPatches.length} ô dữ liệu Tiếng Việt...`);
    const ocrRes = await global.Tesseract.recognize(stackCanvas, 'vie', {
      ...offlineOcrOptions(),
      logger: (m) => {
        if (m.status === 'recognizing text' && onProgress) {
          const pct = Math.round(24 + (m.progress || 0) * 68);
          onProgress(pct, `Đang nhận diện chữ Tiếng Việt... ${pct}%`);
        }
      },
    });

    if (onProgress) onProgress(95, 'Đang nhận diện biểu mẫu & gắn đúng Thứ / Ngày tháng...');

    const cellText = Array.from({ length: numRows }, () => Array.from({ length: numCols }, () => ''));
    const cellLines = Array.from({ length: numRows }, () => Array.from({ length: numCols }, () => []));
    const allWords = (ocrRes?.data?.words || []).filter((w) => (w.text || '').trim().length > 0);

    for (const p of cellPatches) {
      const wInPatch = allWords.filter((w) => {
        const cy = (w.bbox.y0 + w.bbox.y1) / 2;
        return cy >= p.yTop && cy <= p.yBottom;
      });
      if (!wInPatch.length) continue;

      wInPatch.sort((a, b) => {
        const dy = a.bbox.y0 - b.bbox.y0;
        if (Math.abs(dy) > 15) return dy;
        return a.bbox.x0 - b.bbox.x0;
      });

      // Tách dòng trực quan bên trong cùng 1 ô (hữu ích khi 1 ô trung tâm chứa 2 lớp hoặc dòng phụ "Từ 13h15")
      const lines = [];
      let curLine = [wInPatch[0]];
      for (let i = 1; i < wInPatch.length; i++) {
        const prevY = (curLine[curLine.length - 1].bbox.y0 + curLine[curLine.length - 1].bbox.y1) / 2;
        const curY = (wInPatch[i].bbox.y0 + wInPatch[i].bbox.y1) / 2;
        if (Math.abs(curY - prevY) > 18) {
          lines.push(cleanOcrCellText(curLine.map((x) => x.text).join(' ')));
          curLine = [wInPatch[i]];
        } else {
          curLine.push(wInPatch[i]);
        }
      }
      lines.push(cleanOcrCellText(curLine.map((x) => x.text).join(' ')));
      const validLines = lines.filter((l) => l.length > 0);
      const joined = cleanOcrCellText(validLines.join(' '));

      if (p.c === 0) {
        // Cột đầu (khung giờ / ca gộp dọc): điền cho tất cả các dòng con của ô gộp
        for (let rr = p.r; rr <= p.rEnd; rr++) {
          cellText[rr][p.c] = joined;
          cellLines[rr][p.c] = validLines;
        }
      } else {
        cellText[p.r][p.c] = joined;
        cellLines[p.r][p.c] = validLines;
      }
    }

    // Ưu tiên bộ đọc cấu trúc chung (ScheduleParser): hiểu "Giáo viên", "Buổi sáng/chiều",
    // nhiều khối TKB trong 1 ảnh. Không nhận ra thì dùng bộ tách ô cũ bên dưới.
    const structured = parseCellMatrixWithScheduleParser(cellLines, groupType, options);
    if (structured && structured.length) return structured;

    return parseMultiFormCellMatrix(cellText, cellLines, yLines, numRows, numCols, groupType, options);
  }

  function parseCellMatrixWithScheduleParser(cellLines, groupType, options = {}) {
    const SP = global.ScheduleParser;
    if (!SP) return null;
    try {
      const grid = cellLines.map((row) => row.map((lines) => (lines || []).join('\n')));
      const res = SP.parseGrid(grid, {
        periodPreset: options.periodPreset || 'standard_700',
        fallbackYear: options.fallbackYear,
        ocr: true,
      });
      if (!res.items.length || !res.meta.formats.has('grid')) return null;
      let items = res.items;
      if (options.nameFilter && res.meta.teachers.length) {
        const who = SP.pickTeacher(res.meta.teachers, options.nameFilter);
        if (who) items = items.filter((x) => x.teacher === who);
      }
      return items.map((it) => ({
        weekday: it.weekday,
        exact_date: it.task_date || '',
        group_type: groupType,
        period_label: it.period_label,
        start_time: it.start_time,
        end_time: it.end_time,
        title: cleanOcrCellText(String(it.title || '').replace(/\s*•\s*/g, ' ')),
        location: '',
        subtitle: '',
        teacher: it.teacher || '',
      }));
    } catch (e) {
      return null;
    }
  }

  /**
   * Tách thông minh nội dung 1 ô thành 1 hoặc nhiều mục lịch (hỗ trợ ô có ghi giờ riêng hoặc ô gộp 2 lớp dạy thêm)
   */
  function expandCellIntoEntries(rawVal, lines, defaultStart, defaultEnd, periodsCfg) {
    if (!rawVal) return [];
    if (!/[A-Za-zÀ-ỹ0-9]{2,}/.test(rawVal)) return [];
    if (rawVal.length <= 2 && !/\d/.test(rawVal)) return [];
    if (/^(buổi|thứ|chủ nhật|giáo viên|tiết|giờ học|thời gian|ghi chú|thời\s*khóa\s*biểu|thoi\s*khoa\s*bieu)/i.test(rawVal)) return [];
    if (/thời\s*khóa\s*biểu|thoi\s*khoa\s*bieu/i.test(rawVal)) return [];

    // Nếu ô chỉ có 1 dòng hoặc dòng 2 là phần nối tiếp câu / môn học / thời gian của dòng 1
    if (!lines || lines.length <= 1) {
      const ct = parseTimeRangeFromText(rawVal, periodsCfg);
      return [{
        title: rawVal,
        start_time: ct ? ct.start : defaultStart,
        end_time: ct ? ct.end : defaultEnd,
      }];
    }

    // Kiểm tra dòng phụ chỉ ghi giờ (VD: Dòng 1: "9 yếu dưới+trên TQK", Dòng 2: "Từ 13h15")
    const joinedAll = cleanOcrCellText(lines.join(' '));
    const hasContinuationWord = lines.slice(1).some((l) =>
      /^(học|trí\s*tuệ|hoạt\s*động|trải\s*nghiệm|nghiệm|từ\s*\d|lúc\s*\d|\d{1,2}[hg:]\d|phòng|p\.\d|\()/i.test(l)
    );

    if (hasContinuationWord) {
      const ct = parseTimeRangeFromText(joinedAll, periodsCfg);
      return [{
        title: joinedAll,
        start_time: ct ? ct.start : defaultStart,
        end_time: ct ? ct.end : defaultEnd,
      }];
    }

    // Kiểm tra xem có phải ô trung tâm chứa 2 ca/lớp độc lập trên từng dòng không (VD: "12G1 2.2" và "9 yếu 1.1+2.1", hoặc "11G1 trệt TQK" và "T/cường 9 TQK")
    const looksLikeSeparateClasses = lines.length >= 2 && lines.every((l) =>
      l.length >= 4 && /^(?:\d{1,2}\s*[A-Za-zÀ-ỹ]|lớp\s*\d|t\/?cường|ca\s*\d|nhóm\s*\d)/i.test(l)
    );

    if (looksLikeSeparateClasses) {
      return lines.map((l) => {
        const ct = parseTimeRangeFromText(l, periodsCfg);
        return {
          title: l,
          start_time: ct ? ct.start : defaultStart,
          end_time: ct ? ct.end : defaultEnd,
        };
      });
    }

    const ct = parseTimeRangeFromText(joinedAll, periodsCfg);
    return [{
      title: joinedAll,
      start_time: ct ? ct.start : defaultStart,
      end_time: ct ? ct.end : defaultEnd,
    }];
  }

  /**
   * BỘ GIẢI MÃ ĐA BIỂU MẪU (MULTI-FORM MATRIX PARSER):
   * Tự động phát hiện ảnh thuộc Form 1, Form 2, Form 3 (Xoay ngang), hay Form 4 (Danh sách theo Ngày)
   */
  function parseMultiFormCellMatrix(cellText, cellLines, yLines, numRows, numCols, groupType, options = {}) {
    const periodsCfg = getPeriodsConfig(options.periodPreset);
    const fallbackYear = options.fallbackYear || new Date().getFullYear();
    const nameFilter = (options.nameFilter || '').trim().toLowerCase();

    // 1. Quét toàn bảng tìm Ngày hiệu lực ("Có tác dụng 14/12/26", "Từ ngày 15/12/2026"...)
    let detectedAnchorDate = null;
    for (let r = 0; r < numRows; r++) {
      const rowJoined = cellText[r].join(' ');
      if (/tác\s*dụng|tac\s*dung|áp\s*dụng|ap\s*dung|từ\s*ngày|tu\s*ngay|tuần|tuan/i.test(rowJoined)) {
        const dt = extractExplicitDateFromText(rowJoined, fallbackYear, true);
        if (dt) {
          detectedAnchorDate = dt;
          break;
        }
      }
    }
    if (!detectedAnchorDate) {
      for (let r = 0; r < Math.min(4, numRows); r++) {
        const dt = extractExplicitDateFromText(cellText[r].join(' '), fallbackYear, false);
        if (dt) {
          detectedAnchorDate = dt;
          break;
        }
      }
    }

    // 2. Đo tín hiệu hướng bảng: Cột = Thứ/Ngày vs Hàng = Thứ/Ngày vs Danh sách Lịch theo Ngày
    let maxRowWeekdayHits = 0;
    for (let r = 0; r < numRows; r++) {
      let hits = 0;
      for (let c = 0; c < numCols; c++) {
        if (detectWeekdayFromHeader(cellText[r][c]) >= 0) hits++;
      }
      if (hits > maxRowWeekdayHits) maxRowWeekdayHits = hits;
    }

    let col0WeekdayOrDateHits = 0;
    for (let r = 0; r < numRows; r++) {
      const c0 = cellText[r][0] || '';
      const c1 = cellText[r][1] || '';
      if (
        detectWeekdayFromHeader(c0) >= 0 ||
        extractExplicitDateFromText(c0, fallbackYear, false) ||
        (numCols >= 3 && detectWeekdayFromHeader(c1) >= 0 && extractExplicitDateFromText(c0, fallbackYear, true))
      ) {
        col0WeekdayOrDateHits++;
      }
    }

    let detectedForm = 'grid_standard';
    let items = [];

    // Kiểm tra Form 3 & Form 4 khi các dòng là Thứ hoặc Ngày tháng (col0WeekdayOrDateHits >= 2 và > maxRowWeekdayHits)
    if (col0WeekdayOrDateHits >= 2 && maxRowWeekdayHits < 2) {
      // Tìm dòng tiêu đề khung giờ của bảng xoay ngang (có thể nằm ở r = 0, 1 hoặc 2 ngay dưới tên bảng)
      let transposedHeaderRow = -1;
      let bestHeaderTimeCols = 0;
      for (let hr = 0; hr < Math.min(3, numRows); hr++) {
        const rowTxt = (cellText[hr] || []).join(' ').toLowerCase();
        if (/nội\s*dung|môn|công\s*việc|lớp\s*dạy/i.test(rowTxt)) continue;
        let tHits = 0;
        for (let c = 1; c < numCols; c++) {
          const hTxt = cellText[hr]?.[c] || '';
          if (parseTimeRangeFromText(hTxt, periodsCfg) || /ti[ếêe]t\s*\d|ca\s*\d|s[áa]ng|chi[ềêe]u|t[ốôo]i/i.test(hTxt)) {
            tHits++;
          }
        }
        if (tHits > bestHeaderTimeCols) {
          bestHeaderTimeCols = tHits;
          transposedHeaderRow = hr;
        }
      }

      if (bestHeaderTimeCols >= 2 && transposedHeaderRow >= 0) {
        detectedForm = 'transposed_row_days';
        items = parseTransposedRowDaysMatrix(cellText, cellLines, numRows, numCols, groupType, periodsCfg, fallbackYear, transposedHeaderRow);
      } else {
        detectedForm = 'date_agenda_list';
        items = parseDateAgendaListMatrix(cellText, numRows, numCols, groupType, periodsCfg, fallbackYear);
      }
    } else {
      // Form 1 & Form 2: Bảng Cột = Thứ (có thể kèm ngày trên cột như "Thứ 2 (15/12)"), Hàng = Tiết / Khung giờ / Ca gộp
      items = parseColumnDaysMatrix(cellText, cellLines, yLines, numRows, numCols, groupType, periodsCfg, fallbackYear, nameFilter);
    }

    // Nếu người dùng nhập bộ lọc Tên / Ký hiệu cho bảng chung (như bảng trung tâm có nhiều giáo viên/lớp)
    if (nameFilter && items.length > 0 && !items._filteredBySectionHeader) {
      const filtered = items.filter((it) =>
        matchesFuzzyNameFilter(`${it.title} ${it.location || ''} ${it.subtitle || ''}`, nameFilter)
      );
      if (filtered.length > 0) items = filtered;
    }

    // Nếu có dòng mang exact_date mà chưa có detectedAnchorDate, suy ra ngày Thứ Hai đầu tuần từ dòng đó
    if (!detectedAnchorDate) {
      const firstWithDate = items.find((it) => it.exact_date);
      if (firstWithDate) {
        detectedAnchorDate = getMondayOfISO(firstWithDate.exact_date);
      }
    }

    const deduped = deduplicateScannedItems(items);
    deduped.detectedAnchorDate = detectedAnchorDate ? getMondayOfISO(detectedAnchorDate) : null;
    deduped.rawDetectedDate = detectedAnchorDate || null;
    deduped.detectedForm = detectedForm;
    return deduped;
  }

  function colTextHasClassCode(rowArr) {
    const joined = (rowArr || []).slice(1).join(' ');
    return /\b\d{1,2}[A-Za-z]\d{0,2}\b/.test(joined) || !!parseTimeRangeFromText(joined);
  }

  /**
   * Giải mã Form 1 & Form 2: Cột = Thứ 2..Chủ Nhật (kèm ngày nếu có), Hàng = Tiết 1..5 hoặc Khung giờ trung tâm
   */
  function parseColumnDaysMatrix(cellText, cellLines, yLines, numRows, numCols, groupType, periodsCfg, fallbackYear, nameFilter) {
    let colToWeekday = {};
    let colToExactDate = {};
    let currentSession = 'morning';
    let headerBlockCount = 0;
    let periodCounterInBlock = 0;
    let lastTimeRange = null;
    let hasTeacherSections = false;
    let activeSectionMatchesFilter = true;
    let filteredBySectionHeader = false;
    let maxSeenPeriodInSession = 0;
    const items = [];

    const tableHasPeriodNumbers = cellText.some((row) => /^(?:ti[ếêe]t\s*)?[1-9]$/i.test((row[0] || '').trim()));

    // Tìm dòng tiêu đề Thứ đầu tiên để không bao giờ đọc nhầm dòng tên bảng "THỜI KHÓA BIỂU" phía trên thành Tiết 1
    let firstWeekdayHeaderRow = -1;
    for (let r = 0; r < numRows; r++) {
      let hHits = 0;
      for (let c = 0; c < numCols; c++) {
        if (detectWeekdayFromHeader(cellText[r][c]) >= 0) hHits++;
      }
      if (hHits >= 2) {
        firstWeekdayHeaderRow = r;
        break;
      }
    }

    // Kiểm tra trước xem ảnh có chứa nhiều bảng của nhiều Giáo viên ("Giáo viên: Nguyễn...") không
    if (nameFilter) {
      for (let r = 0; r < numRows; r++) {
        const rt = cellText[r].join(' ').toLowerCase();
        if (/giáo\s*viên|giao\s*vien|giảng\s*viên|nhân\s*viên/i.test(rt)) {
          hasTeacherSections = true;
          break;
        }
      }
    }

    for (let r = 0; r < numRows; r++) {
      const fullRowText = cellText[r].join(' ').toLowerCase();
      const rowHeight = yLines[r + 1] - yLines[r];

      // Nếu là dòng "Giáo viên: ..." trong ảnh chụp chung cả tổ bộ môn
      if (/giáo\s*viên|giao\s*vien|giảng\s*viên/i.test(fullRowText) || stripAccents(fullRowText).includes('giao vien')) {
        if (hasTeacherSections && nameFilter) {
          activeSectionMatchesFilter = matchesFuzzyNameFilter(fullRowText, nameFilter);
          if (activeSectionMatchesFilter) {
            filteredBySectionHeader = true;
            currentSession = 'morning';
            headerBlockCount = 0;
            maxSeenPeriodInSession = 0;
          }
        }
        continue;
      }

      if (firstWeekdayHeaderRow > 0 && r < firstWeekdayHeaderRow) {
        continue;
      }

      if (/có\s*tác\s*dụng|co\s*tac\s*dung|áp\s*dụng\s*từ/i.test(fullRowText)) {
        continue;
      }

      if (/bu[ổôoơ]i\s*s[áa]ng/.test(fullRowText) && cellText[r].filter(Boolean).length <= 2) {
        currentSession = 'morning';
        periodCounterInBlock = 0;
        maxSeenPeriodInSession = 0;
        lastTimeRange = null;
        continue;
      }
      if (/bu[ổôoơ]i\s*chi[ềêe]u/.test(fullRowText) && cellText[r].filter(Boolean).length <= 2) {
        currentSession = 'afternoon';
        periodCounterInBlock = 0;
        maxSeenPeriodInSession = 0;
        lastTimeRange = null;
        continue;
      }
      if (/bu[ổôoơ]i\s*t[ốôo]i/.test(fullRowText) && cellText[r].filter(Boolean).length <= 2) {
        currentSession = 'evening';
        periodCounterInBlock = 0;
        lastTimeRange = null;
        continue;
      }

      // Kiểm tra dòng tiêu đề cột Thứ 2 .. Thứ 7 / Chủ Nhật (có thể ghi kèm ngày "Thứ 2 15/12")
      let headerHits = 0;
      const candidateMap = {};
      const candidateDateMap = {};
      for (let c = 0; c < numCols; c++) {
        const hCell = cellText[r][c];
        const wd = detectWeekdayFromHeader(hCell);
        if (wd >= 0) {
          candidateMap[c] = wd;
          headerHits++;
          const hDate = extractExplicitDateFromText(hCell, fallbackYear, true);
          if (hDate) candidateDateMap[c] = hDate;
        }
      }

      const looksLikeBlueWeekdayHeader =
        headerHits >= 2 ||
        (headerHits === 1 && !colTextHasClassCode(cellText[r]) && !(cellText[r][0] || '').trim());

      if (looksLikeBlueWeekdayHeader) {
        headerBlockCount++;
        if ((headerBlockCount >= 2 || maxSeenPeriodInSession >= 3) && currentSession === 'morning') {
          currentSession = 'afternoon';
        }
        periodCounterInBlock = 0;
        maxSeenPeriodInSession = 0;
        lastTimeRange = null;
        const knownCols = Object.keys(candidateMap).map(Number).sort((a, b) => a - b);
        const anchorCol = knownCols[0];
        const anchorWd = candidateMap[anchorCol];
        colToWeekday = {};
        colToExactDate = {};

        // Kiểm tra xem dòng ngay bên dưới dòng Thứ có phải là dòng ghi riêng Ngày (14/12 | 15/12 | 16/12...) không
        let nextRowDates = {};
        if (r + 1 < numRows) {
          let dateHitsNextRow = 0;
          for (let c = 1; c < numCols; c++) {
            const dtNext = extractExplicitDateFromText(cellText[r + 1][c], fallbackYear, true);
            if (dtNext && (cellText[r + 1][c] || '').length <= 12) {
              nextRowDates[c] = dtNext;
              dateHitsNextRow++;
            }
          }
          if (dateHitsNextRow >= 2) {
            Object.assign(candidateDateMap, nextRowDates);
          }
        }

        const dateAnchorCols = Object.keys(candidateDateMap).map(Number);
        for (let c = 1; c < numCols; c++) {
          if (candidateMap[c] !== undefined) {
            colToWeekday[c] = candidateMap[c];
          } else {
            const est = anchorWd + (c - anchorCol);
            if (est >= 0 && est <= 6) colToWeekday[c] = est;
          }
          if (candidateDateMap[c]) {
            colToExactDate[c] = candidateDateMap[c];
          } else if (dateAnchorCols.length > 0 && colToWeekday[c] !== undefined) {
            const refC = dateAnchorCols[0];
            const refWd = colToWeekday[refC];
            if (refWd !== undefined) {
              colToExactDate[c] = addDaysISO(candidateDateMap[refC], colToWeekday[c] - refWd);
            }
          }
        }
        continue;
      }

      // Bỏ qua khối của giáo viên khác nếu đang lọc theo tên trên TKB toàn trường
      if (hasTeacherSections && nameFilter && !activeSectionMatchesFilter) {
        continue;
      }

      // Bỏ qua dòng chỉ toàn ngày tháng ngay dưới header Thứ
      let onlyDatesInRow = 0;
      let nonEmptyInRow = 0;
      for (let c = 1; c < numCols; c++) {
        if (cellText[r][c]) {
          nonEmptyInRow++;
          if (extractExplicitDateFromText(cellText[r][c], fallbackYear, true) && cellText[r][c].length <= 12) {
            onlyDatesInRow++;
          }
        }
      }
      if (nonEmptyInRow >= 2 && onlyDatesInRow === nonEmptyInRow) continue;

      if (Object.keys(colToWeekday).length === 0 && numCols >= 6 && numCols <= 8) {
        for (let c = 1; c < numCols; c++) {
          if (c - 1 <= 6) colToWeekday[c] = c - 1;
        }
      }

      if (tableHasPeriodNumbers && !(cellText[r][0] || '').trim() && !lastTimeRange && !colTextHasClassCode(cellText[r])) {
        continue;
      }

      if (rowHeight > 18) {
        periodCounterInBlock++;
      }
      if (!fullRowText.trim()) continue;

      const col0 = cellText[r][0] || '';
      let rowStart = groupType === 'secondary' ? '17:45' : '07:00';
      let rowEnd = groupType === 'secondary' ? '19:15' : '07:45';
      let rowPeriodLabel = '';

      const explicitRange = parseTimeRangeFromText(col0, periodsCfg);
      const periodNumMatch = col0.match(/^(?:ti[ếêe]t\s*)?([1-9]|10)$/i);
      const rawPeriodNum = periodNumMatch ? parseInt(periodNumMatch[1], 10) : 0;

      if (rawPeriodNum >= 1 && rawPeriodNum <= 2 && maxSeenPeriodInSession >= 4 && currentSession === 'morning') {
        currentSession = 'afternoon';
        periodCounterInBlock = rawPeriodNum;
        maxSeenPeriodInSession = 0;
      }
      if (periodCounterInBlock === 6 && maxSeenPeriodInSession >= 5 && currentSession === 'morning' && !col0) {
        // Bỏ qua dòng ngăn cách trống / "Buổi chiều" nằm giữa 5 tiết sáng và 5 tiết chiều
        currentSession = 'afternoon';
        periodCounterInBlock = 0;
        maxSeenPeriodInSession = 0;
        continue;
      }

      if (explicitRange) {
        rowStart = explicitRange.start;
        rowEnd = explicitRange.end;
        rowPeriodLabel = explicitRange.label || col0;
        lastTimeRange = { start: rowStart, end: rowEnd, label: rowPeriodLabel };
      } else if (rawPeriodNum >= 1 && rawPeriodNum <= 10) {
        if (rawPeriodNum <= 5 && rawPeriodNum > maxSeenPeriodInSession) {
          maxSeenPeriodInSession = rawPeriodNum;
        }
        const isAft = currentSession === 'afternoon' || rawPeriodNum >= 6;
        const pIdx = rawPeriodNum >= 6 ? rawPeriodNum - 5 : rawPeriodNum;
        const sessKey = isAft ? 'afternoon' : 'morning';
        const pCfg = periodsCfg[sessKey][Math.max(1, Math.min(5, pIdx))];
        rowStart = pCfg.start;
        rowEnd = pCfg.end;
        rowPeriodLabel = pCfg.label;
        lastTimeRange = null;
      } else if (!col0 && lastTimeRange) {
        // Dòng phụ của ca gộp (VD: dòng thứ 2 của khung giờ 17h45-19h15 hoặc 19h30-21h ở trung tâm!)
        rowStart = lastTimeRange.start;
        rowEnd = lastTimeRange.end;
        rowPeriodLabel = lastTimeRange.label;
      } else if (periodCounterInBlock >= 1 && periodCounterInBlock <= 5 && currentSession !== 'evening' && !lastTimeRange) {
        if (periodCounterInBlock > maxSeenPeriodInSession) {
          maxSeenPeriodInSession = periodCounterInBlock;
        }
        const sessKey = currentSession === 'afternoon' ? 'afternoon' : 'morning';
        const pCfg = periodsCfg[sessKey][periodCounterInBlock];
        rowStart = pCfg.start;
        rowEnd = pCfg.end;
        rowPeriodLabel = pCfg.label;
      } else if (col0) {
        rowPeriodLabel = col0;
      }

      for (const [colStr, weekday] of Object.entries(colToWeekday)) {
        const c = Number(colStr);
        if (c === 0 || c >= numCols) continue;
        const val = cellText[r][c];
        const lines = cellLines[r]?.[c] || [val];
        const entries = expandCellIntoEntries(val, lines, rowStart, rowEnd, periodsCfg);

        for (const ent of entries) {
          items.push({
            weekday: Number(weekday),
            exact_date: colToExactDate[c] || '',
            group_type: groupType,
            period_label: rowPeriodLabel,
            start_time: ent.start_time,
            end_time: ent.end_time,
            title: ent.title,
            location: '',
            subtitle: '',
          });
        }
      }
    }

    items._filteredBySectionHeader = filteredBySectionHeader;
    return items;
  }

  /**
   * Giải mã Form 3 (Bảng Xoay Ngang): Hàng = Thứ 2..CN hoặc Ngày (14/12..20/12), Cột = Buổi / Tiết / Ca
   */
  function parseTransposedRowDaysMatrix(cellText, cellLines, numRows, numCols, groupType, periodsCfg, fallbackYear, headerRowIdx = 0) {
    const colTimeConfigs = {};
    const startDataRow = headerRowIdx + 1;
    for (let c = 1; c < numCols; c++) {
      const h0 = cellText[headerRowIdx]?.[c] || '';
      const tr = parseTimeRangeFromText(h0, periodsCfg);
      if (tr) {
        colTimeConfigs[c] = { start: tr.start, end: tr.end, label: tr.label || h0 };
      } else {
        const pMatch = h0.match(/^([1-9]|10)$/);
        if (pMatch) {
          const pNum = parseInt(pMatch[1], 10);
          const sess = pNum >= 6 ? periodsCfg.afternoon[pNum - 5] : periodsCfg.morning[Math.min(5, pNum)];
          colTimeConfigs[c] = { start: sess.start, end: sess.end, label: sess.label };
        } else {
          const fallbackSlot = periodsCfg.morning[Math.min(5, c)] || { start: '07:30', end: '09:00', label: h0 };
          colTimeConfigs[c] = { start: fallbackSlot.start, end: fallbackSlot.end, label: h0 || fallbackSlot.label };
        }
      }
    }

    let maxSeenPeriodInSession = 0;
    const items = [];
    for (let r = startDataRow; r < numRows; r++) {
      const c0 = cellText[r][0] || '';
      let wd = detectWeekdayFromHeader(c0);
      const exactDt = extractExplicitDateFromText(c0, fallbackYear, true);
      if (wd < 0 && exactDt) {
        wd = isoToWeekdayMonday0(exactDt);
      }
      if (wd < 0) continue;

      for (let c = 1; c < numCols; c++) {
        const val = cellText[r][c];
        if (!val) continue;
        const cfg = colTimeConfigs[c] || { start: '07:30', end: '09:00', label: '' };
        const entries = expandCellIntoEntries(val, cellLines[r]?.[c] || [val], cfg.start, cfg.end, periodsCfg);
        for (const ent of entries) {
          items.push({
            weekday: wd,
            exact_date: exactDt || '',
            group_type: groupType,
            period_label: cfg.label,
            start_time: ent.start_time,
            end_time: ent.end_time,
            title: ent.title,
            location: '',
            subtitle: '',
          });
        }
      }
    }
    return items;
  }

  /**
   * Giải mã Form 4 (Bảng Danh Sách Theo Ngày / Lịch Thi / Lịch Công Tác Tuần):
   * Các cột dạng: [Ngày / Thứ] | [Thứ / Buổi / Giờ] | [Nội dung / Môn / Lớp] | [Phòng / Địa điểm]
   */
  function parseDateAgendaListMatrix(cellText, numRows, numCols, groupType, periodsCfg, fallbackYear) {
    let maxSeenPeriodInSession = 0;
    const items = [];
    let lastWeekday = -1;
    let lastExactDate = '';

    for (let r = 0; r < numRows; r++) {
      const rowCells = cellText[r].map((x) => (x || '').trim());
      const joinedLower = rowCells.join(' ').toLowerCase();
      if (!joinedLower) continue;
      if (/^(ngày|thứ|stt)\b/.test(joinedLower) && /nội\s*dung|môn|công\s*việc|thời\s*gian|giờ/i.test(joinedLower)) {
        continue;
      }
      if (/áp\s*dụng\s*từ|có\s*tác\s*dụng|thời\s*khóa\s*biểu/i.test(joinedLower) && rowCells.filter(Boolean).length <= 2) {
        continue;
      }

      let wd = -1;
      let exactDt = '';
      let start = '07:30';
      let end = '09:00';
      let periodLabel = '';
      let location = '';
      const contentParts = [];

      for (let c = 0; c < numCols; c++) {
        const val = rowCells[c];
        if (!val) continue;

        const cellDt = c <= 2 ? extractExplicitDateFromText(val, fallbackYear, c <= 1) : null;
        const cellWd = c <= 2 ? detectWeekdayFromHeader(val) : -1;
        const cellTime = parseTimeRangeFromText(val, periodsCfg);

        if (cellDt && val.length <= 24) {
          exactDt = cellDt;
          if (cellWd >= 0) wd = cellWd;
          else wd = isoToWeekdayMonday0(cellDt);
          continue;
        }
        if (cellWd >= 0 && val.length <= 16) {
          wd = cellWd;
          continue;
        }
        if (cellTime && val.length <= 22 && c <= 2) {
          start = cellTime.start;
          end = cellTime.end;
          periodLabel = cellTime.label || val;
          continue;
        }
        if (c === numCols - 1 && numCols >= 4 && /^(?:phòng|p\.|cs|cơ\s*sở|hội\s*trường|[a-z]\d{2,3})/i.test(val)) {
          location = val;
          continue;
        }
        contentParts.push(val);
      }

      if (wd < 0 && !exactDt) {
        wd = lastWeekday;
        exactDt = lastExactDate;
      } else {
        if (wd >= 0) lastWeekday = wd;
        if (exactDt) lastExactDate = exactDt;
      }

      const fullContent = contentParts.join(' — ').trim();
      if (wd >= 0 && fullContent.length >= 2) {
        const inlineTime = parseTimeRangeFromText(fullContent, periodsCfg);
        items.push({
          weekday: wd,
          exact_date: exactDt,
          group_type: groupType,
          period_label: periodLabel,
          start_time: inlineTime ? inlineTime.start : start,
          end_time: inlineTime ? inlineTime.end : end,
          title: fullContent,
          location,
          subtitle: '',
        });
      }
    }
    return items;
  }

  /**
   * Giải mã Form 5: Văn bản lịch tự do / Tin nhắn thông báo lịch tuần hoặc TKB không kẻ khung
   */
  function extractFromFreeformOrCoordinates(words, fullText, imgW, imgH, groupType, options = {}) {
    const periodsCfg = getPeriodsConfig(options.periodPreset);
    const fallbackYear = options.fallbackYear || new Date().getFullYear();
    const lines = String(fullText || '')
      .split(/\r?\n/)
      .map((l) => cleanOcrCellText(l))
      .filter((l) => l.length >= 3);

    let detectedAnchorDate = null;
    const freeItems = [];
    let curWd = -1;
    let curDate = '';

    for (const line of lines) {
      if (/tác\s*dụng|áp\s*dụng|từ\s*ngày|tuần/i.test(line) && !detectedAnchorDate) {
        const dt = extractExplicitDateFromText(line, fallbackYear, true);
        if (dt) detectedAnchorDate = dt;
      }

      const wd = detectWeekdayFromHeader(line);
      const dt = extractExplicitDateFromText(line, fallbackYear, wd >= 0);
      const tr = parseTimeRangeFromText(line, periodsCfg);

      if (wd >= 0 || dt) {
        curWd = wd >= 0 ? wd : isoToWeekdayMonday0(dt);
        curDate = dt || '';
        // Nếu trên cùng dòng sau dấu ":" hoặc "-" có ghi luôn ca học (VD: "Thứ 2 (15/12): 17h45-19h15 Lớp 10A")
        const cleanedBody = line
          .replace(/^(?:thứ\s*[2-7]|thứ\s*(?:hai|ba|tư|năm|sáu|bảy)|chủ\s*nhật|t[2-7]|cn)\b/i, '')
          .replace(/\(\s*\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\s*\)/, '')
          .replace(/^\s*\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\s*/, '')
          .replace(/^[\s:–\-]+/, '')
          .trim();

        if (cleanedBody.length >= 3) {
          freeItems.push({
            weekday: curWd,
            exact_date: curDate,
            group_type: groupType,
            period_label: tr?.label || '',
            start_time: tr ? tr.start : (groupType === 'secondary' ? '17:45' : '07:30'),
            end_time: tr ? tr.end : (groupType === 'secondary' ? '19:15' : '09:00'),
            title: cleanedBody,
            location: '',
            subtitle: '',
          });
        }
      } else if (curWd >= 0 && tr) {
        freeItems.push({
          weekday: curWd,
          exact_date: curDate,
          group_type: groupType,
          period_label: tr.label || '',
          start_time: tr.start,
          end_time: tr.end,
          title: line,
          location: '',
          subtitle: '',
        });
      }
    }

    if (freeItems.length >= 2) {
      const out = deduplicateScannedItems(freeItems);
      out.detectedAnchorDate = detectedAnchorDate ? getMondayOfISO(detectedAnchorDate) : null;
      out.detectedForm = 'freeform_lines';
      return out;
    }

    // Dự phòng theo tọa độ cột Thứ trên ảnh không viền
    const sorted = [...words].sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
    const colCenters = [];
    let headerY = 0;

    for (let i = 0; i < sorted.length; i++) {
      const combined = sorted[i].text + ' ' + (sorted[i + 1]?.text || '');
      const wd = detectWeekdayFromHeader(combined);
      if (wd >= 0 && !colCenters.some((x) => x.weekday === wd)) {
        colCenters.push({
          weekday: wd,
          cx: (sorted[i].bbox.x0 + (sorted[i + 1]?.bbox.x1 || sorted[i].bbox.x1)) / 2,
        });
        headerY = Math.max(headerY, sorted[i].bbox.y1);
      }
    }

    if (colCenters.length < 2) {
      for (let wd = 0; wd < 6; wd++) {
        colCenters.push({ weekday: wd, cx: imgW * (0.15 + ((wd + 0.5) * 0.83) / 6) });
      }
    }

    const bodyWords = sorted.filter((w) => w.bbox.y0 > headerY + 4 && w.bbox.x0 > imgW * 0.11);
    const coordItems = [];
    for (const w of bodyWords) {
      const cx = (w.bbox.x0 + w.bbox.x1) / 2;
      let best = colCenters[0];
      for (const cc of colCenters) {
        if (Math.abs(cc.cx - cx) < Math.abs(best.cx - cx)) best = cc;
      }
      const relY = (w.bbox.y0 - headerY) / Math.max(1, imgH - headerY);
      const pNum = Math.max(1, Math.min(5, Math.ceil(relY * 5)));
      const pCfg = periodsCfg.morning[pNum];
      coordItems.push({
        weekday: best.weekday,
        exact_date: '',
        group_type: groupType,
        period_label: pCfg.label,
        start_time: pCfg.start,
        end_time: pCfg.end,
        title: cleanOcrCellText(w.text),
        location: '',
        subtitle: '',
      });
    }

    const out = deduplicateScannedItems(coordItems);
    out.detectedAnchorDate = detectedAnchorDate ? getMondayOfISO(detectedAnchorDate) : null;
    out.detectedForm = 'coordinates';
    return out;
  }

  function deduplicateScannedItems(items) {
    const seen = new Set();
    const out = [];
    for (const it of items) {
      if (!it.title || it.title.length < 2) continue;
      const key = `${it.exact_date || ''}|${it.weekday}|${it.start_time}|${it.title}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(it);
      }
    }
    out.sort((a, b) => {
      if (a.exact_date && b.exact_date && a.exact_date !== b.exact_date) {
        return a.exact_date.localeCompare(b.exact_date);
      }
      return a.weekday - b.weekday || a.start_time.localeCompare(b.start_time);
    });
    return out;
  }

  /**
   * Chế độ AI Vision (Gemini Flash Multimodal) — Đọc siêu chính xác mọi biểu mẫu TKB phức tạp / chữ viết tay / chụp nghiêng
   */
  async function scanWithGeminiVision(croppedCanvas, apiKey, groupType, onProgress, options = {}) {
    if (onProgress) onProgress(25, 'Đang gửi ảnh TKB tới Gemini Vision AI để đọc đa biểu mẫu...');
    const dataUrl = croppedCanvas.toDataURL('image/jpeg', 0.88);
    const base64Data = dataUrl.split(',')[1];
    const nameFilter = (options.nameFilter || '').trim();
    const fallbackYear = options.fallbackYear || new Date().getFullYear();

    const filterInstruction = nameFilter
      ? `- LƯU Ý LỌC RIÊNG: Bảng này có nhiều người/lớp, CHỈ trích xuất các tiết/ca thuộc về "${nameFilter}".`
      : '- Trích xuất đầy đủ tất cả các tiết học / ca làm việc có trong vùng ảnh đã cắt.';

    const prompt = `Bạn là trợ lý trích xuất Thời khóa biểu / Lịch công tác / Lịch dạy học Tiếng Việt đa biểu mẫu chính xác tuyệt đối.
Ảnh có thể thuộc BẤT KỲ FORM NÀO: bảng cột Thứ - hàng Tiết, bảng trung tâm tô màu gộp ca, bảng xoay ngang (hàng là Thứ/Ngày), lịch thi/lịch trực có cột Ngày tháng, hoặc tin nhắn thông báo lịch.
Quy tắc bắt buộc:
${filterInstruction}
- weekday: số nguyên 0..6 (0 = Thứ Hai, 1 = Thứ Ba, 2 = Thứ Tư, 3 = Thứ Năm, 4 = Thứ Sáu, 5 = Thứ Bảy, 6 = Chủ Nhật).
- exact_date: Nếu trên ảnh có ghi ngày tháng cụ thể cho cột/dòng đó (VD: "15/12", "15/12/2026") hoặc có ghi ngày bắt đầu tuần ("Có tác dụng 14/12/26", "Từ ngày 14/12/2026"), hãy tính chính xác ngày YYYY-MM-DD cho từng mục (năm mặc định nếu thiếu là ${fallbackYear}). Nếu ảnh hoàn toàn không ghi ngày tháng nào thì để chuỗi rỗng "".
- detected_anchor_monday: Ngày Thứ Hai (YYYY-MM-DD) của tuần áp dụng nếu phát hiện được trên ảnh, ngược lại để "".
- Nếu bảng chia Buổi sáng (Tiết 1..5) và Buổi chiều (Tiết 1..5) không ghi giờ cụ thể, dùng khung giờ chuẩn:
  Sáng: Tiết 1 (07:00-07:45), Tiết 2 (08:10-08:55), Tiết 3 (09:00-09:45), Tiết 4 (09:50-10:35), Tiết 5 (10:40-11:25).
  Chiều: Tiết 1 (13:00-13:45), Tiết 2 (13:55-14:40), Tiết 3 (14:55-15:40), Tiết 4 (15:45-16:30), Tiết 5 (16:35-17:20).
- Nếu có ghi giờ cụ thể (7h-8h30, Chiều 1, Từ 13h15, 17h45-19h15, 19h30-21h...) thì đổi chính xác sang HH:MM.
- Trả về JSON hợp lệ dạng Object:
{"detected_anchor_monday": "2026-12-14", "items": [{"weekday": 1, "exact_date": "2026-12-15", "period_label": "Tiết 1 (Chiều)", "start_time": "13:00", "end_time": "13:45", "title": "11A14 - Tin học", "location": "", "subtitle": ""}]}`;

    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    let lastErr = null;

    for (const model of models) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: prompt },
                  { inline_data: { mime_type: 'image/jpeg', data: base64Data } },
                ],
              }],
              generationConfig: {
                temperature: 0.1,
                responseMimeType: 'application/json',
              },
            }),
          }
        );
        if (!resp.ok) {
          const errTxt = await resp.text();
          throw new Error(`API ${resp.status}: ${errTxt.slice(0, 120)}`);
        }
        if (onProgress) onProgress(88, 'Đang chuẩn hóa kết quả lịch & ngày tháng từ AI...');
        const data = await resp.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        const jsonClean = rawText.replace(/```json|```/g, '').trim();
        const parsed = JSON.parse(jsonClean);
        const arr = Array.isArray(parsed) ? parsed : (parsed.items || []);
        const out = arr.map((it) => ({
          weekday: Math.max(0, Math.min(6, Number(it.weekday ?? 0))),
          exact_date: /^\d{4}-\d{2}-\d{2}$/.test(String(it.exact_date || '')) ? String(it.exact_date) : '',
          group_type: groupType,
          period_label: String(it.period_label || ''),
          start_time: String(it.start_time || '07:00'),
          end_time: String(it.end_time || ''),
          title: String(it.title || '').trim(),
          location: String(it.location || ''),
          subtitle: String(it.subtitle || ''),
        })).filter((x) => x.title.length > 0);

        out.detectedAnchorDate = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.detected_anchor_monday || ''))
          ? String(parsed.detected_anchor_monday)
          : (out.find((x) => x.exact_date) ? getMondayOfISO(out.find((x) => x.exact_date).exact_date) : null);
        out.detectedForm = 'gemini_vision';
        return out;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Không gọi được Gemini Vision API.');
  }

  global.ImageScheduleScanner = {
    scanWithLocalVietnameseOCR,
    scanWithGeminiVision,
    DEFAULT_SCHOOL_PERIODS,
    PERIOD_PRESETS,
    extractExplicitDateFromText,
    isoToWeekdayMonday0,
    getMondayOfISO,
    addDaysISO,
  };
})(window);
