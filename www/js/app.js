/* ==========================================================================
   APP.JS — TRÌNH ĐIỀU KHIỂN GIAO DIỆN BẢN BETA MOBILE (100% OFFLINE & CAPACITOR)
   ========================================================================== */

const state = {
  selectedDate: null,
  bootstrap: null,
  monthYear: { year: new Date().getFullYear(), month: new Date().getMonth() + 1 },
  isSpeaking: false,
  swRegistration: null,
};

function showToast(msg, duration = 4500) {
  const box = document.getElementById('toastBox');
  box.textContent = msg;
  box.classList.add('show');
  clearTimeout(box._timer);
  box._timer = setTimeout(() => box.classList.remove('show'), duration);
}

function addDaysISO(isoDate, delta) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return window.LocalEngine.formatISODate(dt);
}

function todayISO() {
  return window.LocalEngine.formatISODate(new Date());
}

function getInitials(name) {
  if (!name || !name.trim()) return 'LN';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
}

/* Hiệu ứng pháo hoa nhẹ tinh tế khi đánh dấu hoàn thành công việc */
function spawnConfetti(clientX, clientY) {
  const colors = ['#10b981', '#f59e0b', '#fbbf24', '#ec4899', '#06b6d4'];
  for (let i = 0; i < 16; i++) {
    const dot = document.createElement('span');
    dot.className = 'confetti-dot';
    const angle = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.3;
    const dist = 36 + Math.random() * 48;
    dot.style.left = `${clientX}px`;
    dot.style.top = `${clientY}px`;
    dot.style.background = colors[i % colors.length];
    dot.style.setProperty('--tx', `${Math.cos(angle) * dist}px`);
    dot.style.setProperty('--ty', `${Math.sin(angle) * dist - 14}px`);
    document.body.appendChild(dot);
    setTimeout(() => dot.remove(), 900);
  }
}

function setSpeakingUI(active) {
  state.isSpeaking = active;
  const btn = document.getElementById('btnSpeakDay');
  const icon = document.getElementById('speakBtnIcon');
  const label = document.getElementById('speakBtnLabel');
  if (active) {
    btn.classList.add('speaking');
    icon.textContent = '⏹️';
    label.textContent = 'Dừng đọc';
  } else {
    btn.classList.remove('speaking');
    icon.textContent = '🔊';
    label.textContent = 'Đọc lời nhắc';
  }
}

function speakText(text) {
  const voice = state.bootstrap?.settings?.voice_name || 'vi-VN-HoaiMyNeural';
  window.NativeBridge.speakVietnamese(text, voice, setSpeakingUI);
}

function loadDay(dateStr, animateFlip = false) {
  const data = window.LocalEngine.getBootstrapData(dateStr || state.selectedDate || todayISO());
  state.bootstrap = data;
  state.selectedDate = data.day.date;

  const obModal = document.getElementById('onboardingModal');
  if (data.settings.onboarded !== '1') {
    obModal.classList.add('open');
  } else {
    obModal.classList.remove('open');
  }

  if (animateFlip) {
    const bar = document.getElementById('compactBlocBar');
    bar.classList.remove('flipping');
    void bar.offsetWidth;
    bar.classList.add('flipping');
  }

  renderHeaderAndBloc(data);
  renderWeekStrip(data.week_strip, data.day.date);
  renderGroupedSchedule(data.day, data.settings);
  renderUpcomingTasks(data.upcoming_tasks);
  renderPhoneAndSettings(data);
  updateLiveCountdown();
}

function renderHeaderAndBloc(data) {
  const { day, settings } = data;
  const dispName = settings.display_name || '';
  const occ = settings.occupation || '';
  const age = settings.age || '';

  document.getElementById('userAvatar').textContent = getInitials(dispName);
  document.getElementById('shortGreetingTitle').textContent = day.short_greeting;

  const isNative = window.NativeBridge.isNativeApp();
  document.getElementById('platformModeBadge').textContent = isNative ? 'APP GỐC' : 'BETA OFFLINE';

  const metaParts = [];
  if (occ) metaParts.push(occ);
  if (age) metaParts.push(`${age} tuổi`);
  if (settings.show_school_week === '1') metaParts.push(`Tuần ${day.school_week}`);
  document.getElementById('userProfileSub').textContent =
    metaParts.length > 0 ? metaParts.join(' • ') : 'App trắng độc lập • Dữ liệu lưu riêng trên máy';

  document.getElementById('solarWeekday').textContent = day.weekday_name;
  document.getElementById('solarDayNum').textContent = String(day.day).padStart(2, '0');
  document.getElementById('lunarShortSub').textContent =
    `Tháng ${String(day.month).padStart(2, '0')} • ${String(day.lunar.day).padStart(2, '0')}/${String(day.lunar.month).padStart(2, '0')} ÂL`;
  document.getElementById('lunarCanChiYear').textContent = `Năm ${day.lunar.can_chi_year}`;

  document.getElementById('dailyQuoteText').textContent = `“${day.quote.quote}”`;
  document.getElementById('dailyQuoteAuthor').textContent = `— ${day.quote.author}`;
  document.getElementById('hoangDaoInline').textContent =
    `✨ Ngày ${day.lunar.can_chi_day} (Tháng ${day.lunar.can_chi_month}) • Hoàng đạo: ${day.lunar.gio_hoang_dao}`;

  document.getElementById('luckyImage').src = day.lucky.image_url;
  document.getElementById('luckyTitle').textContent = day.lucky.title;
  document.getElementById('luckyMeaning').textContent = day.lucky.meaning;
  document.getElementById('luckyColorChip').textContent = `🎨 Màu may mắn: ${day.lucky.lucky_color}`;
  document.getElementById('luckyNumberChip').textContent = `🔢 Số cát tường: ${day.lucky.lucky_number}`;

  document.getElementById('dayRemindersTitle').textContent =
    day.date === todayISO()
      ? `📋 Lời nhắc hôm nay (${day.counts.total})`
      : `📋 Lời nhắc ${day.weekday_name} ${day.day}/${day.month} (${day.counts.total})`;
}

function renderWeekStrip(strip, activeDate) {
  const wrap = document.getElementById('weekStrip');
  wrap.innerHTML = '';
  strip.forEach((item) => {
    const btn = document.createElement('div');
    btn.className = 'day-pill' + (item.date === activeDate ? ' active' : '') + (item.is_today ? ' today' : '');
    let dots = '';
    if (item.primary_count > 0) dots += '<span class="dp-dot primary"></span>';
    if (item.secondary_count > 0) dots += '<span class="dp-dot secondary"></span>';
    if (item.personal_count > 0) dots += '<span class="dp-dot personal"></span>';

    btn.innerHTML = `
      <div class="dp-wday">${item.short_label}</div>
      <div class="dp-num">${item.day}</div>
      <div class="dp-lunar">${item.lunar_day}/${item.lunar_month}</div>
      <div class="dp-dots">${dots}</div>
    `;
    btn.onclick = () => loadDay(item.date, true);
    wrap.appendChild(btn);
  });
}

/* Xác định mục đang diễn ra hoặc sắp tới gần nhất trong ngày hôm nay để bật hiệu ứng sáng viền */
function findHighlightedEventId(day) {
  if (day.date !== todayISO() || !day.events.length) return { id: null, mode: '' };
  const now = new Date();
  const nowM = now.getHours() * 60 + now.getMinutes();

  for (const ev of day.events) {
    if (ev.completed) continue;
    const [sh, sm] = ev.start.split(':').map(Number);
    const startM = sh * 60 + sm;
    let endM = startM + 45;
    if (ev.end && ev.end.includes(':')) {
      const [eh, em] = ev.end.split(':').map(Number);
      endM = eh * 60 + em;
    }
    if (nowM >= startM && nowM < endM) return { id: ev.id, mode: 'live' };
    if (startM > nowM) return { id: ev.id, mode: 'next' };
  }
  return { id: null, mode: '' };
}

function buildEventCardElement(ev, typeClass, staggerIdx, highlightInfo) {
  const isHi = highlightInfo.id === ev.id;
  const card = document.createElement('div');
  card.className = `event-card ${typeClass}${ev.completed ? ' completed' : ''}${isHi ? ' is-highlighted' : ''}`;
  card.style.animationDelay = `${Math.min(staggerIdx * 45, 360)}ms`;

  let statusBadge = '';
  if (isHi && highlightInfo.mode === 'live') {
    statusBadge = '<span class="ev-badge live-now">🟢 Đang diễn ra</span>';
  } else if (isHi && highlightInfo.mode === 'next') {
    statusBadge = '<span class="ev-badge next-up">⚡ Sắp tới</span>';
  }

  const periodBadge = ev.period_label ? `<span class="ev-badge">${ev.period_label}</span>` : '';
  const locBadge = ev.location ? `<span class="ev-badge">📍 ${ev.location}</span>` : '';
  const remindBadge = ev.kind === 'custom' && ev.remind_1day ? '<span class="ev-badge">🗓️ Nhắc trước 1 ngày</span>' : '';

  card.innerHTML = `
    <div class="event-time-col">
      <div class="ev-start">${ev.start}</div>
      <div class="ev-end">${ev.end || 'Nhắc giờ'}</div>
    </div>
    <div class="event-main-col">
      <div class="ev-meta-line">${statusBadge}${periodBadge}${locBadge}${remindBadge}</div>
      <div class="ev-title">${ev.completed ? '✅ ' : ''}${ev.title}</div>
      ${ev.subtitle ? `<div class="ev-subtitle">${ev.subtitle}</div>` : ''}
    </div>
    <div class="event-actions-col">
      <button class="mini-btn btn-speak-item" title="Nghe đọc mục này">🔊</button>
      ${ev.kind === 'custom'
        ? `<button class="mini-btn btn-toggle-item" title="Hoàn thành">${ev.completed ? '↩️' : '✓'}</button>
           <button class="mini-btn btn-del-task" title="Xóa">🗑️</button>`
        : `<button class="mini-btn btn-del-weekly" title="Xóa dòng lịch tuần này">🗑️</button>`
      }
    </div>
  `;

  card.querySelector('.btn-speak-item').onclick = () => {
    const txt = `Lúc ${ev.start.replace(':', ' giờ ')}: ${ev.title}. ${ev.location ? 'Tại ' + ev.location + '.' : ''} ${ev.subtitle || ''}`;
    speakText(txt);
  };

  if (ev.kind === 'custom') {
    card.querySelector('.btn-toggle-item').onclick = (e) => {
      if (!ev.completed) spawnConfetti(e.clientX, e.clientY);
      window.LocalEngine.toggleCustomTask(ev.task_id);
      loadDay(state.selectedDate, false);
    };
    card.querySelector('.btn-del-task').onclick = () => {
      window.LocalEngine.deleteCustomTask(ev.task_id);
      loadDay(state.selectedDate, false);
    };
  } else {
    card.querySelector('.btn-del-weekly').onclick = () => {
      if (!confirm(`Xóa "${ev.title}" khỏi lịch cố định hằng tuần?`)) return;
      window.LocalEngine.deleteWeeklyItem(ev.weekly_id);
      showToast('Đã xóa mục khỏi lịch tuần.');
      loadDay(state.selectedDate, false);
    };
  }

  return card;
}

function renderGroupedSchedule(day, settings) {
  const container = document.getElementById('groupedScheduleContainer');
  container.innerHTML = '';

  const { primary, secondary, personal, transition_gap } = day.groups;
  const hiInfo = findHighlightedEventId(day);

  if (day.events.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'blank-welcome-card';
    empty.innerHTML = `
      <div style="font-size:2.3rem;margin-bottom:6px;">📝</div>
      <h3>Chưa có lời nhắc nào cho ${day.weekday_name} (${day.day}/${day.month})</h3>
      <p>Bấm <strong>+ Thêm công việc</strong>, quét <strong>📸 Ảnh chụp Thời khóa biểu</strong>, hoặc nạp <strong>File (.xlsx / .json)</strong>.</p>
      <div class="blank-actions">
        <button type="button" class="btn-primary btn-gold" id="btnEmptyPhotoScan">📸 Thêm lịch tuần bằng Ảnh chụp</button>
        <button type="button" class="btn-primary" id="btnEmptyAdd">+ Thêm thủ công</button>
        <button type="button" class="btn-outline" id="btnEmptyImport">📂 Nạp File (.xlsx / .json)</button>
      </div>
    `;
    container.appendChild(empty);
    document.getElementById('btnEmptyPhotoScan').onclick = () => openPhotoScannerModal();
    document.getElementById('btnEmptyAdd').onclick = () => openAddModal();
    document.getElementById('btnEmptyImport').onclick = () => switchView('view-files');
    return;
  }

  let cardCounter = 0;

  if (primary.length > 0) {
    const pTitle = primary[0].group_label || settings.primary_group_title || 'Lịch Trường / Công Việc Chính';
    const block1 = document.createElement('div');
    block1.className = 'schedule-group-block group-primary';
    block1.innerHTML = `
      <div class="group-block-header">
        <div class="group-block-title">🏫 ${pTitle}</div>
        <span class="group-count-pill">${primary.length} mục</span>
      </div>
      <div class="timeline-list" id="primaryList"></div>
    `;
    const list1 = block1.querySelector('#primaryList');
    primary.forEach((ev) => list1.appendChild(buildEventCardElement(ev, 'type-primary', cardCounter++, hiInfo)));
    container.appendChild(block1);
  }

  if (primary.length > 0 && secondary.length > 0) {
    const gapDiv = document.createElement('div');
    gapDiv.className = 'transition-gap-divider';
    const gapText = transition_gap ? transition_gap.label : 'Khoảng cách chuyển sang lịch chiều tối / trung tâm';
    gapDiv.innerHTML = `
      <div class="transition-gap-badge">
        <span>☕</span>
        <span>${gapText}</span>
      </div>
    `;
    container.appendChild(gapDiv);
  }

  if (secondary.length > 0) {
    const sTitle = secondary[0].group_label || settings.secondary_group_title || 'Dạy Thêm Toán Ở Trung Tâm / Ca Phụ';
    const block2 = document.createElement('div');
    block2.className = 'schedule-group-block group-secondary';
    block2.innerHTML = `
      <div class="group-block-header">
        <div class="group-block-title">📐 ${sTitle}</div>
        <span class="group-count-pill">${secondary.length} ca</span>
      </div>
      <div class="timeline-list" id="secondaryList"></div>
    `;
    const list2 = block2.querySelector('#secondaryList');
    secondary.forEach((ev) => list2.appendChild(buildEventCardElement(ev, 'type-secondary', cardCounter++, hiInfo)));
    container.appendChild(block2);
  }

  if (personal.length > 0) {
    const block3 = document.createElement('div');
    block3.className = 'schedule-group-block group-personal';
    block3.innerHTML = `
      <div class="group-block-header">
        <div class="group-block-title">🌟 Công Việc Cá Nhân & Lịch Hẹn Riêng</div>
        <span class="group-count-pill">${personal.length} việc</span>
      </div>
      <div class="timeline-list" id="personalList"></div>
    `;
    const list3 = block3.querySelector('#personalList');
    personal.forEach((ev) => list3.appendChild(buildEventCardElement(ev, 'type-personal', cardCounter++, hiInfo)));
    container.appendChild(block3);
  }
}

function renderUpcomingTasks(tasks) {
  const wrap = document.getElementById('upcomingTasksList');
  wrap.innerHTML = '';
  if (!tasks || tasks.length === 0) {
    wrap.innerHTML = `<p style="font-size:0.85rem;color:var(--text-muted);text-align:center;padding:12px;">Chưa có công việc đặt lịch theo ngày cụ thể nào.</p>`;
    return;
  }
  tasks.forEach((t) => {
    const [, mm, dd] = t.task_date.split('-');
    const card = document.createElement('div');
    card.className = `event-card type-personal${t.completed ? ' completed' : ''}`;
    card.innerHTML = `
      <div class="event-time-col">
        <div class="ev-start">${dd}/${mm}</div>
        <div class="ev-end">${t.start_time}</div>
      </div>
      <div class="event-main-col">
        <div class="ev-title">${t.completed ? '✅ ' : ''}${t.title}</div>
        <div class="ev-subtitle">${t.remind_1day ? '🗓️ Nhắc trước 1 ngày • ' : ''}${t.location || ''} ${t.notes || ''}</div>
      </div>
      <div class="event-actions-col">
        <button class="mini-btn btn-del-up">🗑️</button>
      </div>
    `;
    card.querySelector('.btn-del-up').onclick = () => {
      window.LocalEngine.deleteCustomTask(t.id);
      loadDay(state.selectedDate, false);
    };
    wrap.appendChild(card);
  });
}

function renderPhoneAndSettings(data) {
  const { day, settings } = data;
  document.getElementById('mockLockClock').textContent = settings.morning_time || '06:00';
  document.getElementById('mockLockDate').textContent = `${day.weekday_name}, ${day.day}/${day.month}`;
  document.getElementById('mockNotifBody').textContent = day.lockscreen_summary;

  document.getElementById('setPrimaryTitle').value = settings.primary_group_title || 'Lịch Trường / Công Việc Chính';
  document.getElementById('setSecondaryTitle').value = settings.secondary_group_title || 'Dạy Thêm Toán Ở Trung Tâm';
  document.getElementById('setMorningTime').value = settings.morning_time || '06:00';
  document.getElementById('setAdvanceMin').value = settings.advance_minutes || '30';
  document.getElementById('setPrevDayTime').value = settings.prev_day_time || '20:00';
  document.getElementById('setVoiceName').value = settings.voice_name || 'vi-VN-HoaiMyNeural';
  document.getElementById('setShowSchoolWeek').value = settings.show_school_week === '0' ? '0' : '1';
  document.getElementById('setWeekOffset').value = settings.week_offset || '0';
  document.getElementById('setAutoSpeak').checked = settings.auto_speak !== '0';
}

function loadMonthGrid(year, month) {
  state.monthYear = { year, month };
  document.getElementById('monthGridTitle').textContent = `Tháng ${String(month).padStart(2, '0')} / ${year}`;
  const data = window.LocalEngine.getMonthData(year, month);
  const grid = document.getElementById('monthGridCells');
  grid.innerHTML = '';

  data.cells.forEach((cell) => {
    const div = document.createElement('div');
    div.className = 'month-cell' + (!cell.in_month ? ' out-month' : '') + (cell.is_today ? ' is-today' : '');
    let dots = '';
    if (cell.counts.primary > 0) dots += '<span class="dp-dot primary"></span>';
    if (cell.counts.secondary > 0) dots += '<span class="dp-dot secondary"></span>';
    if (cell.counts.personal > 0) dots += '<span class="dp-dot personal"></span>';

    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:baseline;">
        <span style="font-weight:800;font-size:0.9rem;">${cell.day}</span>
        <span style="font-size:0.66rem;color:var(--text-muted);">${cell.lunar_day}</span>
      </div>
      <div class="dp-dots" style="justify-content:flex-start;">${dots}</div>
    `;
    div.onclick = () => {
      switchView('view-today');
      loadDay(cell.date, true);
    };
    grid.appendChild(div);
  });
}

function updateLiveCountdown() {
  const el = document.getElementById('liveCountdownText');
  if (!state.bootstrap) return;
  const { day } = state.bootstrap;
  if (day.events.length === 0) {
    el.textContent = 'Chưa có lịch nhắc trong ngày';
    return;
  }
  if (day.date !== todayISO()) {
    el.textContent = `${day.counts.total} mục nhắc ngày ${day.day}/${day.month}`;
    return;
  }

  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  for (const ev of day.events) {
    if (ev.completed) continue;
    const [sh, sm] = ev.start.split(':').map(Number);
    const startMins = sh * 60 + sm;
    let endMins = startMins + 45;
    if (ev.end && ev.end.includes(':')) {
      const [eh, em] = ev.end.split(':').map(Number);
      endMins = eh * 60 + em;
    }
    if (nowMins >= startMins && nowMins < endMins) {
      el.textContent = `Đang diễn ra (${ev.start}): ${ev.title}`;
      return;
    }
    if (startMins > nowMins) {
      const diff = startMins - nowMins;
      const hrs = Math.floor(diff / 60);
      const mins = diff % 60;
      const tStr = hrs > 0 ? `${hrs}h${mins}p` : `${mins} phút`;
      el.textContent = `Sắp tới sau ${tStr} (${ev.start}): ${ev.title}`;
      return;
    }
  }
  el.textContent = `Đã hoàn tất ${day.counts.total} mục hôm nay`;
}

function switchView(viewId) {
  document.querySelectorAll('.app-view').forEach((v) => {
    v.style.display = v.id === viewId ? 'block' : 'none';
  });
  document.querySelectorAll('.bnav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === viewId);
  });
  if (viewId === 'view-calendar') {
    loadMonthGrid(state.monthYear.year, state.monthYear.month);
  }
}

function openAddModal() {
  const modal = document.getElementById('addModal');
  document.getElementById('entryDate').value = state.selectedDate || todayISO();
  document.getElementById('entryWeekday').value = String(state.bootstrap?.day?.weekday ?? 0);
  modal.classList.add('open');
}

// ==================== QUÉT & CẬP NHẬT LỊCH TUẦN BẰNG ẢNH CHỤP ====================
const photoState = {
  img: null,
  rotation: 0, // 0, 90, 180, 270
  crop: { x: 0.02, y: 0.02, w: 0.96, h: 0.96 },
  scannedRows: [],
};

function openPhotoScannerModal() {
  const savedKey = localStorage.getItem('lnv_gemini_api_key') || '';
  document.getElementById('geminiApiKeyInput').value = savedKey;
  document.getElementById('photoScanModal').classList.add('open');
}

function getRotatedDimensions(img, rot) {
  const swap = rot === 90 || rot === 270;
  return {
    w: swap ? img.naturalHeight : img.naturalWidth,
    h: swap ? img.naturalWidth : img.naturalHeight,
  };
}

function drawRotatedSourceToCanvas(img, rot, targetCanvas, maxDim = 0) {
  const dims = getRotatedDimensions(img, rot);
  let outW = dims.w;
  let outH = dims.h;
  if (maxDim > 0 && Math.max(outW, outH) > maxDim) {
    const sc = maxDim / Math.max(outW, outH);
    outW = Math.round(outW * sc);
    outH = Math.round(outH * sc);
  }
  targetCanvas.width = outW;
  targetCanvas.height = outH;
  const ctx = targetCanvas.getContext('2d');
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rot * Math.PI) / 180);
  const drawW = (rot === 90 || rot === 270) ? outH : outW;
  const drawH = (rot === 90 || rot === 270) ? outW : outH;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function updateCropOverlayDOM() {
  const overlay = document.getElementById('cropRectOverlay');
  const { x, y, w, h } = photoState.crop;
  overlay.style.left = `${x * 100}%`;
  overlay.style.top = `${y * 100}%`;
  overlay.style.width = `${w * 100}%`;
  overlay.style.height = `${h * 100}%`;
}

function getFullResCroppedCanvas() {
  const fullCanvas = document.createElement('canvas');
  drawRotatedSourceToCanvas(photoState.img, photoState.rotation, fullCanvas, 2200);
  const sx = Math.round(photoState.crop.x * fullCanvas.width);
  const sy = Math.round(photoState.crop.y * fullCanvas.height);
  const sw = Math.max(40, Math.round(photoState.crop.w * fullCanvas.width));
  const sh = Math.max(40, Math.round(photoState.crop.h * fullCanvas.height));

  const cropped = document.createElement('canvas');
  cropped.width = sw;
  cropped.height = sh;
  cropped.getContext('2d').drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return cropped;
}

function renderScannedReviewRows() {
  const wrap = document.getElementById('scannedItemsTable');
  document.getElementById('scannedCountNum').textContent = photoState.scannedRows.length;
  wrap.innerHTML = '';

  const wOpts = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];

  photoState.scannedRows.forEach((row, idx) => {
    const div = document.createElement('div');
    div.className = 'scanned-row';
    const optionsHtml = wOpts
      .map((label, wIdx) => `<option value="${wIdx}"${Number(row.weekday) === wIdx ? ' selected' : ''}>${label}</option>`)
      .join('');

    div.innerHTML = `
      <select class="sr-wday">${optionsHtml}</select>
      <div class="scanned-time-pair">
        <input type="text" class="sr-start" value="${row.start_time || '07:00'}" placeholder="07:00" />
        <span>-</span>
        <input type="text" class="sr-end" value="${row.end_time || ''}" placeholder="07:45" />
      </div>
      <div class="sr-title-wrap">
        <input type="text" class="sr-title" value="${(row.title || '').replace(/"/g, '&quot;')}" placeholder="Tên lớp / Công việc..." />
      </div>
      <button type="button" class="mini-btn sr-del" title="Xóa dòng này" style="width:30px;height:30px;">✕</button>
    `;

    div.querySelector('.sr-wday').onchange = (e) => { row.weekday = Number(e.target.value); };
    div.querySelector('.sr-start').onchange = (e) => { row.start_time = e.target.value.trim(); };
    div.querySelector('.sr-end').onchange = (e) => { row.end_time = e.target.value.trim(); };
    div.querySelector('.sr-title').oninput = (e) => { row.title = e.target.value; };
    div.querySelector('.sr-del').onclick = () => {
      photoState.scannedRows.splice(idx, 1);
      renderScannedReviewRows();
    };
    wrap.appendChild(div);
  });
}

function initPhotoScannerEvents() {
  const modal = document.getElementById('photoScanModal');
  const closeFn = () => modal.classList.remove('open');
  document.getElementById('btnClosePhotoScan').onclick = closeFn;
  document.getElementById('btnCancelPhotoScan').onclick = closeFn;
  document.getElementById('btnOpenPhotoScanner').onclick = openPhotoScannerModal;
  document.getElementById('btnQuickPhotoScanTop').onclick = openPhotoScannerModal;

  const previewCanvas = document.getElementById('photoPreviewCanvas');
  const stage = document.getElementById('photoCropStage');

  document.getElementById('photoInput').onchange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      photoState.img = img;
      photoState.rotation = 0;
      photoState.crop = { x: 0.02, y: 0.02, w: 0.96, h: 0.96 };
      drawRotatedSourceToCanvas(img, 0, previewCanvas, 900);
      document.getElementById('photoCropSection').style.display = 'block';
      document.getElementById('scannedReviewSection').style.display = 'none';
      updateCropOverlayDOM();
    };
    img.src = url;
  };

  document.getElementById('btnRotatePhoto').onclick = () => {
    if (!photoState.img) return;
    photoState.rotation = (photoState.rotation + 90) % 360;
    drawRotatedSourceToCanvas(photoState.img, photoState.rotation, previewCanvas, 900);
    photoState.crop = { x: 0.02, y: 0.02, w: 0.96, h: 0.96 };
    updateCropOverlayDOM();
  };

  document.getElementById('btnFullCropPhoto').onclick = () => {
    photoState.crop = { x: 0.01, y: 0.01, w: 0.98, h: 0.98 };
    updateCropOverlayDOM();
  };

  // Kéo thả khung cắt bằng ngón tay trên điện thoại hoặc chuột trên máy tính
  let dragMode = null;
  let startPt = null;
  let startCrop = null;

  const overlay = document.getElementById('cropRectOverlay');
  overlay.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    const rect = stage.getBoundingClientRect();
    dragMode = e.target.dataset.dir || 'move';
    startPt = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    startCrop = { ...photoState.crop };
  });

  overlay.addEventListener('pointermove', (e) => {
    if (!dragMode) return;
    const rect = stage.getBoundingClientRect();
    const curX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const curY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const dx = curX - startPt.x;
    const dy = curY - startPt.y;
    const minSize = 0.12;

    let { x, y, w, h } = startCrop;
    if (dragMode === 'move') {
      x = Math.max(0, Math.min(1 - w, x + dx));
      y = Math.max(0, Math.min(1 - h, y + dy));
    } else {
      if (dragMode.includes('w')) {
        const nx = Math.max(0, Math.min(x + w - minSize, x + dx));
        w = x + w - nx;
        x = nx;
      }
      if (dragMode.includes('e')) {
        w = Math.max(minSize, Math.min(1 - x, w + dx));
      }
      if (dragMode.includes('n')) {
        const ny = Math.max(0, Math.min(y + h - minSize, y + dy));
        h = y + h - ny;
        y = ny;
      }
      if (dragMode.includes('s')) {
        h = Math.max(minSize, Math.min(1 - y, h + dy));
      }
    }
    photoState.crop = { x, y, w, h };
    updateCropOverlayDOM();
  });

  const endDrag = () => { dragMode = null; };
  overlay.addEventListener('pointerup', endDrag);
  overlay.addEventListener('pointercancel', endDrag);

  // Thực hiện Quét Ảnh Bảng Lịch
  document.getElementById('btnRunPhotoScan').onclick = async () => {
    if (!photoState.img) {
      showToast('Vui lòng chọn ảnh Thời khóa biểu trước!');
      return;
    }
    const groupType = document.getElementById('photoTargetGroup').value;
    const apiKey = document.getElementById('geminiApiKeyInput').value.trim();
    if (apiKey) localStorage.setItem('lnv_gemini_api_key', apiKey);

    const progWrap = document.getElementById('scanProgressWrap');
    const progText = document.getElementById('scanProgressText');
    const progFill = document.getElementById('scanProgressFill');
    progWrap.style.display = 'block';
    progFill.style.width = '5%';

    const onProg = (pct, msg) => {
      progFill.style.width = `${pct}%`;
      progText.textContent = msg;
    };

    try {
      const croppedCanvas = getFullResCroppedCanvas();
      let extracted = [];
      if (apiKey) {
        extracted = await window.ImageScheduleScanner.scanWithGeminiVision(croppedCanvas, apiKey, groupType, onProg);
      } else {
        extracted = await window.ImageScheduleScanner.scanWithLocalVietnameseOCR(croppedCanvas, groupType, onProg);
      }
      onProg(100, `Hoàn tất! Đã nhận diện ${extracted.length} mục lịch tuần.`);
      photoState.scannedRows = extracted.length > 0 ? extracted : [
        { weekday: 0, period_label: 'Tiết 1', start_time: '07:00', end_time: '07:45', title: '' },
      ];
      document.getElementById('scannedReviewSection').style.display = 'block';
      renderScannedReviewRows();
      if (extracted.length === 0) {
        showToast('Ảnh hơi mờ hoặc chưa khoanh sát bảng — bạn có thể khoanh sát lại hoặc tự điền dòng bên dưới.');
      }
    } catch (err) {
      showToast(`❌ Lỗi quét ảnh: ${err.message}`);
    } finally {
      setTimeout(() => { progWrap.style.display = 'none'; }, 1200);
    }
  };

  document.getElementById('btnAddScannedRow').onclick = () => {
    photoState.scannedRows.push({
      weekday: 0,
      period_label: '',
      start_time: '07:00',
      end_time: '07:45',
      title: '',
    });
    renderScannedReviewRows();
  };

  document.getElementById('btnSaveScannedSchedule').onclick = () => {
    const groupType = document.getElementById('photoTargetGroup').value;
    const mode = document.getElementById('scannedSaveMode').value;
    const count = window.LocalEngine.applyScannedWeeklyItems(photoState.scannedRows, mode, groupType);
    if (count === 0) {
      showToast('Chưa có dòng lịch nào có nội dung để lưu!');
      return;
    }
    modal.classList.remove('open');
    showToast(`🎉 Đã cập nhật ${count} mục từ ảnh chụp vào Lịch Tuần!`);
    switchView('view-today');
    loadDay(state.selectedDate, true);
  };
}

async function runForegroundReminderTick() {
  const dueList = window.LocalEngine.checkDueRemindersForeground();
  for (const r of dueList) {
    showToast(r.title, 7000);
    await window.NativeBridge.fireImmediateNotification(r.title, r.body, r.speech, state.swRegistration);
    if (state.bootstrap?.settings?.auto_speak !== '0' && r.speech) {
      speakText(r.speech);
    }
  }
}

// ==================== KHỞI TẠO BẢN BETA ====================
document.addEventListener('DOMContentLoaded', async () => {
  const savedTheme = localStorage.getItem('lich_theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  document.getElementById('btnThemeToggle').textContent = savedTheme === 'dark' ? '☀️' : '🌙';

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    try {
      state.swRegistration = await navigator.serviceWorker.register('./sw.js');
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'SPEAK_NOW') {
          const txt = ev.data.speech || state.bootstrap?.day?.morning_speech;
          if (txt) speakText(txt);
        }
      });
    } catch (_) {}
  }

  window.NativeBridge.registerNotificationTapHandler((speechTxt) => {
    speakText(speechTxt);
  });

  // Bộ cài luôn khởi đầu là Lịch Trắng 100% (chỉ hiển thị dữ liệu khi người dùng tự thêm hoặc khôi phục file Backup)
  loadDay(todayISO(), false);

  // Nếu ngay ở màn hình lần đầu người dùng chọn sẵn file Backup .json (có cả Hồ sơ), tự điền luôn Họ tên, Nghề nghiệp, Độ tuổi!
  document.getElementById('obScheduleFile').addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f || !f.name.toLowerCase().endsWith('.json')) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (parsed.profile_and_settings) {
        const ps = parsed.profile_and_settings;
        if (ps.display_name) document.getElementById('obName').value = ps.display_name;
        if (ps.occupation) document.getElementById('obOccupation').value = ps.occupation;
        if (ps.age) document.getElementById('obAge').value = ps.age;
        showToast(`✨ Đã nhận diện bản Backup của ${ps.display_name}! Bấm Bắt Đầu để khôi phục toàn bộ.`);
      }
    } catch (_) {}
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get('autovoice') === '1' && state.bootstrap?.day?.morning_speech) {
    setTimeout(() => speakText(state.bootstrap.day.morning_speech), 600);
  }

  // Chọn nhanh Nghề nghiệp
  document.querySelectorAll('.occ-chip').forEach((chip) => {
    chip.onclick = () => {
      document.getElementById('obOccupation').value = chip.dataset.occ;
    };
  });

  // Lưu Hồ sơ lần đầu
  document.getElementById('onboardingForm').onsubmit = async (e) => {
    e.preventDefault();
    const display_name = document.getElementById('obName').value.trim();
    const occupation = document.getElementById('obOccupation').value.trim();
    const age = document.getElementById('obAge').value.trim();
    window.LocalEngine.saveOnboarding({ display_name, occupation, age });

    const fileInput = document.getElementById('obScheduleFile');
    if (fileInput.files && fileInput.files.length > 0) {
      try {
        const res = await window.LocalEngine.importScheduleFileOffline(fileInput.files[0], 'replace');
        showToast(`🎉 Đã nạp ${res.weekly_imported} mục lịch tuần cho ${display_name}!`);
      } catch (err) {
        showToast(`❌ ${err.message}`);
      }
      fileInput.value = '';
    } else {
      showToast(`🎉 Chào mừng ${display_name}! Thiết bị đã sẵn sàng lưu lịch Offline.`);
    }
    loadDay(state.selectedDate, true);
  };

  const reopenProfile = () => {
    const s = state.bootstrap?.settings || {};
    document.getElementById('obName').value = s.display_name || '';
    document.getElementById('obOccupation').value = s.occupation || '';
    document.getElementById('obAge').value = s.age || '';
    document.getElementById('onboardingModal').classList.add('open');
  };
  document.getElementById('btnEditProfileQuick').onclick = reopenProfile;
  document.getElementById('userAvatar').onclick = reopenProfile;

  // Chuyển ngày + Vuốt ngang 3D
  document.getElementById('btnPrevDay').onclick = () => loadDay(addDaysISO(state.selectedDate, -1), true);
  document.getElementById('btnNextDay').onclick = () => loadDay(addDaysISO(state.selectedDate, 1), true);
  document.getElementById('btnTodayQuick').onclick = () => {
    switchView('view-today');
    loadDay(todayISO(), true);
  };

  const blocBar = document.getElementById('compactBlocBar');
  let touchX = 0;
  blocBar.addEventListener('touchstart', (e) => { touchX = e.changedTouches[0].screenX; }, { passive: true });
  blocBar.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].screenX - touchX;
    if (Math.abs(dx) > 55) loadDay(addDaysISO(state.selectedDate, dx < 0 ? 1 : -1), true);
  }, { passive: true });

  // Xem tranh may mắn lớn
  document.getElementById('luckyThumbBox').onclick = () => {
    const lk = state.bootstrap?.day?.lucky;
    if (!lk) return;
    document.getElementById('luckyModalImg').src = lk.image_url;
    document.getElementById('luckyModalTitle').textContent = `🍀 ${lk.title}`;
    document.getElementById('luckyModalMeta').textContent = `${lk.meaning}\n🎨 Màu may mắn: ${lk.lucky_color}  •  🔢 Số cát tường: ${lk.lucky_number}`;
    document.getElementById('luckyModal').classList.add('open');
  };
  document.getElementById('btnCloseLuckyModal').onclick = () => document.getElementById('luckyModal').classList.remove('open');

  // Đọc lời nhắc
  document.getElementById('btnSpeakDay').onclick = () => {
    if (state.isSpeaking) {
      window.NativeBridge.stopSpeaking();
      setSpeakingUI(false);
    } else if (state.bootstrap?.day?.morning_speech) {
      speakText(state.bootstrap.day.morning_speech);
    }
  };

  // Đổi giao diện Sáng / Tối
  document.getElementById('btnThemeToggle').onclick = () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', cur);
    localStorage.setItem('lich_theme', cur);
    document.getElementById('btnThemeToggle').textContent = cur === 'dark' ? '☀️' : '🌙';
  };

  document.querySelectorAll('.bnav-item').forEach((btn) => {
    btn.onclick = () => switchView(btn.dataset.view);
  });
  document.getElementById('btnQuickUploadTop').onclick = () => switchView('view-files');
  initPhotoScannerEvents();

  // Lịch tháng
  document.getElementById('btnPrevMonth').onclick = () => {
    let { year, month } = state.monthYear;
    month -= 1;
    if (month < 1) { month = 12; year -= 1; }
    loadMonthGrid(year, month);
  };
  document.getElementById('btnNextMonth').onclick = () => {
    let { year, month } = state.monthYear;
    month += 1;
    if (month > 12) { month = 1; year += 1; }
    loadMonthGrid(year, month);
  };

  // Thêm mục lịch mới Offline
  const addModal = document.getElementById('addModal');
  document.getElementById('btnOpenAddModal').onclick = openAddModal;
  document.getElementById('btnAddFromFilesTab').onclick = openAddModal;
  document.getElementById('btnCloseAddModal').onclick = () => addModal.classList.remove('open');
  document.getElementById('btnCancelAdd').onclick = () => addModal.classList.remove('open');

  const modeBtnDate = document.getElementById('modeBtnDate');
  const modeBtnWeekly = document.getElementById('modeBtnWeekly');
  modeBtnDate.onclick = () => {
    document.getElementById('entryMode').value = 'date';
    modeBtnDate.classList.add('active');
    modeBtnWeekly.classList.remove('active');
    document.getElementById('dateFieldWrap').style.display = 'block';
    document.getElementById('weekdayFieldWrap').style.display = 'none';
    document.getElementById('dateRemindChecks').style.display = 'block';
  };
  modeBtnWeekly.onclick = () => {
    document.getElementById('entryMode').value = 'weekly';
    modeBtnWeekly.classList.add('active');
    modeBtnDate.classList.remove('active');
    document.getElementById('dateFieldWrap').style.display = 'none';
    document.getElementById('weekdayFieldWrap').style.display = 'block';
    document.getElementById('dateRemindChecks').style.display = 'none';
  };

  document.getElementById('addEntryForm').onsubmit = (e) => {
    e.preventDefault();
    const mode = document.getElementById('entryMode').value;
    const gtype = document.getElementById('entryGroupType').value;
    const title = document.getElementById('entryTitle').value.trim();

    if (mode === 'weekly') {
      window.LocalEngine.addWeeklyItem({
        weekday: Number(document.getElementById('entryWeekday').value),
        group_type: gtype,
        period_label: document.getElementById('entryPeriod').value.trim(),
        start_time: document.getElementById('entryStart').value,
        end_time: document.getElementById('entryEnd').value,
        title,
        location: document.getElementById('entryLocation').value.trim(),
        subtitle: document.getElementById('entryNotes').value.trim(),
      });
      addModal.classList.remove('open');
      document.getElementById('entryTitle').value = '';
      showToast('✅ Đã lưu vào lịch cố định hằng tuần trên thiết bị!');
      loadDay(state.selectedDate, true);
    } else {
      const tDate = document.getElementById('entryDate').value || todayISO();
      window.LocalEngine.addCustomTask({
        title,
        task_date: tDate,
        category: gtype,
        start_time: document.getElementById('entryStart').value,
        end_time: document.getElementById('entryEnd').value,
        location: document.getElementById('entryLocation').value.trim(),
        notes: document.getElementById('entryNotes').value.trim(),
        remind_1day: document.getElementById('entryRemind1Day').checked,
        remind_30m: document.getElementById('entryRemind30m').checked,
      });
      addModal.classList.remove('open');
      document.getElementById('entryTitle').value = '';
      showToast('✅ Đã lưu lịch mới! Điện thoại sẽ tự nhắc trước 1 ngày & 30 phút.');
      loadDay(tDate, true);
    }
  };

  // Khôi phục từ File Backup (.json) hoặc Cập nhật File Excel (.xlsx) Offline
  document.getElementById('importScheduleForm').onsubmit = async (e) => {
    e.preventDefault();
    const fInput = document.getElementById('importFileInput');
    if (!fInput.files || !fInput.files.length) return;
    try {
      const mode = document.getElementById('importModeSelect').value;
      const res = await window.LocalEngine.importScheduleFileOffline(fInput.files[0], mode);
      const whoMsg = res.restored_profile ? ` cho ${res.restored_profile}` : '';
      showToast(`✅ Đã khôi phục${whoMsg}: ${res.weekly_imported} mục lịch tuần, ${res.tasks_imported} công việc!`);
      fInput.value = '';
      switchView('view-today');
      loadDay(state.selectedDate, true);
    } catch (err) {
      showToast(`❌ Không đọc được file: ${err.message}`);
    }
  };

  // Sao lưu trọn gói ra file Backup (.json)
  document.getElementById('btnExportFullBackupJson').onclick = async () => {
    await window.LocalEngine.exportFullBackupJson();
    showToast('💾 Đã tải xuống file Backup trọn gói (.json)!');
  };

  // Xuất File Excel hiện tại Offline
  document.getElementById('btnExportCurrentXlsx').onclick = async () => {
    await window.LocalEngine.exportCurrentScheduleXlsx();
    showToast('📥 Đã xuất file Excel cập nhật lịch!');
  };

  // Đặt lại về App Trắng 100%
  document.getElementById('btnResetBlankApp').onclick = () => {
    if (!confirm('Xóa toàn bộ lịch trên máy và đưa ứng dụng về trạng thái App trắng ban đầu?')) return;
    window.LocalEngine.resetToBlankApp();
    showToast('🔄 Đã đưa ứng dụng về App trắng ban đầu!');
    switchView('view-today');
    loadDay(todayISO(), false);
  };

  // Quyền thông báo, bắn thử & xuất lịch .ics Offline
  document.getElementById('btnEnableBrowserNotif').onclick = async () => {
    const ok = await window.NativeBridge.requestNotificationPermissions();
    if (ok) {
      showToast('✅ Đã bật quyền thông báo trên thiết bị!');
      window.NativeBridge.syncNativeScheduledNotifications(
        window.LocalEngine.buildDayBundle,
        state.bootstrap.settings,
        state.bootstrap.upcoming_tasks
      );
    } else {
      showToast('Vui lòng cho phép Thông báo trong phần Cài đặt của điện thoại.');
    }
  };

  document.getElementById('btnTestNotificationNow').onclick = async () => {
    await window.NativeBridge.requestNotificationPermissions();
    const d = state.bootstrap.day;
    const disp = state.bootstrap.settings.display_name || 'Bạn';
    const title = `📲 Lịch nhắc ${disp} • ${d.weekday_name} ${d.day}/${d.month}`;
    await window.NativeBridge.fireImmediateNotification(title, d.lockscreen_summary, d.morning_speech, state.swRegistration);
    showToast('🔔 Đã hiển thị thông báo màn hình & đang đọc lời nhắc!');
    speakText(d.morning_speech);
  };

  document.getElementById('btnExportIcsOffline').onclick = async () => {
    await window.LocalEngine.exportCalendarIcs(35);
    showToast('📅 Đã tạo tệp đồng bộ Lịch Điện Thoại (.ics)!');
  };

  // Lưu cài đặt trên máy
  document.getElementById('settingsForm').onsubmit = (e) => {
    e.preventDefault();
    window.LocalEngine.updateSettings({
      primary_group_title: document.getElementById('setPrimaryTitle').value.trim(),
      secondary_group_title: document.getElementById('setSecondaryTitle').value.trim(),
      morning_time: document.getElementById('setMorningTime').value,
      advance_minutes: document.getElementById('setAdvanceMin').value,
      prev_day_time: document.getElementById('setPrevDayTime').value,
      voice_name: document.getElementById('setVoiceName').value,
      show_school_week: document.getElementById('setShowSchoolWeek').value,
      week_offset: document.getElementById('setWeekOffset').value,
      auto_speak: document.getElementById('setAutoSpeak').checked ? '1' : '0',
    });
    showToast('💾 Đã lưu cài đặt trên thiết bị!');
    loadDay(state.selectedDate, false);
  };

  setInterval(updateLiveCountdown, 20000);
  setInterval(runForegroundReminderTick, 20000);
});
