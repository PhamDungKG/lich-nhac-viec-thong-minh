/* ==========================================================================
   TIET-GRID-SCANNER.JS — ĐỌC ẢNH TKB DẠNG LƯỚI "BUỔI | TIẾT | THỨ 2 .. CN"
   Dạng TKB của trường Cao đẳng / Đại học / THPT:
     - Cột trái: Buổi (Sáng / Chiều / Tối) và Tiết (1..12 hoặc 1..5 mỗi buổi)
     - Hàng tiêu đề: Thứ 2, Thứ 3, ..., Thứ 7, Chủ nhật
     - Mỗi môn là 1 ô gộp dọc nhiều tiết (VD: tiết 1-4), có thể tô màu nền,
       đường kẻ giữa các tiết là nét đứt mờ.
   Cách làm: tìm đường kẻ dọc (tương phản cục bộ, chịu được nền tô màu),
   đọc chữ cả bảng 1 lần bằng Tesseract (có toạ độ từng chữ), rồi xác định
   cột Thứ từ hàng tiêu đề, hàng Tiết từ cột số tiết, ô gộp từ đường kẻ ngang
   trong từng cột => gắn mỗi ô vào đúng Thứ + khoảng tiết + giờ.
   Không cần mạng (dùng bộ Tesseract tiếng Việt đóng gói trong vendor/).
   ========================================================================== */
(function (global) {
  'use strict';

  function fold(s) {
    return String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .trim();
  }

  // ---------------------------------------------------------------------------
  // 1. ẢNH XÁM + MẶT NẠ ĐƯỜNG KẺ (tương phản cục bộ => nền tô màu không bị coi là kẻ)
  // ---------------------------------------------------------------------------
  function toGray(canvas) {
    const W = canvas.width, H = canvas.height;
    const d = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const g = new Uint8Array(W * H);
    for (let i = 0, p = 0; p < g.length; i += 4, p++) {
      g[p] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    }
    return { g, W, H };
  }

  // Điểm thuộc nét kẻ DỌC: tối hơn hẳn 2 bên trái/phải (cách k px)
  function verticalLineMask({ g, W, H }, k) {
    const m = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const o = y * W;
      for (let x = 2 * k; x < W - 2 * k; x++) {
        const v = g[o + x];
        if (v > 225) continue;
        // so với điểm cách k và 2k (nét kẻ dày lên khi ảnh được phóng to)
        const l = Math.max(g[o + x - k], g[o + x - 2 * k]), r = Math.max(g[o + x + k], g[o + x + 2 * k]);
        if (l - v >= 22 && r - v >= 22) m[o + x] = 1;
      }
    }
    return m;
  }

  // Điểm thuộc nét kẻ NGANG: tối hơn hẳn trên/dưới
  function horizontalLineMask({ g, W, H }, k) {
    const m = new Uint8Array(W * H);
    for (let y = k; y < H - k; y++) {
      const o = y * W;
      for (let x = 0; x < W; x++) {
        const v = g[o + x];
        if (v > 235) continue;
        const u = g[o + x - k * W], dn = g[o + x + k * W];
        if (u - v >= 14 && dn - v >= 14) m[o + x] = 1;
      }
    }
    return m;
  }

  // Độ dày trung vị (px) của các đường kẻ dọc
  function lineThickness({ g, W, H }, xLines) {
    const vals = [];
    for (const x of xLines) {
      for (let t = 1; t < 10; t++) {
        const y = Math.round(H * t / 10);
        const o = y * W;
        const ref = Math.max(g[o + Math.max(0, x - 8)], g[o + Math.min(W - 1, x + 8)]);
        if (ref - g[o + x] < 25) continue;
        let a = x, b = x;
        while (a > 0 && x - a < 12 && ref - g[o + a - 1] >= 25) a--;
        while (b < W - 1 && b - x < 12 && ref - g[o + b + 1] >= 25) b++;
        vals.push(b - a + 1);
      }
    }
    if (!vals.length) return 2;
    vals.sort((p, q) => p - q);
    return vals[Math.floor(vals.length / 2)];
  }

  function mergePositions(list, gap) {
    const out = [];
    let grp = [];
    for (const v of list) {
      if (grp.length && v - grp[grp.length - 1] > gap) {
        out.push(Math.round(grp.reduce((a, b) => a + b, 0) / grp.length));
        grp = [];
      }
      grp.push(v);
    }
    if (grp.length) out.push(Math.round(grp.reduce((a, b) => a + b, 0) / grp.length));
    return out;
  }

  // Các đường kẻ dọc: cột x có chuỗi điểm kẻ dài (cho phép đứt quãng ngắn)
  function findVerticalLines(gray, vmask) {
    const { W, H } = gray;
    const minRun = H * 0.22;
    // Bảng có ô gộp ngang (môn học nhiều tiết) làm đường kẻ dọc bị đứt thành nhiều đoạn ngắn:
    // cộng các đoạn đủ dài (cao ~ 1 hàng) lại
    const segMin = Math.max(18, H * 0.055);
    const xs = [];
    for (let x = 0; x < W; x++) {
      let run = 0, best = 0, gapLeft = 0, total = 0, segs = 0;
      const close = () => { if (run >= segMin) { total += run; segs++; } run = 0; };
      for (let y = 0; y < H; y++) {
        const hit = vmask[y * W + x] || (x > 0 && vmask[y * W + x - 1]) || (x < W - 1 && vmask[y * W + x + 1]);
        if (hit) { run++; gapLeft = 4; if (run > best) best = run; }
        else if (gapLeft > 0) { gapLeft--; }
        else close();
      }
      close();
      if (best >= minRun || total >= H * 0.12) xs.push(x);
    }
    return mergePositions(xs, 4);
  }

  // Trong khoảng cột [x0,x1]: các hàng y có đường kẻ ngang (liền hoặc nét đứt)
  function findHorizontalSeparators(gray, hmask, x0, x1, yTop, yBot) {
    const { W } = gray;
    const a = Math.round(x0 + 3), b = Math.round(x1 - 3);
    const span = b - a;
    if (span < 8) return [];
    const ys = [];
    const BINS = 5;
    for (let y = Math.max(1, yTop); y < Math.min(gray.H - 1, yBot); y++) {
      let hits = 0;
      const bin = new Array(BINS).fill(0);
      for (let x = a; x < b; x++) {
        if (hmask[y * W + x] || hmask[(y - 1) * W + x] || hmask[(y + 1) * W + x]) {
          hits++;
          bin[Math.min(BINS - 1, Math.floor((x - a) / span * BINS))]++;
        }
      }
      // Nét kẻ (liền hoặc đứt) chạy từ mép trái sang mép phải ô; chân chữ căn giữa thì không chạm 2 mép
      const binW = span / BINS;
      if (hits >= span * 0.38 && bin.every((v) => v >= binW * 0.2)) ys.push(y);
    }
    // Gom các hàng liền nhau thành 1 nét; loại "nét" thực ra là chân / thân chữ:
    // ngay sát trên và dưới nét kẻ thật là nền trống, còn sát chân chữ là chính các con chữ
    const groups = [];
    for (const y of ys) {
      const g = groups[groups.length - 1];
      if (g && y - g[g.length - 1] <= 4) g.push(y); else groups.push([y]);
    }
    const inkAt = (y) => {
      if (y < 0 || y >= gray.H) return 0;
      const row = [];
      for (let x = a; x < b; x += 2) row.push(gray.g[y * W + x]);
      const sorted = row.slice().sort((p, q) => p - q);
      const med = sorted[Math.floor(sorted.length * 0.6)];
      return row.filter((v) => v < med - 45).length / row.length;
    };
    const out = [];
    for (const g of groups) {
      const top = g[0], bot = g[g.length - 1];
      const c = Math.round((top + bot) / 2);
      const above = Math.max(inkAt(top - 4), inkAt(top - 6));
      const below = Math.max(inkAt(bot + 4), inkAt(bot + 6));
      if (above > 0.2 && below > 0.2) continue;
      // Nét kẻ chỉ dày vài px; dải cao hơn là cả dòng chữ
      if (bot - top > 12) continue;
      // Hình dạng: nét liền có đoạn dài; nét đứt có các đoạn đều nhau; chân chữ thì lởm chởm không đều
      const runs = [], gaps = [];
      let run = 0, gap = 0;
      for (let x = a; x < b; x++) {
        let on = 0;
        for (let y = c - 1; y <= c + 1 && !on; y++) if (y >= 0 && y < gray.H && hmask[y * W + x]) on = 1;
        if (on) { if (gap && run === 0 && runs.length) gaps.push(gap); gap = 0; run++; }
        else { if (run) runs.push(run); run = 0; gap++; }
      }
      if (run) runs.push(run);
      const maxRun = Math.max(0, ...runs);
      const cv = (arr) => {
        if (arr.length < 2) return 9;
        const m = arr.reduce((p, q) => p + q, 0) / arr.length;
        return Math.sqrt(arr.reduce((p, q) => p + (q - m) * (q - m), 0) / arr.length) / m;
      };
      // Nét liền có thể bị đường kẻ dọc / ô gộp cắt thành nhiều đoạn dài
      const longSum = runs.filter((r) => r >= Math.max(12, span * 0.15)).reduce((p, q) => p + q, 0);
      const solid = maxRun >= span * 0.3 || longSum >= span * 0.3;
      // Nét đứt: các đoạn đều nhau và hai bên là nền trống (chữ thì luôn có mực sát trên/dưới)
      const dashed = runs.length >= 5 && cv(runs) < 0.8 && cv(gaps) < 0.8 && above < 0.12 && below < 0.12;
      if (!solid && !dashed) continue;
      out.push(c);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 2. LÀM SẠCH ẢNH TRƯỚC KHI OCR (xoá nền màu + xoá đường kẻ)
  // ---------------------------------------------------------------------------
  // Lọc max/min trượt 1 chiều (dùng cho phép đóng hình thái học)
  function slide(src, W, H, r, horiz, useMax) {
    const out = new Uint8Array(W * H);
    const n = horiz ? W : H, m = horiz ? H : W;
    const step = horiz ? 1 : W, lineStep = horiz ? W : 1;
    for (let j = 0; j < m; j++) {
      const base = j * lineStep;
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - r), b = Math.min(n - 1, i + r);
        let v = useMax ? 0 : 255;
        for (let k = a; k <= b; k++) {
          const t = src[base + k * step];
          if (useMax ? t > v : t < v) v = t;
        }
        out[base + i * step] = v;
      }
    }
    return out;
  }

  // Nền cục bộ = phép đóng (max rồi min) => xoá nét chữ mảnh, giữ nền tô màu / nền xám tiêu đề
  function localBackground(gray, r) {
    const { g, W, H } = gray;
    let t = slide(g, W, H, r, true, true);
    t = slide(t, W, H, r, false, true);
    t = slide(t, W, H, r, true, false);
    t = slide(t, W, H, r, false, false);
    return t;
  }

  // Xoá điểm thuộc đường kẻ dài (dọc + ngang, kể cả nét đứt) — không xoá cả dải để khỏi cắt chữ
  function eraseLongRuns(mask, W, H, horiz, minLen, maxGap, outFn) {
    const n = horiz ? W : H, m = horiz ? H : W;
    for (let j = 0; j < m; j++) {
      let start = -1, last = -1, ink = 0;
      const flush = () => {
        if (start >= 0 && last - start + 1 >= minLen && ink >= (last - start + 1) * 0.35) {
          for (let i = start; i <= last; i++) outFn(horiz ? i : j, horiz ? j : i);
        }
      };
      for (let i = 0; i < n; i++) {
        const v = horiz ? mask[j * W + i] : mask[i * W + j];
        if (!v) continue;
        if (start < 0 || i - last > maxGap) { flush(); start = i; ink = 0; }
        last = i; ink++;
      }
      flush();
    }
  }

  function buildCleanCanvas(canvas, gray, vmask, hmask, lineZone) {
    const { g, W, H } = gray;
    const bg = localBackground(gray, Math.max(4, Math.round(W / 260)));
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ctx = out.getContext('2d');
    const img = ctx.createImageData(W, H);
    const d = img.data;
    for (let p = 0, i = 0; p < g.length; p++, i += 4) {
      const diff = bg[p] - g[p];
      // chênh 10 => trắng, chênh >= 60 => đen
      let v = 255 - Math.round((diff - 10) * 255 / 50);
      if (v > 255) v = 255; else if (v < 0) v = 0;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
    const white = (x, y) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const q = (yy * W + xx) * 4;
          d[q] = d[q + 1] = d[q + 2] = 255;
        }
      }
    };
    const minLen = Math.round(W * 0.035);
    // Chỉ xoá ở đúng chỗ có đường kẻ đã xác nhận (không đụng chân chữ trùng hàng với nét kẻ)
    const inZone = (x, y) => !lineZone || lineZone[y * W + x];
    eraseLongRuns(hmask, W, H, true, minLen, 5, (x, y) => { if (inZone(x, y)) white(x, y); });
    eraseLongRuns(vmask, W, H, false, Math.round(H * 0.06), 4, white);
    ctx.putImageData(img, 0, 0);
    return out;
  }

  // ---------------------------------------------------------------------------
  // 3. NHẬN DIỆN TIÊU ĐỀ THỨ
  // ---------------------------------------------------------------------------
  // Trả về 0..6 (Thứ 2..CN) cho 1 cụm chữ tiêu đề, hoặc -1
  function weekdayOfHeader(text) {
    const f = fold(text).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!f) return -1;
    if (/\b(chu ?nhat|cn)\b/.test(f)) return 6;
    let m = f.match(/\b(?:thu|th|t)\s*([2-7])\b/);
    if (m) return Number(m[1]) - 2;
    // OCR méo chữ "Thứ" ("mừ2", "Tmứ5") nhưng vẫn giữ được số
    m = f.match(/^[a-z]{1,4}\s*([2-7])$/);
    if (m) return Number(m[1]) - 2;
    if (/\bhai\b/.test(f)) return 0;
    if (/\bba\b/.test(f)) return 1;
    if (/\btu\b/.test(f)) return 2;
    if (/\bnam\b/.test(f)) return 3;
    if (/\bsau\b/.test(f)) return 4;
    if (/\bbay\b/.test(f)) return 5;
    return -1;
  }

  function sessionOf(text) {
    const f = fold(text);
    if (/\bsang\b/.test(f)) return 'morning';
    if (/\bchieu\b/.test(f)) return 'afternoon';
    if (/\b(toi|dem)\b/.test(f)) return 'evening';
    return '';
  }

  // Gom các từ thành dòng theo toạ độ
  function groupLines(words) {
    const ws = words.slice().sort((a, b) => (a.cy - b.cy) || (a.x0 - b.x0));
    const lines = [];
    for (const w of ws) {
      const h = w.y1 - w.y0;
      const ln = lines.find((L) => Math.abs(L.cy - w.cy) < Math.max(8, h * 0.55));
      if (ln) { ln.words.push(w); ln.cy = (ln.cy * (ln.words.length - 1) + w.cy) / ln.words.length; }
      else lines.push({ cy: w.cy, words: [w] });
    }
    for (const L of lines) {
      L.words.sort((a, b) => a.x0 - b.x0);
      L.text = L.words.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();
      L.y0 = Math.min(...L.words.map((w) => w.y0));
      L.y1 = Math.max(...L.words.map((w) => w.y1));
      L.x0 = Math.min(...L.words.map((w) => w.x0));
      L.x1 = Math.max(...L.words.map((w) => w.x1));
    }
    return lines.sort((a, b) => a.cy - b.cy);
  }

  // ---------------------------------------------------------------------------
  // 4. TÁCH NỘI DUNG Ô: môn / phòng / giảng viên / tiến độ
  // ---------------------------------------------------------------------------
  function fixOcrToken(s) {
    return String(s || '')
      .replace(/[|¦]/g, 'l')
      .replace(/[“”"']/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // "HT11" / "HT T1" / "P.2O3" => "HT 11", "P.203" (chữ I/l/T/O đọc nhầm trong số phòng)
  function fixRoom(l) {
    const m = String(l).match(/^(ht|p(?:hòng|hong)?\.?|lab|xưởng|xuong)\s*(.*)$/i);
    if (!m) return l;
    const pre = /^ht$/i.test(m[1]) ? 'HT' : m[1];
    const num = m[2].replace(/[TIl|!]/g, '1').replace(/[Oo]/g, '0').replace(/\s+/g, '');
    return `${pre}${/\.$/.test(pre) ? '' : ' '}${num}`.trim();
  }

  // Mã lớp đọc nhầm ký tự: "JIAI1" => "11A11", "lIA2" => "11A2", "I2A4" => "12A4"
  function fixClassCode(t) {
    let s = String(t || '').replace(/\bTim\s+học\b/g, 'Tin học').replace(/\bTin\s+hoc\b/g, 'Tin học');
    const m = s.match(/^\s*([0-9lIJ|!]{1,2})\s*([A-Za-z])\s*([0-9lIJ|!Oo]{1,3})(?=\s*[-–.:]|\s|$)/);
    if (m && m[3].length === 3) {
      // Thừa 1 ký tự do nét kẻ / chân chữ ("1J0" => "10", "I1I" => "11"): bỏ 1 ký tự chữ
      const k = m[3].search(/[lIJ|!]/);
      if (k >= 0) m[3] = m[3].slice(0, k) + m[3].slice(k + 1); else m[3] = m[3].slice(0, 2);
    }
    if (m) {
      const dig = (x) => x.replace(/[lIJ|!]/g, '1').replace(/[Oo]/g, '0');
      const grade = Number(dig(m[1]));
      const after = s.slice(m[0].length);
      if (grade >= 1 && grade <= 12 && (/\d/.test(m[1] + m[3]) || (/^[A-E]$/.test(m[2]) && /^\s*[-–]/.test(after)))) {
        s = `${grade}${m[2].toUpperCase()}${dig(m[3])}${s.slice(m[0].length)}`;
      }
    }
    // "12A13- GD" / "11A9 -GD" => "12A13 - GD"
    return s.replace(/^(\d{1,2}[A-Z]\d{0,2})\s*[-–.]\s*/, '$1 - ').replace(/^(\d{1,2}[A-Z]\d{1,2})\s+(?=[A-ZĐ])/, '$1 - ');
  }

  function splitCell(lines) {
    const ls = lines.map(fixOcrToken).filter((l) => l && /[\p{L}\p{N}]/u.test(l));
    const out = { title: '', location: '', subtitle: '', start: '', end: '' };
    const rest = [];
    const extra = [];
    const SP = global.ScheduleParser;
    for (const l of ls) {
      const f = fold(l);
      // Ô ghi giờ riêng ("7h30-9h00", "Từ 13h15") => dùng giờ này thay giờ theo tiết
      const tr = SP && SP.parseTimeRange && /\d{1,2}\s*(?:h|g|:|giờ)\s*\d{0,2}\s*(?:[-–]|đến)\s*\d{1,2}\s*(?:h|g|:|giờ)|[Tt]ừ\s*\d{1,2}\s*(?:h|g|:|giờ)/.test(l) ? SP.parseTimeRange(l) : null;
      if (tr && tr.start && !out.start) {
        out.start = tr.start;
        out.end = tr.end || '';
        const restText = l.replace(/(?:từ|tu)?\s*\d{1,2}\s*(?:h|g|:|giờ)\s*\d{0,2}(?:\s*[-–đến]+\s*\d{1,2}\s*(?:h|g|:|giờ)?\s*\d{0,2})?/i, '').trim();
        if (restText.replace(/[^\p{L}\p{N}]/gu, '').length >= 2) rest.push(restText);
        continue;
      }
      if (!out.location && (/^(?:p(?:hong)?\.?|ht|hoi truong|lab|xuong|phong)\s*[a-z]?\s*\d/i.test(f) || /^ht\s*[\dtilo|!]{1,3}$/.test(f))) {
        out.location = fixRoom(l);
      } else if (/^[({\[]?\s*\d+\s*\/\s*\d+/.test(l) || /\d+\s*\/\s*\d+\s*(?:-\s*th)?\s*[)}\]]?$/i.test(l) && l.length < 16) {
        extra.push('(' + l.replace(/^[({\[\s]+|[)}\]\s]+$/g, '').replace(/\s+/g, '') + ')');
      } else {
        rest.push(l);
      }
    }
    // Mã lớp THPT bị đọc nhầm B -> 8 ("1182" => "11B2")
    // Tên môn bị xuống dòng ("11A2 - Tin" / "học", "11A7 - Hoạt" / "động trải" / "nghiệm") => nối lại
    if (rest.length) rest[0] = fixClassCode(rest[0]);
    while (rest.length > 1 && /^\p{Ll}/u.test(rest[1]) && !/\d/.test(rest[1])) rest.splice(0, 2, `${rest[0]} ${rest[1]}`);
    // "12A13 - GD" / "Trí tuệ NT": dòng đầu kết thúc bằng chữ viết tắt sau dấu "-" => tên môn còn tiếp ở dòng sau
    if (rest.length > 1 && /[-–]\s*\p{Lu}{1,3}$/u.test(rest[0]) && !/[\d.]/.test(rest[1])) rest.splice(0, 2, `${rest[0]} ${rest[1]}`);
    out.title = fixClassCode(rest.shift() || '').replace(/\b(1[012]|[6-9])[8R](\d)\b/g, '$1B$2');
    const teacher = rest.join(' ');
    out.subtitle = [teacher, ...extra].filter(Boolean).join(' ');
    if (!out.title && out.location) { out.title = out.location; out.location = ''; }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 5. CHƯƠNG TRÌNH CHÍNH
  // ---------------------------------------------------------------------------
  // Bộ OCR dùng chung cho cả lượt đọc toàn bảng và lượt đọc từng ô
  async function openOcr(ocrOptions) {
    const T = global.Tesseract;
    if (T.createWorker) {
      const worker = await T.createWorker('vie', 1, ocrOptions || {});
      return {
        async read(canvas, psm, whitelist) {
          await worker.setParameters({
            tessedit_pageseg_mode: String(psm),
            preserve_interword_spaces: '1',
            tessedit_char_whitelist: whitelist || '',
          });
          return worker.recognize(canvas);
        },
        close: () => worker.terminate(),
      };
    }
    return { read: (canvas) => T.recognize(canvas, 'vie', ocrOptions || {}), close: async () => {} };
  }

  function wordsOf(res, minConf) {
    return (res?.data?.words || [])
      .filter((w) => (w.text || '').trim() && w.confidence > minConf)
      .map((w) => ({
        text: w.text.trim(),
        conf: w.confidence,
        x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1,
        cx: (w.bbox.x0 + w.bbox.x1) / 2, cy: (w.bbox.y0 + w.bbox.y1) / 2,
      }));
  }

  // Có mực (chữ) trong vùng ảnh sạch không
  function inkRatio(clean, x0, y0, x1, y1) {
    const w = Math.max(1, Math.round(x1 - x0)), h = Math.max(1, Math.round(y1 - y0));
    const d = clean.getContext('2d').getImageData(Math.round(x0), Math.round(y0), w, h).data;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 110) ink++;
    return ink / (w * h);
  }

  function renderCell(clean, c, Z, M) {
    const pw = Math.round((c.x1 - c.x0) * Z), ph = Math.round((c.y1 - c.y0) * Z);
    const cv = document.createElement('canvas');
    cv.width = pw + M * 2;
    cv.height = ph + M * 2;
    const cx = cv.getContext('2d');
    cx.fillStyle = '#fff';
    cx.fillRect(0, 0, cv.width, cv.height);
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(clean, c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0, M, M, pw, ph);
    // Xoá vệt kẻ còn sót sát mép ô
    cx.fillRect(0, 0, cv.width, M + 1);
    cx.fillRect(0, cv.height - M - 1, cv.width, M + 1);
    return cv;
  }

  // Đọc riêng từng ô, thử 2 mức phóng to và giữ lần đọc tự tin hơn
  // (chữ quá nhỏ hay quá to Tesseract đều dễ đọc sót, VD "HT 11" thành "HT?")
  async function readCells(ocr, clean, cells, onProgress, zoom) {
    const M = 30;
    const zooms = [zoom, zoom * 1.3, zoom * 0.8];
    let done = 0;
    for (const c of cells) {
      // Mỗi mức phóng to cho 1 bản đọc; ghép lại theo từng dòng, giữ bản đọc tự tin nhất của dòng đó
      const readings = [];
      for (const Z of zooms) {
        const res = await ocr.read(renderCell(clean, c, Z, M), 6);
        const ws = wordsOf(res, 10).map((w) => {
          const x0 = c.x0 + (w.x0 - M) / Z, x1 = c.x0 + (w.x1 - M) / Z;
          const y0 = c.y0 + (w.y0 - M) / Z, y1 = c.y0 + (w.y1 - M) / Z;
          return { ...w, x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
        });
        // Điểm của 1 dòng: số ký tự đọc được có trọng số độ tự tin (không chọn dòng ngắn hơn chỉ vì tự tin hơn)
        const lines = groupLines(ws).map((L) => ({
          ...L,
          conf: L.words.reduce((t, w) => t + (w.conf >= 30 ? (w.conf / 100) * (w.conf / 100) * w.text.replace(/\s/g, '').length : 0), 0),
        }));
        readings.push(lines);
      }
      readings.sort((p, q) => q.length - p.length);
      const chosen = [];
      for (const L of readings[0]) {
        let best = L;
        const tol = Math.max(4, (L.y1 - L.y0) * 0.6);
        for (const other of readings.slice(1)) {
          const m = other.find((O) => Math.abs(O.cy - L.cy) < tol);
          if (m && m.conf > best.conf) best = m;
        }
        if (!chosen.includes(best)) chosen.push(best);
      }
      // 2 dòng chọn từ 2 bản đọc khác nhau mà trùng vị trí => giữ dòng điểm cao hơn
      const kept = [];
      for (const L of chosen.slice().sort((p, q) => q.conf - p.conf)) {
        const tol = Math.max(4, (L.y1 - L.y0) * 0.6);
        if (!kept.some((K) => Math.abs(K.cy - L.cy) < tol)) kept.push(L);
      }
      kept.sort((p, q) => p.cy - q.cy);
      c.words = kept.flatMap((L) => L.words);
      done++;
      if (onProgress) onProgress(60 + Math.round(done / cells.length * 30), `Đang đọc kỹ ô ${done}/${cells.length}...`);
    }
  }


  // Có nét kẻ dọc tại x trong khoảng hàng [y0, y1] không (ranh giới 2 ô cạnh nhau)
  function hasVerticalBorder(gray, vmask, x, y0, y1) {
    const { W } = gray;
    const a = Math.round(y0 + (y1 - y0) * 0.15), b = Math.round(y1 - (y1 - y0) * 0.15);
    if (b - a < 3) return true;
    let hits = 0;
    for (let y = a; y < b; y++) {
      let hit = 0;
      for (let dx = -3; dx <= 3; dx++) {
        const xx = Math.round(x) + dx;
        if (xx >= 0 && xx < W && vmask[y * W + xx]) { hit = 1; break; }
      }
      hits += hit;
    }
    // nét kẻ phủ gần hết chiều cao hàng; nét chữ (số 1, chữ l...) chỉ phủ khoảng một nửa
    return hits >= (b - a) * 0.85;
  }

  /**
   * Bảng xoay: cột đầu là Thứ 2..CN (mỗi hàng 1 Thứ), hàng tiêu đề là số tiết (có thể kèm Sáng / Chiều).
   * Ô gộp ngang nhiều tiết = 1 môn học nhiều tiết.
   */
  async function analyseTransposed(ctx) {
    const { opts, gray, vmask, hmask, xLines, clean, ocr, words, text, colOf } = ctx;
    const SP = global.ScheduleParser;
    const lines = ctx.lines;
    // 1. Cột Thứ: cột có >= 3 nhãn Thứ khác nhau xếp dọc
    const byCol = new Map();
    for (const L of lines) {
      const parts = new Map();
      for (const w of L.words) {
        const c = colOf(w.cx);
        if (c >= 0) parts.set(c, (parts.get(c) || '') + ' ' + w.text);
      }
      for (const [c, t] of parts) {
        const wd = weekdayOfHeader(t);
        if (wd < 0) continue;
        if (!byCol.has(c)) byCol.set(c, []);
        byCol.get(c).push({ wd, cy: L.cy, y0: L.y0, y1: L.y1 });
      }
    }
    let dayCol = -1, marks = [];
    for (const [c, arr] of byCol) {
      const distinct = new Set(arr.map((m) => m.wd)).size;
      if (distinct >= 3 && distinct > new Set(marks.map((m) => m.wd)).size) { dayCol = c; marks = arr; }
    }
    if (dayCol < 0) return null;
    marks.sort((a, b) => a.cy - b.cy);

    // 2. Hàng của từng Thứ: giữa các đường kẻ ngang trong cột Thứ
    const x0 = xLines[dayCol], x1 = xLines[dayCol + 1];
    const firstMarkTop = marks[0].y0;
    let seps = findHorizontalSeparators(gray, hmask, x0, x1, 0, gray.H);
    const bands = [];
    for (const m of marks) {
      const above = seps.filter((y) => y < m.cy).pop();
      const below = seps.find((y) => y > m.cy);
      if (above === undefined || below === undefined) continue;
      if (bands.some((B) => B.wd === m.wd)) continue;
      bands.push({ wd: m.wd, y0: above, y1: below });
    }
    if (bands.length < 2) return null;
    const headerBottom = Math.min(...bands.map((B) => B.y0));

    // 3. Cột tiết bên phải cột Thứ. Hàng số tiết ngay trên hàng Thứ đầu tiên luôn đủ nét kẻ dọc
    //    (các hàng dưới bị ô gộp nhiều tiết che mất) => lấy thêm ranh giới cột từ hàng này
    const rowH = bands[0].y1 - bands[0].y0;
    const hdrTop = Math.max(0, seps.filter((y) => y < headerBottom - 6).pop() ?? headerBottom - rowH);
    const extra = [];
    for (let x = xLines[dayCol + 1] + 6; x < gray.W - 3; x++) {
      if (hasVerticalBorder(gray, vmask, x, hdrTop, headerBottom)) extra.push(x);
    }
    const bounds = mergePositions([...xLines.filter((x) => x >= xLines[dayCol + 1]), ...mergePositions(extra, 4)].sort((a, b) => a - b), 6);
    const periodCols = [];
    const widths = [];
    for (let i = 0; i < bounds.length - 1; i++) widths.push(bounds[i + 1] - bounds[i]);
    const medW = widths.slice().sort((a, b) => a - b)[Math.floor(widths.length / 2)] || 0;
    for (let i = 0; i < bounds.length - 1; i++) {
      // bỏ dải hẹp ở mép ảnh / khe giữa 2 đường kẻ
      if (bounds[i + 1] - bounds[i] < Math.max(10, medW * 0.45)) continue;
      periodCols.push({ c: i, x0: bounds[i], x1: bounds[i + 1], period: 0, session: '' });
    }
    if (periodCols.length < 3) return null;
    const headWords = words.filter((w) => w.cy < headerBottom && w.cy > headerBottom - (bands[0].y1 - bands[0].y0) * 3);
    for (const pc of periodCols) {
      const ws = headWords.filter((w) => w.cx > pc.x0 && w.cx < pc.x1);
      const num = ws.map((w) => w.text.replace(/\D/g, '')).find((t) => t && Number(t) >= 1 && Number(t) <= 15);
      if (num) pc.period = Number(num);
    }
    // Số tiết còn thiếu: đọc riêng ô tiêu đề, chỉ cho phép chữ số
    const hdrH = Math.max(14, Math.min(60, (bands[0].y1 - bands[0].y0)));
    for (const pc of periodCols) {
      if (pc.period) continue;
      const y0 = Math.max(0, headerBottom - hdrH), y1 = headerBottom - 2;
      if (inkRatio(clean, pc.x0 + 3, y0, pc.x1 - 3, y1) < 0.003) continue;
      const res = await ocr.read(renderCell(clean, { x0: pc.x0 + 3, x1: pc.x1 - 3, y0, y1 }, 2.5, 20), 7, '0123456789');
      const n = Number(String(res?.data?.text || '').replace(/\D/g, ''));
      if (n >= 1 && n <= 15) pc.period = n;
    }
    const numbered = periodCols.filter((p) => p.period);
    if (numbered.length < Math.max(3, periodCols.length * 0.5)) return null;
    // Cột không đọc được số: suy theo cột bên cạnh
    periodCols.forEach((p, i) => { if (!p.period && i > 0 && periodCols[i - 1].period) p.period = periodCols[i - 1].period + 1; });
    const cols = periodCols.filter((p) => p.period);

    // Buổi: nhãn Sáng/Chiều/Tối trong tiêu đề phía trên cột; không có thì theo lần đánh số lại từ 1
    const sesMarks = headWords.map((w) => ({ s: sessionOf(w.text), cx: w.cx })).filter((m) => m.s);
    const order = ['morning', 'afternoon', 'evening'];
    let k = 0;
    cols.forEach((p, i) => {
      if (i > 0 && p.period <= cols[i - 1].period) k++;
      p.session = order[Math.min(2, k)];
    });
    if (sesMarks.length >= 2 && k === 0) {
      // đánh số liên tục 1..10 nhưng có nhãn buổi: gán buổi theo nhãn gần nhất phía trái
      cols.forEach((p) => {
        const cx = (p.x0 + p.x1) / 2;
        const left = sesMarks.filter((m) => m.cx <= cx + (p.x1 - p.x0)).sort((a, b) => b.cx - a.cx)[0];
        if (left) p.session = left.s;
      });
    }
    const firstOfSession = {};
    cols.forEach((p) => { if (!(p.session in firstOfSession)) firstOfSession[p.session] = p.period; });
    const preset = (SP && SP.PERIOD_PRESETS && SP.PERIOD_PRESETS[opts.periodPreset || 'standard_700']) || null;
    const timesOf = (p) => {
      const idx = firstOfSession[p.session] === 1 ? p.period : p.period - firstOfSession[p.session] + 1;
      const row = preset && preset[p.session] && preset[p.session][idx - 1];
      return row ? { start: row[0], end: row[1] } : { start: '', end: '' };
    };

    // 4. Mỗi hàng Thứ: gộp các cột liền nhau không có nét kẻ dọc ngăn cách (ô gộp ngang)
    const cells = [];
    for (const B of bands) {
      let i = 0;
      while (i < cols.length) {
        let j = i;
        while (j + 1 < cols.length && !hasVerticalBorder(gray, vmask, cols[j].x1, B.y0, B.y1) &&
          cols[j + 1].session === cols[i].session) j++;
        const cx0 = cols[i].x0 + 4, cx1 = cols[j].x1 - 4;
        if (inkRatio(clean, cx0, B.y0 + 4, cx1, B.y1 - 4) >= 0.004) {
          cells.push({ wd: B.wd, from: cols[i], to: cols[j], x0: cx0, x1: cx1, y0: B.y0 + 3, y1: B.y1 - 3 });
        }
        i = j + 1;
      }
    }
    const bodyWords = words.filter((w) => w.cy > headerBottom);
    const hs = bodyWords.map((w) => w.y1 - w.y0).filter((h) => h > 4).sort((a, b) => a - b);
    const medH = hs.length ? hs[Math.floor(hs.length / 2)] : 14;
    await readCells(ocr, clean, cells, opts.onProgress, Math.max(1.6, Math.min(3.5, 38 / medH)));

    const items = [];
    for (const c of cells) {
      const ls = groupLines(c.words || []).map((L) => L.text).filter((t) => /[\p{L}\p{N}]/u.test(t));
      if (!ls.length) continue;
      const cell = splitCell(ls);
      if (!cell.title) continue;
      const t0 = timesOf(c.from), t1 = timesOf(c.to);
      const pLabel = c.from.period === c.to.period ? `Tiết ${c.from.period}` : `Tiết ${c.from.period}-${c.to.period}`;
      const sesLabel = { morning: 'Sáng', afternoon: 'Chiều', evening: 'Tối' }[c.from.session] || '';
      items.push({
        weekday: c.wd,
        period_label: sesLabel ? `${pLabel} (${sesLabel})` : pLabel,
        start_time: cell.start || t0.start,
        end_time: cell.end || t1.end,
        title: cell.title,
        location: cell.location,
        subtitle: cell.subtitle,
        raw: ls.join(' | '),
      });
    }
    const topText = lines.filter((L) => L.cy < Math.min(headerBottom, firstMarkTop)).map((L) => L.text).join('\n');
    return { items, topText, text, layout: 'transposed' };
  }

  /**
   * canvas: ảnh đã phóng to (rộng ~1400-2000px).
   * Trả về { items, debug } hoặc null nếu ảnh không phải dạng lưới Thứ × Tiết.
   */
  // Ước lượng độ nghiêng (độ) của ảnh chụp: góc làm các điểm tối xếp thẳng hàng ngang nhất
  function estimateSkew(gray) {
    const { g, W, H } = gray;
    const pts = [];
    const step = Math.max(1, Math.round(W / 700));
    for (let y = 0; y < H; y += step) {
      for (let x = 0; x < W; x += step) if (g[y * W + x] < 150) pts.push(x, y);
    }
    if (pts.length < 200) return 0;
    let best = 0, bestScore = -1;
    for (let deg = -5; deg <= 5.001; deg += 0.25) {
      const t = Math.tan(deg * Math.PI / 180);
      const hist = new Float64Array(H + W);
      for (let i = 0; i < pts.length; i += 2) {
        const yy = Math.round(pts[i + 1] - pts[i] * t + W * 0.5);
        if (yy >= 0 && yy < hist.length) hist[yy]++;
      }
      let sc = 0;
      for (let i = 0; i < hist.length; i++) sc += hist[i] * hist[i];
      if (sc > bestScore) { bestScore = sc; best = deg; }
    }
    return best;
  }

  function rotateCanvas(canvas, deg) {
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(-deg * Math.PI / 180);
    ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return out;
  }

  async function scan(canvas, opts = {}) {
    // Ảnh chụp nghiêng => xoay thẳng trước (đường kẻ phải thẳng đứng / nằm ngang để tách ô)
    const skew = estimateSkew(toGray(canvas));
    if (Math.abs(skew) >= 0.25) canvas = rotateCanvas(canvas, skew);
    const gray = toGray(canvas);
    const { W, H } = gray;
    const vmask = verticalLineMask(gray, 3);
    let xLines = findVerticalLines(gray, vmask);
    // k ~ độ dày thật của nét kẻ (đo trên các đường kẻ dọc) để bắt được nét ngang dày/mảnh
    // Dùng 2 thang đo: nét mảnh / nét đứt (k=3) và nét đậm (bảng Excel kẻ khung dày)
    const kH = Math.max(6, Math.min(10, lineThickness(gray, xLines) + 2));
    const hmask = horizontalLineMask(gray, 3);
    const hmask2 = horizontalLineMask(gray, kH);
    for (let i = 0; i < hmask.length; i++) if (hmask2[i]) hmask[i] = 1;
    // Viền bảng sát mép ảnh (ảnh cắt sát) không đo được tương phản => thêm mép ảnh làm đường kẻ
    if (xLines.length && xLines[0] > 3) xLines.unshift(0);
    if (xLines.length && xLines[xLines.length - 1] < W - 4) xLines.push(W - 1);
    if (xLines.length < 4) return null;

    // Các đường ngang chạy gần hết bảng (để xoá trước khi OCR)
    const tableX0 = xLines[0], tableX1 = xLines[xLines.length - 1];
    const fullSeps = findHorizontalSeparators(gray, hmask, tableX0, tableX1, 0, H);

    if (opts.onProgress) opts.onProgress(20, 'Đang đọc chữ trong bảng...');
    // Vùng đường kẻ ngang thật: các nét đã xác nhận trong từng cột (liền / đứt, không phải chân chữ)
    const lineZone = new Uint8Array(W * H);
    for (let i = 0; i < xLines.length - 1; i++) {
      const a = xLines[i], b = xLines[i + 1];
      if (b - a < 12) continue;
      for (const y of findHorizontalSeparators(gray, hmask, a, b, 0, H)) {
        for (let yy = Math.max(0, y - 4); yy <= Math.min(H - 1, y + 4); yy++) lineZone.fill(1, yy * W + a, yy * W + b + 1);
      }
    }
    const clean = buildCleanCanvas(canvas, gray, vmask, hmask, lineZone);
    const ocr = await openOcr(opts.ocrOptions);
    try {
      return await analyse(canvas, opts, gray, vmask, hmask, xLines, fullSeps, clean, ocr);
    } finally {
      await ocr.close();
    }
  }

  async function analyse(canvas, opts, gray, vmask, hmask, xLines, fullSeps, clean, ocr) {
    const SP = global.ScheduleParser;
    const { W, H } = gray;
    const res1 = await ocr.read(clean, 11);
    const words = wordsOf(res1, 20);
    const text = res1?.data?.text || '';
    if (opts.onProgress) opts.onProgress(90, 'Đang ghép ô vào đúng Thứ / Tiết...');

    const colOf = (x) => {
      for (let i = 0; i < xLines.length - 1; i++) if (x >= xLines[i] && x < xLines[i + 1]) return i;
      return -1;
    };

    // --- 5a. Hàng tiêu đề Thứ: dòng có >= 3 cột mang nhãn Thứ khác nhau
    const lines = groupLines(words);
    const headers = [];
    for (const L of lines) {
      // Gom từ theo cột trong dòng này
      const byCol = new Map();
      for (const w of L.words) {
        const c = colOf(w.cx);
        if (c < 0) continue;
        byCol.set(c, (byCol.get(c) || '') + ' ' + w.text);
      }
      const map = new Map();
      for (const [c, t] of byCol) {
        const wd = weekdayOfHeader(t);
        if (wd >= 0) map.set(c, wd);
      }
      if (map.size >= 3) headers.push({ line: L, map });
    }
    if (!headers.length) {
      // Không có hàng tiêu đề Thứ => thử bảng xoay: mỗi HÀNG là 1 Thứ, mỗi CỘT là 1 tiết
      return analyseTransposed({ opts, gray, vmask, hmask, xLines, clean, ocr, words, lines, text, colOf });
    }
    // Nhiều khối TKB trong 1 ảnh (VD khối "Buổi sáng" và khối "Buổi chiều", mỗi khối có hàng Thứ riêng)
    headers.sort((a, b) => a.line.cy - b.line.cy);
    const blocks = [];
    for (const h of headers) {
      const prev = blocks[blocks.length - 1];
      const lh = h.line.y1 - h.line.y0;
      if (prev && h.line.cy - prev.line.cy < lh * 3) {
        if (h.map.size > prev.map.size) blocks[blocks.length - 1] = h;
      } else blocks.push(h);
    }
    const order = ['morning', 'afternoon', 'evening'];
    const all = [];
    let first = null;
    for (let i = 0; i < blocks.length; i++) {
      const header = blocks[i];
      const yLimit = i + 1 < blocks.length ? blocks[i + 1].line.y0 - 2 : H;
      const yPrev = i > 0 ? blocks[i - 1].line.y1 : 0;
      // Nhãn "Buổi sáng / Buổi chiều" ghi phía trên hàng Thứ của khối
      let sessionHint = '';
      if (blocks.length > 1) {
        const lab = lines.filter((L) => L.cy > yPrev && L.cy < header.line.y0).map((L) => sessionOf(L.text)).filter(Boolean).pop();
        sessionHint = lab || order[Math.min(2, i)];
      }
      const r = await analyseBlock({
        opts, gray, vmask, hmask, xLines, clean, ocr, colOf, text, H: yLimit,
        words: words.filter((w) => w.cy < yLimit),
        lines: lines.filter((L) => L.cy < yLimit),
        fullSeps: fullSeps.filter((y) => y < yLimit),
        header, sessionHint,
      });
      if (r) {
        if (!first) first = r;
        all.push(...r.items);
      }
    }
    if (!first) return null;
    return { ...first, items: all };
  }

  async function analyseBlock(ctx) {
    const { opts, gray, vmask, hmask, xLines, clean, ocr, colOf, text, H, words, lines, fullSeps, header, sessionHint } = ctx;
    const SP = global.ScheduleParser;
    // Suy ra Thứ cho các cột tiêu đề OCR đọc sót (cột liên tiếp, Thứ tăng dần)
    const known = [...header.map.entries()].sort((a, b) => a[0] - b[0]);
    const colWeekday = new Map(known);
    const firstCol = known[0][0], lastCol = known[known.length - 1][0];
    const offset = known[0][1] - firstCol;
    const consistent = known.filter(([c, wd]) => wd - c === offset).length >= known.length * 0.6;
    if (consistent) {
      for (let c = Math.max(0, firstCol - 6); c < xLines.length - 1; c++) {
        const wd = c + offset;
        if (wd >= 0 && wd <= 6 && !colWeekday.has(c)) {
          // chỉ nhận cột rộng tương đương các cột Thứ khác
          const wAvg = known.reduce((s, [k]) => s + (xLines[k + 1] - xLines[k]), 0) / known.length;
          const wc = xLines[c + 1] - xLines[c];
          if (wc > wAvg * 0.55 && (c > lastCol || c > firstCol || c === firstCol - 1)) colWeekday.set(c, wd);
        }
      }
    }
    // Hết hàng tiêu đề = đường kẻ ngang đầu tiên dưới chữ "Thứ" (ô tiêu đề có thể 2 dòng: Thứ 2 / 05-01)
    const hh = header.line.words.map((w) => w.y1 - w.y0).sort((a, b) => a - b)[Math.floor(header.line.words.length / 2)] || 14;
    const sepBelow = fullSeps.find((y) => y > header.line.cy + hh * 0.4 && y < header.line.cy + hh * 3.5);
    const headerBottom = (sepBelow ?? header.line.y1) + 2;
    const leftDayCol = Math.min(...colWeekday.keys());

    // --- 5b. Cột Tiết + cột Buổi (bên trái cột Thứ đầu tiên)
    const bodyWords = words.filter((w) => w.cy > headerBottom);
    const periodMarks = []; // {period, cy}
    const sessionMarks = []; // {session, cy}
    let tietCol = -1;
    let bestCount = 0;
    const isNum = (t) => /^\d{1,2}[.,]?$/.test(t) && Number(t.replace(/\D/g, '')) >= 1 && Number(t.replace(/\D/g, '')) <= 15;
    for (let c = 0; c < leftDayCol; c++) {
      const inCol = bodyWords.filter((w) => colOf(w.cx) === c);
      const nums = inCol.filter((w) => isNum(w.text));
      const others = inCol.filter((w) => !isNum(w.text) && !sessionOf(w.text) && /[\p{L}\p{N}]/u.test(w.text));
      const distinct = new Set(nums.map((w) => w.text.replace(/\D/g, ''))).size;
      // Cột tiết: toàn số nhỏ 1..15 (không phải "17h45-19h15" của bảng theo khung giờ)
      if (distinct >= 3 && others.length <= nums.length * 0.5 && nums.length > bestCount) {
        bestCount = nums.length;
        tietCol = c;
      }
    }
    // OCR hay bỏ sót chữ số đứng 1 mình: nhận cột ngay trái cột Thứ nếu tiêu đề của nó là "Tiết"
    if (tietCol < 0 && leftDayCol >= 1) {
      const c = leftDayCol - 1;
      const head = header.line.words.filter((w) => colOf(w.cx) === c).map((w) => w.text).join(' ');
      const letters = bodyWords.filter((w) => colOf(w.cx) === c && /\p{L}{2,}/u.test(w.text) && !sessionOf(w.text));
      const dayW = [...colWeekday.keys()].reduce((t, k) => t + (xLines[k + 1] - xLines[k]), 0) / colWeekday.size;
      const narrow = xLines[c + 1] - xLines[c] < dayW * 0.6;
      if ((narrow || /^(tiet|tie|tit|t\.?)$/.test(fold(head).replace(/[^a-z.]/g, ''))) && letters.length <= 1) tietCol = c;
    }
    if (tietCol < 0) return null;
    if (tietCol >= 0) {
      for (const w of bodyWords) {
        if (colOf(w.cx) !== tietCol) continue;
        const n = Number(w.text.replace(/[^\d]/g, ''));
        if (n >= 1 && n <= 15) periodMarks.push({ period: n, cy: w.cy, h: w.y1 - w.y0 });
      }
    }
    for (const w of bodyWords) {
      const c = colOf(w.cx);
      if (c < 0 || c >= leftDayCol) continue;
      const s = sessionOf(w.text);
      if (s) sessionMarks.push({ session: s, cy: w.cy });
    }

    // Ranh giới hàng tiết từ đường kẻ trong cột Tiết (chính xác hơn vị trí chữ số)
    let rows = []; // {period, y0, y1, session}
    const tableBottom = fullSeps.length ? Math.max(...fullSeps) : H;
    if (tietCol >= 0) {
      let seps = findHorizontalSeparators(gray, hmask, xLines[tietCol], xLines[tietCol + 1], headerBottom - 6, H);
      seps = seps.filter((y) => y >= headerBottom - 6);
      if (!seps.length || seps[0] > headerBottom + 4) seps.unshift(headerBottom);
      for (let i = 0; i < seps.length - 1; i++) {
        const y0 = seps[i], y1 = seps[i + 1];
        if (y1 - y0 < 8) continue;
        const mk = periodMarks.find((p) => p.cy > y0 && p.cy < y1);
        rows.push({ y0, y1, period: mk ? mk.period : 0 });
      }
      // Đọc lại riêng số tiết còn thiếu (chỉ cho phép chữ số)
      const xa = xLines[tietCol] + 4, xb = xLines[tietCol + 1] - 4;
      for (const r of rows) {
        if (r.period || r.y1 - r.y0 < 8 || xb - xa < 6) continue;
        if (inkRatio(clean, xa, r.y0 + 2, xb, r.y1 - 2) < 0.003) continue;
        const Z = Math.max(1.5, Math.min(4, 60 / (r.y1 - r.y0)));
        const cv = renderCell(clean, { x0: xa, x1: xb, y0: r.y0 + 2, y1: r.y1 - 2 }, Z, 20);
        const res = await ocr.read(cv, 7, '0123456789');
        const n = Number(String(res?.data?.text || '').replace(/\D/g, ''));
        if (n >= 1 && n <= 15) r.period = n;
      }
      // Hàng nào phải cao bất thường (gộp 2 tiết do mất nét kẻ) => chia theo số chữ số bên trong
      const expanded = [];
      for (const r of rows) {
        const inside = periodMarks.filter((p) => p.cy > r.y0 && p.cy < r.y1).sort((a, b) => a.cy - b.cy);
        if (inside.length >= 2) {
          for (let i = 0; i < inside.length; i++) {
            const a = i === 0 ? r.y0 : (inside[i - 1].cy + inside[i].cy) / 2;
            const b = i === inside.length - 1 ? r.y1 : (inside[i].cy + inside[i + 1].cy) / 2;
            expanded.push({ y0: a, y1: b, period: inside[i].period });
          }
        } else expanded.push(r);
      }
      rows = expanded;
    }
    if (rows.length < 3) {
      // Không thấy kẻ: dựng hàng từ vị trí chữ số tiết
      const pm = periodMarks.slice().sort((a, b) => a.cy - b.cy);
      if (pm.length < 3) return null;
      rows = pm.map((p, i) => ({
        period: p.period,
        y0: i === 0 ? p.cy - (pm[1].cy - p.cy) / 2 : (pm[i - 1].cy + p.cy) / 2,
        y1: i === pm.length - 1 ? p.cy + (p.cy - pm[i - 1].cy) / 2 : (p.cy + pm[i + 1].cy) / 2,
      }));
    }

    // Bỏ hàng rỗng quá thấp (khe hở), đánh số tiết còn thiếu theo thứ tự
    rows = rows.filter((r) => r.y1 - r.y0 >= 8);
    const med = rows.map((r) => r.y1 - r.y0).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
    rows = rows.filter((r) => r.y1 - r.y0 >= med * 0.45);
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].period) {
        const prev = rows[i - 1];
        rows[i].period = prev ? prev.period + 1 : 1;
      }
    }
    // Sửa số tiết đọc nhầm phá vỡ thứ tự tăng dần (VD "7" đọc thành "1")
    for (let i = 1; i < rows.length - 1; i++) {
      const p = rows[i - 1].period, n = rows[i + 1].period;
      if (n - p === 2 && rows[i].period !== p + 1) rows[i].period = p + 1;
    }

    // Buổi: theo nhãn Sáng/Chiều/Tối gần nhất phía trên (hoặc trùng khối) — nếu không có, theo số tiết
    const sm = sessionMarks.sort((a, b) => a.cy - b.cy);
    const sessionBands = [];
    if (sm.length) {
      // Khối buổi = khoảng giữa các đường kẻ ngang chạy qua cả cột Buổi
      for (const r of rows) {
        const cy = (r.y0 + r.y1) / 2;
        let best = null, bd = Infinity;
        for (const s of sm) {
          const d = Math.abs(s.cy - cy);
          if (d < bd) { bd = d; best = s; }
        }
        r.session = best ? best.session : '';
      }
      // Nhãn buổi nằm giữa khối => gán theo các đường kẻ đậm bao quanh nhãn
      const bandSeps = fullSeps.filter((y) => y > headerBottom - 4);
      if (bandSeps.length >= 2) {
        for (let i = 0; i < bandSeps.length - 1; i++) {
          const a = bandSeps[i], b = bandSeps[i + 1];
          const s = sm.find((m) => m.cy > a && m.cy < b);
          if (s) sessionBands.push({ a, b, session: s.session });
        }
        for (const r of rows) {
          const cy = (r.y0 + r.y1) / 2;
          const band = sessionBands.find((B) => cy > B.a && cy < B.b);
          if (band) r.session = band.session;
        }
      }
    }

    // Đánh số tiết lại từ đầu (1..5 Sáng, 1..5 Chiều) => mỗi lần quay về số nhỏ hơn là sang buổi kế tiếp
    const restarts = rows.filter((r, i) => i > 0 && r.period <= rows[i - 1].period).length;
    if (restarts > 0) {
      const order = ['morning', 'afternoon', 'evening'];
      let k = 0;
      const startSes = rows[0].session && order.indexOf(rows[0].session) >= 0 ? order.indexOf(rows[0].session) : 0;
      rows.forEach((r, i) => {
        if (i > 0 && r.period <= rows[i - 1].period) k++;
        r.session = order[Math.min(2, startSes + k)];
      });
    }

    // Khối buổi theo hình học: đường kẻ ngang trong cột Buổi (không phụ thuộc OCR đọc đúng chữ số)
    const buoiCol = tietCol - 1;
    if (buoiCol >= 0 && xLines[buoiCol + 1] - xLines[buoiCol] > 15) {
      const top = rows[0].y0, bot = rows[rows.length - 1].y1;
      const bs = findHorizontalSeparators(gray, hmask, xLines[buoiCol], xLines[buoiCol + 1], Math.round(top) - 6, Math.round(bot) + 6)
        .filter((y) => y > top + 8 && y < bot - 8);
      const edges = [top, ...bs, bot];
      const bands = [];
      for (let i = 0; i < edges.length - 1; i++) {
        const inBand = rows.filter((r) => (r.y0 + r.y1) / 2 > edges[i] && (r.y0 + r.y1) / 2 < edges[i + 1]);
        if (inBand.length) bands.push({ a: edges[i], b: edges[i + 1], rows: inBand });
      }
      if (bands.length >= 2 && bands.length <= 3 && bands.every((B) => B.rows.length >= 2)) {
        const order = ['morning', 'afternoon', 'evening'];
        let cont = 0, rest = 0, idx = 0;
        bands.forEach((B) => B.rows.forEach((r, j) => {
          idx++;
          if (r.period === idx) cont++;
          if (r.period === j + 1) rest++;
        }));
        // Số tiết không khớp cả 2 kiểu đánh số => OCR đọc sai chữ số: đánh số lại theo hình học
        if (cont !== rest || cont < rows.length * 0.8) {
          const continuous = cont >= rest;
          let k = 0;
          bands.forEach((B) => B.rows.forEach((r, j) => { k++; r.period = continuous ? k : j + 1; }));
        }
        bands.forEach((B, bi) => {
          const mk = sm.find((m) => m.cy > B.a && m.cy < B.b);
          const ses = mk ? mk.session : order[bi];
          B.rows.forEach((r) => { r.session = ses; });
        });
      }
    }

    // Khối có nhãn buổi riêng (Buổi sáng / Buổi chiều) mà trong khối không ghi buổi => cả khối thuộc buổi đó
    if (sessionHint && !sessionMarks.length) rows.forEach((r) => { r.session = sessionHint; });

    // Số thứ tự tiết trong buổi (TKB đánh số liên tục 1..12 => Chiều bắt đầu từ 5)
    const firstPeriodOfSession = {};
    for (const r of rows) {
      const s = r.session || '';
      if (!(s in firstPeriodOfSession)) firstPeriodOfSession[s] = r.period;
    }

    const preset = (SP && SP.PERIOD_PRESETS && SP.PERIOD_PRESETS[opts.periodPreset || 'standard_700']) || null;
    const timesOf = (r) => {
      let ses = r.session;
      let idx;
      if (ses) {
        idx = r.period - firstPeriodOfSession[ses] + 1;
        // Nếu buổi đánh số riêng 1..5 thì period chính là idx
        if (firstPeriodOfSession[ses] === 1) idx = r.period;
      } else {
        const nMorning = preset ? preset.morning.length : 5;
        if (r.period <= nMorning) { ses = 'morning'; idx = r.period; }
        else { ses = 'afternoon'; idx = r.period - nMorning; }
      }
      const tbl = preset && (preset[ses] || (ses === 'evening' ? null : null));
      const row = tbl && tbl[idx - 1];
      return row ? { start: row[0], end: row[1], session: ses } : { start: '', end: '', session: ses };
    };

    // --- 5c. Mỗi cột Thứ: tách ô theo đường kẻ ngang trong cột, gán vào khoảng tiết
    const tableTop = rows[0].y0;
    // Tiêu đề Thứ có ghi ngày ("Thứ 2 (05/01)", "21/12/2026") => ngày cụ thể từng cột
    const colDate = new Map();
    for (const c of colWeekday.keys()) {
      const t = words.filter((w) => w.cx > xLines[c] && w.cx < xLines[c + 1] && w.cy > header.line.y0 - 4 && w.cy < tableTop)
        .map((w) => w.text).join(' ');
      const m = t.match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?/);
      if (m && Number(m[1]) >= 1 && Number(m[1]) <= 31 && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
        colDate.set(c, { d: Number(m[1]), m: Number(m[2]), y: m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : 0 });
      }
    }
    const tableEnd = rows[rows.length - 1].y1;
    const cells = [];
    for (const [c, wd] of [...colWeekday.entries()].sort((a, b) => a[0] - b[0])) {
      const x0 = xLines[c], x1 = xLines[c + 1];
      let seps = findHorizontalSeparators(gray, hmask, x0, x1, Math.round(tableTop) - 4, Math.round(tableEnd) + 4);
      seps = [Math.round(tableTop), ...seps.filter((y) => y > tableTop + 6 && y < tableEnd - 6), Math.round(tableEnd)];
      for (let i = 0; i < seps.length - 1; i++) {
        const a = seps[i], b = seps[i + 1];
        if (b - a < 8) continue;
        const firstPass = bodyWords.filter((w) => w.cx > x0 && w.cx < x1 && w.cy > a && w.cy < b);
        const pad = 4;
        if (!firstPass.length && inkRatio(clean, x0 + pad, a + pad, x1 - pad, b - pad) < 0.004) continue;
        cells.push({ c, wd, a, b, x0: x0 + pad, x1: x1 - pad, y0: a + 3, y1: b - 3, firstPass });
      }
    }
    if (opts.onProgress) opts.onProgress(60, `Đang đọc kỹ ${cells.length} ô môn học...`);
    // Phóng ô sao cho chữ cao khoảng 40px (cỡ Tesseract đọc tốt nhất)
    const hs = bodyWords.map((w) => w.y1 - w.y0).filter((h) => h > 4).sort((x, y) => x - y);
    const medH = hs.length ? hs[Math.floor(hs.length / 2)] : 14;
    const zoom = Math.max(1.6, Math.min(3.5, 38 / medH));
    await readCells(ocr, clean, cells, opts.onProgress, zoom);

    const items = [];
    for (const cellInfo of cells) {
      const { wd, a, b } = cellInfo;
      const dDate = colDate.get(cellInfo.c) || null;
      {
        const ws = cellInfo.words && cellInfo.words.length ? cellInfo.words : cellInfo.firstPass;
        if (!ws.length) continue;
        const cellLines = groupLines(ws);
        const lineTexts = cellLines.map((L) => L.text).filter((t) => t.replace(/[^\p{L}\p{N}]/gu, '').length >= 1);
        if (!lineTexts.length) continue;
        // Khoảng tiết: hàng tiết bị ô che phủ >= 50%
        const covered = rows.filter((r) => {
          const ov = Math.min(b, r.y1) - Math.max(a, r.y0);
          return ov >= (r.y1 - r.y0) * 0.5;
        });
        let useRows = covered;
        if (!useRows.length) {
          const cy = (cellLines[0].y0 + cellLines[cellLines.length - 1].y1) / 2;
          const r = rows.find((R) => cy >= R.y0 && cy < R.y1);
          if (!r) continue;
          useRows = [r];
        }
        // Ô gộp vắt qua 2 buổi là do mất nét kẻ: tách theo buổi của dòng chữ
        const bySession = new Map();
        for (const r of useRows) {
          const k = r.session || '';
          if (!bySession.has(k)) bySession.set(k, []);
          bySession.get(k).push(r);
        }
        const groups = bySession.size > 1
          ? [...bySession.values()].map((rs) => ({ rs, lines: groupLines(ws.filter((w) => w.cy >= rs[0].y0 - 4 && w.cy <= rs[rs.length - 1].y1 + 4)).map((L) => L.text) }))
          : [{ rs: useRows, lines: lineTexts }];
        for (const g of groups) {
          if (!g.lines.length) continue;
          const first = g.rs[0], last = g.rs[g.rs.length - 1];
          const t0 = timesOf(first), t1 = timesOf(last);
          const cell = splitCell(g.lines);
          if (!cell.title) continue;
          const pLabel = first.period === last.period ? `Tiết ${first.period}` : `Tiết ${first.period}-${last.period}`;
          const sesLabel = { morning: 'Sáng', afternoon: 'Chiều', evening: 'Tối' }[t0.session] || '';
          items.push({
            weekday: wd,
            col_date: dDate,
            period_label: sesLabel ? `${pLabel} (${sesLabel})` : pLabel,
            start_time: cell.start || t0.start,
            end_time: cell.start ? (cell.end || t1.end) : t1.end,
            title: cell.title,
            location: cell.location,
            subtitle: cell.subtitle,
            raw: g.lines.join(' | '),
          });
        }
      }
    }

    // --- 5d. Ngày áp dụng ghi phía trên bảng ("TỪ NGÀY 21/12/2026 ĐẾN NGÀY 27/12/2026")
    const topText = lines.filter((L) => L.cy < tableTop).map((L) => L.text).join('\n');
    return {
      items,
      topText,
      text,
      debug: { xLines, fullSeps, rows, colWeekday: [...colWeekday.entries()], header: header.line.text },
    };
  }

  global.TietGridScanner = { scan, splitCell, weekdayOfHeader };
})(window);
