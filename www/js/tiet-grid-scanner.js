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
    const xs = [];
    for (let x = 0; x < W; x++) {
      let run = 0, best = 0, gapLeft = 0;
      for (let y = 0; y < H; y++) {
        const hit = vmask[y * W + x] || (x > 0 && vmask[y * W + x - 1]) || (x < W - 1 && vmask[y * W + x + 1]);
        if (hit) { run++; gapLeft = 4; if (run > best) best = run; }
        else if (gapLeft > 0) { gapLeft--; }
        else run = 0;
      }
      if (best >= minRun) xs.push(x);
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
    return mergePositions(ys, 4);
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

  function buildCleanCanvas(canvas, gray, vmask, hmask) {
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
    eraseLongRuns(hmask, W, H, true, minLen, 5, white);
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

  function splitCell(lines) {
    const ls = lines.map(fixOcrToken).filter((l) => l && /[\p{L}\p{N}]/u.test(l));
    const out = { title: '', location: '', subtitle: '' };
    const rest = [];
    const extra = [];
    for (const l of ls) {
      const f = fold(l);
      if (!out.location && (/^(?:p(?:hong)?\.?|ht|hoi truong|lab|xuong|phong)\s*[a-z]?\s*\d/i.test(f) || /^ht\s*[\dtilo|!]{1,3}$/.test(f))) {
        out.location = fixRoom(l);
      } else if (/^[({\[]?\s*\d+\s*\/\s*\d+/.test(l) || /\d+\s*\/\s*\d+\s*(?:-\s*th)?\s*[)}\]]?$/i.test(l) && l.length < 16) {
        extra.push('(' + l.replace(/^[({\[\s]+|[)}\]\s]+$/g, '').replace(/\s+/g, '') + ')');
      } else {
        rest.push(l);
      }
    }
    // Mã lớp THPT bị đọc nhầm B -> 8 ("1182" => "11B2")
    out.title = (rest.shift() || '').replace(/\b(1[012]|[6-9])8(\d)\b/g, '$1B$2');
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
    cx.fillRect(0, 0, cv.width, M + 4);
    cx.fillRect(0, cv.height - M - 4, cv.width, M + 4);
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
        const lines = groupLines(ws).map((L) => ({ ...L, conf: Math.min(...L.words.map((w) => w.conf)) }));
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
        chosen.push(best);
      }
      c.words = chosen.flatMap((L) => L.words);
      done++;
      if (onProgress) onProgress(60 + Math.round(done / cells.length * 30), `Đang đọc kỹ ô ${done}/${cells.length}...`);
    }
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
    const kH = Math.max(3, Math.min(9, lineThickness(gray, xLines) + 1));
    const hmask = horizontalLineMask(gray, kH);
    // Viền bảng sát mép ảnh (ảnh cắt sát) không đo được tương phản => thêm mép ảnh làm đường kẻ
    if (xLines.length && xLines[0] > 3) xLines.unshift(0);
    if (xLines.length && xLines[xLines.length - 1] < W - 4) xLines.push(W - 1);
    if (xLines.length < 4) return null;

    // Các đường ngang chạy gần hết bảng (để xoá trước khi OCR)
    const tableX0 = xLines[0], tableX1 = xLines[xLines.length - 1];
    const fullSeps = findHorizontalSeparators(gray, hmask, tableX0, tableX1, 0, H);

    if (opts.onProgress) opts.onProgress(20, 'Đang đọc chữ trong bảng...');
    const clean = buildCleanCanvas(canvas, gray, vmask, hmask);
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
    let header = null;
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
      if (map.size >= 3 && (!header || map.size > header.map.size)) header = { line: L, map };
    }
    if (!header) return null;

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
    const headerBottom = header.line.y1 + 2;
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
            period_label: sesLabel ? `${pLabel} (${sesLabel})` : pLabel,
            start_time: t0.start,
            end_time: t1.end,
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
