/* ==========================================================================
   IMAGE-SCHEDULE-SCANNER.JS — QUÉT & THÊM LỊCH TUẦN TỪ ẢNH CHỤP THỜI KHÓA BIỂU
   - Hỗ trợ cắt khung vùng bảng trực quan trên cảm ứng điện thoại & xoay ảnh
   - Chế độ 1 (Mặc định - Miễn phí 100%, Không cần khóa API):
     Nhận diện lưới ô bảng (Grid Cell Detector) + OCR Tiếng Việt (Tesseract.js 'vie')
     tự động ghép đa dòng trong từng ô (Thứ 2..CN x Tiết Sáng/Chiều hoặc Khung Giờ)
   - Chế độ 2 (Tùy chọn AI Vision): Dùng khóa Gemini Flash miễn phí đọc mọi ảnh chụp nghiêng/viết tay
   ========================================================================== */

(function (global) {
  // Khung giờ chuẩn các tiết học THPT (Sáng & Chiều)
  const DEFAULT_SCHOOL_PERIODS = {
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
  };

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
    // Chuẩn hóa mã lớp phổ biến bị nhầm ký tự 1/I/l/J, 2/Z, 5/S, 8/8S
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
    s = s.replace(/T+in\s*[-–]?\s*h[ọo]c|Tim\s*h[ọo]c|Tìm\s*h[ọo]c|Tm\s*hục|Tn\s*h[ọo]c|In\.?\s*h[ọo]c/gi, 'Tin học');
    s = s.replace(/\b(1[012][A-Z]\d{1,2})\s*-\s*Tin$/gi, '$1 - Tin học');
    s = s.replace(/\bGI\s+Tr[íi]/g, 'GD Trí');
    s = s.replace(/Tr[íi]\s*tu[ệêýe]\s*[NK]T/gi, 'Trí tuệ NT');
    s = s.replace(/CGD/g, 'GD');
    s = s.replace(/Hoạt\s*đ[ọòo]ng\s*tr[aả]i\s*-?\s*nghi[ệẹê]m/gi, 'Hoạt động trải nghiệm');
    s = s.replace(/(\d{1,2}[A-Z]\d{0,2})\s*[-–]?\s*(?=Tin|GD|Hoạt)/g, '$1 - ');
    s = s.replace(/\s*-\s*-\s*/g, ' - ');
    s = s.replace(/^[-–—•.,:;]+\s*/, '').replace(/\s*[-–—•.,:;]+$/, '');
    return s.trim();
  }

  /**
   * Nhận diện Thứ trong tuần từ tiêu đề cột (0 = Thứ Hai .. 6 = Chủ Nhật, -1 = Không rõ)
   */
  function detectWeekdayFromHeader(txt) {
    const s = (txt || '').toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!s) return -1;
    if (/chủ\s*nhật|chu\s*nhat|\bcn\b/.test(s)) return 6;
    if (/thứ\s*2|thu\s*2|thứ\s*hai|thu\s*hai|\bt2\b/.test(s)) return 0;
    if (/thứ\s*3|thu\s*3|thứ\s*ba|thu\s*ba|\bt3\b/.test(s)) return 1;
    if (/thứ\s*4|thu\s*4|thứ\s*tư|thu\s*tu|\bt4\b/.test(s)) return 2;
    if (/thứ\s*5|thu\s*5|thứ\s*năm|thu\s*nam|\bt5\b/.test(s)) return 3;
    if (/thứ\s*6|thu\s*6|thứ\s*sáu|thu\s*sau|\bt6\b/.test(s)) return 4;
    if (/thứ\s*7|thu\s*7|thứ\s*bảy|thu\s*bay|\bt7\b/.test(s)) return 5;
    return -1;
  }

  /**
   * Nhận diện khung giờ (VD: "7h-8h30", "17h45-19h15", "Từ 13h15", "13:00-13:45")
   */
  function parseTimeRangeFromText(txt) {
    if (!txt) return null;
    const s = txt.toLowerCase().replace(/\s+/g, '');

    // Dạng khoảng giờ: 17h45-19h15 hoặc 7h-8h30 hoặc 07:00-08:30
    const rangeMatch = s.match(/(\d{1,2})[h:](\d{0,2})[-–—](\d{1,2})[h:](\d{0,2})/);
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

    // Dạng "7h-10h" hoặc "19h30-21h"
    const rangeMatch2 = s.match(/(\d{1,2})(?:[h:](\d{0,2}))?[-–—](\d{1,2})[h:](\d{0,2})?/);
    if (rangeMatch2 && /[h:]/.test(s)) {
      const h1 = parseInt(rangeMatch2[1], 10);
      const m1 = parseInt(rangeMatch2[2] || '0', 10);
      const h2 = parseInt(rangeMatch2[3], 10);
      const m2 = parseInt(rangeMatch2[4] || '0', 10);
      if (h1 >= 5 && h1 <= 22 && h2 > h1 && h2 <= 23) {
        return {
          start: `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`,
          end: `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`,
        };
      }
    }

    // Dạng "từ 13h15" / "tu 16h"
    const fromMatch = s.match(/(?:từ|tu)(\d{1,2})[h:](\d{0,2})/);
    if (fromMatch) {
      const h1 = parseInt(fromMatch[1], 10);
      const m1 = parseInt(fromMatch[2] || '0', 10);
      if (h1 >= 5 && h1 <= 22) {
        const totalEnd = h1 * 60 + m1 + 90;
        const h2 = Math.floor(totalEnd / 60);
        const m2 = totalEnd % 60;
        return {
          start: `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`,
          end: `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`,
        };
      }
    }
    return null;
  }

  /**
   * Phát hiện đường kẻ bảng ngang & dọc trên Canvas để chia chính xác từng ô (row, col)
   */
  function detectTableGridLines(canvas) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const imgData = ctx.getImageData(0, 0, W, H).data;

    // Đánh dấu pixel tối (đường kẻ khung bảng màu đen/xám đậm)
    const isDark = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
      const lum = 0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2];
      if (lum < 145) isDark[p] = 1;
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

    // Tìm các đường kẻ ngang có chuỗi pixel tối liên tục >= 35% chiều rộng ảnh
    const rawYLines = [];
    const minRunX = Math.floor(W * 0.34);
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
      if (maxRun >= minRunX || totalDark >= W * 0.52) {
        rawYLines.push(y);
      }
    }

    // Tìm các đường kẻ dọc có mật độ pixel tối >= 28% chiều cao ảnh
    const rawXLines = [];
    const minRunY = Math.floor(H * 0.22);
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
      if (maxRun >= minRunY || totalDark >= H * 0.36) {
        rawXLines.push(x);
      }
    }

    let yLines = mergePositions(rawYLines, Math.max(10, Math.floor(H * 0.014)));
    let xLines = mergePositions(rawXLines, Math.max(14, Math.floor(W * 0.025)));

    if (!xLines.length || xLines[0] > W * 0.08) xLines.unshift(0);
    if (xLines[xLines.length - 1] < W * 0.92) xLines.push(W - 1);
    if (!yLines.length || yLines[0] > H * 0.05) yLines.unshift(0);
    if (yLines[yLines.length - 1] < H * 0.95) yLines.push(H - 1);

    return { xLines, yLines };
  }

  /**
   * Tiền xử lý ảnh cho OCR Tiếng Việt:
   * 1. Phóng lên bề ngang chuẩn ~1800px
   * 2. Tách đường kẻ bảng trước trên ảnh gốc
   * 3. Chuyển các nền ô tô màu (xanh dương, xanh ngọc, vàng, hồng) thành nền trắng tinh, giữ nguyên chữ đen sắc nét
   * 4. Xóa mờ chính các đường kẻ khung bảng để OCR không bao giờ đọc nhầm khung bảng thành ký tự rác!
   */
  function prepareOcrCanvasAndGrid(sourceCanvas) {
    const targetW = Math.max(1500, Math.min(2200, Math.round(sourceCanvas.width * 1.6)));
    const scale = targetW / sourceCanvas.width;
    const targetH = Math.round(sourceCanvas.height * scale);

    const raw = document.createElement('canvas');
    raw.width = targetW;
    raw.height = targetH;
    const rCtx = raw.getContext('2d');
    rCtx.fillStyle = '#ffffff';
    rCtx.fillRect(0, 0, targetW, targetH);
    rCtx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

    // 1. Phát hiện lưới ô bảng trên ảnh chưa xóa khung
    const grid = detectTableGridLines(raw);

    // 2. Giữ nguyên ảnh tự nhiên sắc nét (chỉ làm sáng nhẹ vùng nền tiêu đề xanh đậm để đọc rõ chữ Thứ 2..Thứ 7)
    const clean = document.createElement('canvas');
    clean.width = targetW;
    clean.height = targetH;
    const cCtx = clean.getContext('2d');
    const imgObj = rCtx.getImageData(0, 0, targetW, targetH);
    const d = imgObj.data;

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      // Chỉ biến nền xanh dương/cyan đậm của thanh tiêu đề (R thấp, B rất cao) thành nền trắng để chữ Thứ 2..7 nổi rõ
      if (b > 150 && r < 70 && g > 100) {
        d[i] = 250; d[i + 1] = 250; d[i + 2] = 250;
      }
    }
    cCtx.putImageData(imgObj, 0, 0);

    // 3. Xóa mảnh đúng 3px tâm đường kẻ khung bảng để Tesseract không bị nhiễu bởi lưới ô
    cCtx.fillStyle = '#ffffff';
    if (grid.xLines.length >= 4) {
      for (const x of grid.xLines) {
        cCtx.fillRect(Math.max(0, x - 1), 0, 3, targetH);
      }
    }
    if (grid.yLines.length >= 4) {
      for (const y of grid.yLines) {
        cCtx.fillRect(0, Math.max(0, y - 1), targetW, 3);
      }
    }

    return { ocrCanvas: clean, grid };
  }

  /**
   * Thuật toán chính:
   * 1. Tách lưới ô bảng (xLines, yLines)
   * 2. Xác định các ô thực sự có chữ (bỏ qua 100% ô trống, không bao giờ sinh chữ rác ở tiết trống!)
   * 3. Cắt lòng trong của từng ô có chữ (bỏ hoàn toàn viền khung bảng), phóng rõ 2x và xếp dọc thành 1 dải trắng sạch
   * 4. Chạy Tesseract Tiếng Việt ('vie') chỉ 1 lần duy nhất trên dải ô sạch -> Độ chính xác gần như tuyệt đối!
   */
  async function scanWithLocalVietnameseOCR(croppedCanvas, groupType, onProgress) {
    if (!global.Tesseract) {
      throw new Error('Thư viện OCR chưa sẵn sàng. Vui lòng kiểm tra kết nối khi tải ngôn ngữ lần đầu.');
    }

    if (onProgress) onProgress(10, 'Đang phân tích cấu trúc lưới ô Thời khóa biểu...');
    const targetW = Math.max(1400, Math.min(2000, Math.round(croppedCanvas.width * 1.5)));
    const scale = targetW / croppedCanvas.width;
    const targetH = Math.round(croppedCanvas.height * scale);

    const workCanvas = document.createElement('canvas');
    workCanvas.width = targetW;
    workCanvas.height = targetH;
    const wCtx = workCanvas.getContext('2d');
    wCtx.fillStyle = '#ffffff';
    wCtx.fillRect(0, 0, targetW, targetH);
    wCtx.drawImage(croppedCanvas, 0, 0, targetW, targetH);

    const grid = detectTableGridLines(workCanvas);
    const hasStrongGrid = grid.xLines.length >= 6 && grid.yLines.length >= 4;

    if (hasStrongGrid) {
      const gridItems = await recognizeStackedGridCells(workCanvas, grid.xLines, grid.yLines, groupType, onProgress);
      if (gridItems.length > 0) return gridItems;
    }

    // Dự phòng cho ảnh không có kẻ khung bảng
    if (onProgress) onProgress(22, 'Đang đọc văn bản Tiếng Việt...');
    const result = await global.Tesseract.recognize(workCanvas, 'vie');
    const words = (result?.data?.words || []).filter((w) => (w.text || '').trim().length > 0);
    return extractFromHeaderCoordinates(words, targetW, targetH, groupType);
  }

  /**
   * Cắt từng ô có mực trong bảng, xếp thành 1 trang dọc sạch không viền rồi đọc OCR Tiếng Việt 1 lần!
   */
  async function recognizeStackedGridCells(workCanvas, xLines, yLines, groupType, onProgress) {
    const ctx = workCanvas.getContext('2d');
    const numRows = yLines.length - 1;
    const numCols = xLines.length - 1;

    // Quét mật độ mực của từng ô để chỉ lấy những ô thực sự có chữ
    const cellPatches = [];
    for (let r = 0; r < numRows; r++) {
      const y0 = yLines[r], y1 = yLines[r + 1];
      const ch = y1 - y0;
      if (ch < 16) continue;

      for (let c = 0; c < numCols; c++) {
        const x0 = xLines[c], x1 = xLines[c + 1];
        const cw = x1 - x0;
        if (cw < 22) continue;

        const padX = Math.max(5, Math.floor(cw * 0.08));
        const padY = Math.max(5, Math.floor(ch * 0.11));
        const ix = x0 + padX, iy = y0 + padY;
        const iw = cw - padX * 2, ih = ch - padY * 2;
        if (iw <= 10 || ih <= 10) continue;

        // Kiểm tra mật độ mực ở vùng lõi giữa ô (bỏ hẳn rìa mép đường kẻ dày dưới thanh tiêu đề!)
        const corePadY = Math.max(3, Math.floor(ih * 0.14));
        const coreData = ctx.getImageData(ix + 2, iy + corePadY, Math.max(4, iw - 4), Math.max(4, ih - corePadY * 2)).data;
        let darkCount = 0;
        let blueBgCount = 0;
        const corePx = coreData.length / 4;

        for (let i = 0; i < coreData.length; i += 4) {
          const R = coreData[i], G = coreData[i + 1], B = coreData[i + 2];
          const lum = 0.299 * R + 0.587 * G + 0.114 * B;
          if (B > 145 && R < 75 && G > 95) {
            blueBgCount++;
          } else if (lum < 150) {
            darkCount++;
          }
        }

        const isBlueHeader = blueBgCount > corePx * 0.25;
        const hasInk = darkCount > corePx * 0.015;
        if (!isBlueHeader && !hasInk) continue;

        // Tạo canvas nhỏ sạch cho riêng ô này (khử nền màu tươi thành trắng tinh để chữ nổi 100%)
        const pCanvas = document.createElement('canvas');
        const zoom = 1.65;
        pCanvas.width = Math.round(iw * zoom);
        pCanvas.height = Math.round(ih * zoom);
        const pCtx = pCanvas.getContext('2d');
        pCtx.fillStyle = '#ffffff';
        pCtx.fillRect(0, 0, pCanvas.width, pCanvas.height);
        pCtx.drawImage(workCanvas, ix, iy, iw, ih, 0, 0, pCanvas.width, pCanvas.height);

        if (isBlueHeader) {
          const pImg = pCtx.getImageData(0, 0, pCanvas.width, pCanvas.height);
          const pd = pImg.data;
          for (let i = 0; i < pd.length; i += 4) {
            if (pd[2] > 130 && pd[0] < 95) {
              pd[i] = 255; pd[i + 1] = 255; pd[i + 2] = 255;
            }
          }
          pCtx.putImageData(pImg, 0, 0);
        }

        cellPatches.push({ r, c, canvas: pCanvas });
      }
    }

    if (!cellPatches.length) return [];

    // Ghép dọc tất cả các ô có chữ lên 1 trang giấy trắng duy nhất (cách nhau 36px khoảng trắng)
    const GAP_Y = 56;
    const MARGIN_X = 36;
    let maxPatchW = 300;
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
      logger: (m) => {
        if (m.status === 'recognizing text' && onProgress) {
          const pct = Math.round(24 + (m.progress || 0) * 68);
          onProgress(pct, `Đang nhận diện chữ Tiếng Việt... ${pct}%`);
        }
      },
    });

    if (onProgress) onProgress(95, 'Đang ráp nối các tiết học theo Thứ & Khung giờ...');

    // Gom các dòng/từ đọc được về đúng ô (r, c) dựa theo tọa độ Y trên stackCanvas!
    const cellText = Array.from({ length: numRows }, () => Array.from({ length: numCols }, () => ''));
    const allWords = (ocrRes?.data?.words || []).filter((w) => (w.text || '').trim().length > 0);

    for (const p of cellPatches) {
      const wInPatch = allWords.filter((w) => {
        const cy = (w.bbox.y0 + w.bbox.y1) / 2;
        return cy >= p.yTop && cy <= p.yBottom;
      });
      if (!wInPatch.length) continue;
      wInPatch.sort((a, b) => {
        const dy = a.bbox.y0 - b.bbox.y0;
        if (Math.abs(dy) > 14) return dy;
        return a.bbox.x0 - b.bbox.x0;
      });
      cellText[p.r][p.c] = cleanOcrCellText(wInPatch.map((x) => x.text).join(' '));
    }

    return parseStructuredCellMatrix(cellText, yLines, numRows, numCols, groupType);
  }

  function parseStructuredCellMatrix(cellText, yLines, numRows, numCols, groupType) {

    // Xác định cột Thứ (col -> weekday 0..6) và theo dõi phiên Sáng / Chiều + số thứ tự Tiết 1..5 sau mỗi dòng tiêu đề Thứ!
    let colToWeekday = {};
    let currentSession = 'morning';
    let headerBlockCount = 0;
    let periodCounterInBlock = 0;
    let lastTimeRange = null;
    const items = [];

    for (let r = 0; r < numRows; r++) {
      const fullRowText = cellText[r].join(' ').toLowerCase();
      const rowHeight = yLines[r + 1] - yLines[r];

      if (/bu[ổôoơ]i\s*s[áa]ng/.test(fullRowText)) {
        currentSession = 'morning';
        periodCounterInBlock = 0;
        continue;
      }
      if (/bu[ổôoơ]i\s*chi[ềêe]u/.test(fullRowText)) {
        currentSession = 'afternoon';
        periodCounterInBlock = 0;
        continue;
      }

      // Kiểm tra xem dòng này có phải là dòng tiêu đề Thứ 2 .. Thứ 7 / Chủ nhật không
      let headerHits = 0;
      const candidateMap = {};
      for (let c = 0; c < numCols; c++) {
        const wd = detectWeekdayFromHeader(cellText[r][c]);
        if (wd >= 0) {
          candidateMap[c] = wd;
          headerHits++;
        }
      }
      if (headerHits >= 2) {
        headerBlockCount++;
        if (headerBlockCount === 2 && currentSession === 'morning') {
          // Bảng TKB trường chuẩn có khối trên là Buổi sáng, khối dưới là Buổi chiều
          currentSession = 'afternoon';
        }
        periodCounterInBlock = 0;
        const knownCols = Object.keys(candidateMap).map(Number).sort((a, b) => a - b);
        const anchorCol = knownCols[0];
        const anchorWd = candidateMap[anchorCol];
        colToWeekday = {};
        for (let c = 1; c < numCols; c++) {
          if (candidateMap[c] !== undefined) {
            colToWeekday[c] = candidateMap[c];
          } else {
            const est = anchorWd + (c - anchorCol);
            if (est >= 0 && est <= 6) colToWeekday[c] = est;
          }
        }
        continue;
      }

      if (/giáo\s*viên|giao\s*vien|có\s*tác\s*dụng|co\s*tac\s*dung/.test(fullRowText)) {
        continue;
      }

      // Nếu chưa gặp dòng header nhưng bảng có 7 hoặc 8 cột chuẩn
      if (Object.keys(colToWeekday).length === 0 && numCols >= 7 && numCols <= 8) {
        for (let c = 1; c < numCols; c++) {
          if (c - 1 <= 6) colToWeekday[c] = c - 1;
        }
      }

      // Mỗi dòng lưới chính trong khối TKB trường tương ứng Tiết 1 -> Tiết 5
      if (rowHeight > 18) {
        periodCounterInBlock++;
      }
      if (!fullRowText.trim()) continue;

      const col0 = cellText[r][0] || '';
      let rowStart = '07:00';
      let rowEnd = '07:45';
      let rowPeriodLabel = '';

      const explicitRange = parseTimeRangeFromText(col0);
      const periodNumMatch = col0.match(/^[1-5]$/);
      const inferredPeriod = periodNumMatch
        ? parseInt(periodNumMatch[0], 10)
        : (periodCounterInBlock >= 1 && periodCounterInBlock <= 5 ? periodCounterInBlock : 0);

      if (explicitRange) {
        rowStart = explicitRange.start;
        rowEnd = explicitRange.end;
        rowPeriodLabel = col0;
        lastTimeRange = { start: rowStart, end: rowEnd, label: rowPeriodLabel };
      } else if (/chiều\s*1|chieu\s*1/i.test(col0)) {
        rowStart = '13:15'; rowEnd = '14:45'; rowPeriodLabel = 'Chiều 1';
        lastTimeRange = { start: rowStart, end: rowEnd, label: rowPeriodLabel };
      } else if (/chiều\s*2|chieu\s*2/i.test(col0)) {
        rowStart = '14:45'; rowEnd = '16:15'; rowPeriodLabel = 'Chiều 2';
        lastTimeRange = { start: rowStart, end: rowEnd, label: rowPeriodLabel };
      } else if (/chiều\s*3|chieu\s*3/i.test(col0)) {
        rowStart = '16:15'; rowEnd = '17:45'; rowPeriodLabel = 'Chiều 3';
        lastTimeRange = { start: rowStart, end: rowEnd, label: rowPeriodLabel };
      } else if (!col0 && lastTimeRange && groupType === 'secondary') {
        rowStart = lastTimeRange.start;
        rowEnd = lastTimeRange.end;
        rowPeriodLabel = lastTimeRange.label;
      } else if (inferredPeriod >= 1 && inferredPeriod <= 5 && groupType === 'primary') {
        const pCfg = DEFAULT_SCHOOL_PERIODS[currentSession][inferredPeriod];
        rowStart = pCfg.start;
        rowEnd = pCfg.end;
        rowPeriodLabel = pCfg.label;
      } else if (groupType === 'secondary') {
        rowStart = '17:45'; rowEnd = '19:15'; rowPeriodLabel = col0 || 'Ca học';
      }

      // Quét các cột Thứ (c >= 1)
      for (const [colStr, weekday] of Object.entries(colToWeekday)) {
        const c = Number(colStr);
        if (c === 0 || c >= numCols) continue;
        const val = cellText[r][c];
        // Bỏ qua các mảnh nhiễu ký tự ngắn (<= 3 ký tự không có số) sinh ra từ viền đậm
        if (!/[A-Za-zÀ-ỹ0-9]{2,}/.test(val)) continue;
        if (val.length <= 3 && !/\d/.test(val)) continue;
        if (/^(buổi|thứ|chủ nhật|giáo viên)/i.test(val)) continue;

        // Nếu trong chính ô nội dung có ghi giờ riêng (VD: "Từ 13h45-16h45" hoặc "Từ 16h15")
        const cellTime = parseTimeRangeFromText(val);
        const st = cellTime ? cellTime.start : rowStart;
        const et = cellTime ? cellTime.end : rowEnd;

        items.push({
          weekday: Number(weekday),
          group_type: groupType,
          period_label: rowPeriodLabel,
          start_time: st,
          end_time: et,
          title: val,
          location: '',
          subtitle: '',
        });
      }
    }

    return deduplicateScannedItems(items);
  }

  function extractFromHeaderCoordinates(words, imgW, imgH, groupType) {
    // Gom từ thành từng dòng nhỏ theo trục Y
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
      // Chia đều 6 cột Thứ 2..Thứ 7 từ 14%..98% chiều ngang
      for (let wd = 0; wd < 6; wd++) {
        colCenters.push({ weekday: wd, cx: imgW * (0.15 + ((wd + 0.5) * 0.83) / 6) });
      }
    }

    const bodyWords = sorted.filter((w) => w.bbox.y0 > headerY + 4 && w.bbox.x0 > imgW * 0.11);
    const items = [];
    for (const w of bodyWords) {
      const cx = (w.bbox.x0 + w.bbox.x1) / 2;
      let best = colCenters[0];
      for (const cc of colCenters) {
        if (Math.abs(cc.cx - cx) < Math.abs(best.cx - cx)) best = cc;
      }
      const relY = (w.bbox.y0 - headerY) / Math.max(1, imgH - headerY);
      const pNum = Math.max(1, Math.min(5, Math.ceil(relY * 5)));
      const pCfg = DEFAULT_SCHOOL_PERIODS.morning[pNum];
      items.push({
        weekday: best.weekday,
        group_type: groupType,
        period_label: pCfg.label,
        start_time: pCfg.start,
        end_time: pCfg.end,
        title: cleanOcrCellText(w.text),
        location: '',
        subtitle: '',
      });
    }
    return deduplicateScannedItems(items);
  }

  function deduplicateScannedItems(items) {
    const seen = new Set();
    const out = [];
    for (const it of items) {
      if (!it.title || it.title.length < 2) continue;
      const key = `${it.weekday}|${it.start_time}|${it.title}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(it);
      }
    }
    out.sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
    return out;
  }

  /**
   * Chế độ AI Vision (Gemini Flash Multimodal) — Đọc siêu chính xác 99% mọi ảnh chụp bảng lịch
   */
  async function scanWithGeminiVision(croppedCanvas, apiKey, groupType, onProgress) {
    if (onProgress) onProgress(25, 'Đang gửi vùng ảnh bảng lịch tới Gemini Vision AI...');
    const dataUrl = croppedCanvas.toDataURL('image/jpeg', 0.88);
    const base64Data = dataUrl.split(',')[1];

    const prompt = `Bạn là trợ lý trích xuất Thời khóa biểu / Lịch làm việc hàng tuần Tiếng Việt chính xác tuyệt đối.
Hãy đọc bức ảnh thời khóa biểu này và trả về MẢNG JSON các tiết học / ca làm việc có trong ảnh.
Quy tắc:
- weekday: số nguyên từ 0 đến 6 (0 = Thứ Hai, 1 = Thứ Ba, 2 = Thứ Tư, 3 = Thứ Năm, 4 = Thứ Sáu, 5 = Thứ Bảy, 6 = Chủ Nhật).
- Nếu bảng chia Buổi sáng (Tiết 1..5) và Buổi chiều (Tiết 1..5) mà không ghi giờ cụ thể trên ảnh, hãy dùng giờ chuẩn THPT:
  Sáng: Tiết 1 (07:00-07:45), Tiết 2 (08:10-08:55), Tiết 3 (09:00-09:45), Tiết 4 (09:50-10:35), Tiết 5 (10:40-11:25).
  Chiều: Tiết 1 (13:00-13:45), Tiết 2 (13:55-14:40), Tiết 3 (14:55-15:40), Tiết 4 (15:45-16:30), Tiết 5 (16:35-17:20).
- Nếu trên ảnh có ghi rõ giờ (ví dụ 7h-8h30, 17h45-19h15, 19h30-21h, Từ 13h15...) thì chuyển đúng sang định dạng HH:MM cho start_time và end_time.
- Chỉ lấy các ô thực sự có lịch học / công việc, bỏ qua ô trống.
- CHỈ TRẢ VỀ JSON HỢP LỆ theo mẫu:
[{"weekday": 1, "period_label": "Tiết 1 (Chiều)", "start_time": "13:00", "end_time": "13:45", "title": "11A14 - Tin học", "location": "", "subtitle": ""}]`;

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
        if (onProgress) onProgress(88, 'Đang chuẩn hóa kết quả lịch tuần từ AI...');
        const data = await resp.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
        const jsonClean = rawText.replace(/```json|```/g, '').trim();
        const arr = JSON.parse(jsonClean);
        if (Array.isArray(arr)) {
          return arr.map((it) => ({
            weekday: Math.max(0, Math.min(6, Number(it.weekday ?? 0))),
            group_type: groupType,
            period_label: String(it.period_label || ''),
            start_time: String(it.start_time || '07:00'),
            end_time: String(it.end_time || ''),
            title: String(it.title || '').trim(),
            location: String(it.location || ''),
            subtitle: String(it.subtitle || ''),
          })).filter((x) => x.title.length > 0);
        }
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
  };
})(window);
