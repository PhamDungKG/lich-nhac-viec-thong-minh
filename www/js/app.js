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

/* Hiệu ứng gợn sóng ánh sáng & độ nảy đàn hồi 3D tại đúng tọa độ chạm ngón tay */
function initTactileButtons() {
  const SELECTOR = [
    'button',
    '.btn-primary',
    '.btn-outline',
    '.btn-speak-compact',
    '.file-drop-btn',
    '.icon-btn',
    '.mini-btn',
    '.cbloc-nav',
    '.day-pill',
    '.bnav-item',
    '.fab-add-btn',
    '.mode-btn',
    '.occ-chip',
    '.pq-add-more-btn',
  ].join(',');

  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(SELECTOR);
    if (!el || el.disabled) return;

    el.classList.add('is-pressed');
    clearTimeout(el._pressTimer);
    const release = () => {
      el._pressTimer = setTimeout(() => el.classList.remove('is-pressed'), 130);
    };
    el.addEventListener('pointerup', release, { once: true });
    el.addEventListener('pointercancel', release, { once: true });
    el.addEventListener('pointerleave', release, { once: true });

    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const ripple = document.createElement('span');
      const isLightSurface =
        el.classList.contains('btn-outline') ||
        el.classList.contains('file-drop-btn') ||
        el.classList.contains('mini-btn') ||
        el.classList.contains('cbloc-nav') ||
        el.classList.contains('bnav-item') ||
        el.classList.contains('occ-chip') ||
        (el.classList.contains('day-pill') && !el.classList.contains('active')) ||
        (el.classList.contains('mode-btn') && !el.classList.contains('active'));

      ripple.className = 'touch-ripple' + (isLightSurface ? ' ripple-emerald' : '');
      const size = Math.max(rect.width, rect.height) * 1.15;
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left}px`;
      ripple.style.top = `${e.clientY - rect.top}px`;
      el.appendChild(ripple);
      setTimeout(() => ripple.remove(), 560);
    }

    if (navigator.vibrate && e.pointerType === 'touch') {
      try { navigator.vibrate(7); } catch (_) {}
    }
  }, { passive: true });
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
  renderExportPicker();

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
  document.getElementById('platformModeBadge').textContent = isNative ? 'APP GỐC' : (navigator.onLine ? 'TRỰC TUYẾN' : 'NGOẠI TUYẾN');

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

// Ca gộp nhiều lớp: phần chi tiết dạng "A (...) | B (...) | C (...)" -> mỗi lớp một gạch đầu dòng.
function splitSubtitleParts(sub) {
  return String(sub || '')
    .split(/\s*\|\s*|\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

// ===== Tô màu từng lớp theo nơi học (cùng TQK = xanh lá, nơi khác = màu khác) =====
function foldVi(txt) {
  return String(txt || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

function placeKeyOf(line) {
  const parens = [...String(line).matchAll(/\(([^()]*)\)/g)].map((m) => m[1]);
  if (!parens.length) return null;
  const all = foldVi(parens.join(' , '));
  if (/\btqk\b/.test(all)) return { key: 'tqk', label: 'TQK' };
  const room = all.match(/(?:^|[\s,])(?:phong|p)\.?\s*(\d+(?:[.,]\d+)?)/);
  if (room) return { key: `p${room[1].replace(',', '.')}`, label: `Phòng ${room[1]}` };
  // Lấy phần chỉ nơi chốn đầu tiên, bỏ phần tên giáo viên (T./Cô/Thầy)
  for (const p of parens) {
    const seg = p.split(',')[0].trim();
    if (!seg || /^(t\.|co |thay |c\.)/.test(foldVi(seg))) continue;
    return { key: foldVi(seg).replace(/\s+/g, ' '), label: seg };
  }
  return null;
}

const PLACE_COLORS = [
  { fg: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' },   // xanh dương
  { fg: '#9333ea', bg: 'rgba(147, 51, 234, 0.13)' },  // tím
  { fg: '#e11d48', bg: 'rgba(225, 29, 72, 0.12)' },   // hồng đỏ
  { fg: '#ea580c', bg: 'rgba(234, 88, 12, 0.13)' },   // cam
  { fg: '#0891b2', bg: 'rgba(8, 145, 178, 0.14)' },   // xanh ngọc
  { fg: '#a16207', bg: 'rgba(161, 98, 7, 0.13)' },    // nâu vàng
];

function placeColorOf(place) {
  if (place.key === 'tqk') return { fg: '#059669', bg: 'rgba(5, 150, 105, 0.15)' };
  let h = 0;
  for (const ch of place.key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PLACE_COLORS[h % PLACE_COLORS.length];
}

// Hiện "A | B | C" thành từng dòng trong ô sửa để dễ chỉnh
function notesToLines(txt) {
  return splitSubtitleParts(txt).join('\n');
}

// Gọn dòng trống thừa khi lưu ô nhiều dòng
function cleanMultiline(txt) {
  return String(txt || '').split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
}

function buildTitleAndDetailHtml(title, subtitle) {
  const parts = splitSubtitleParts(subtitle);
  if (parts.length < 2 && !(parts.length === 1 && placeKeyOf(parts[0]))) {
    return {
      title,
      detail: subtitle ? `<div class="ev-subtitle">${subtitle}</div>` : '',
    };
  }
  // Nếu tiêu đề chỉ là danh sách các lớp nối bằng " • " (đã có trong gạch đầu dòng) thì rút gọn.
  let shortTitle = title;
  const m = String(title).match(/^([^:]{1,40}:\s*)(.+)$/);
  const prefix = m ? m[1] : '';
  const names = (m ? m[2] : String(title)).split(/\s+•\s+/).map((x) => x.trim());
  const lowerParts = parts.map((x) => x.toLowerCase());
  const sameList = names.length >= 2
    && (names.length === parts.length
      || names.every((n) => n && lowerParts.some((pt) => pt.startsWith(n.toLowerCase()))));
  if (sameList) shortTitle = `${prefix}${names.length} lớp`;
  const items = parts.map((x) => {
    const place = placeKeyOf(x);
    if (!place) return `<li>${x}</li>`;
    const c = placeColorOf(place);
    return `<li class="has-place" style="--pc:${c.fg};--pc-bg:${c.bg};" title="${place.label}">${x}</li>`;
  });
  return {
    title: shortTitle,
    detail: `<ul class="ev-sub-list">${items.join('')}</ul>`,
  };
}

function buildEventCardElement(ev, typeClass, staggerIdx, highlightInfo, showPlaceBadge = false) {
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

  const placeBadge = showPlaceBadge && ev.group_label
    ? `<span class="ev-badge">🏢 ${ev.group_label}</span>`
    : '';
  const periodBadge = ev.period_label ? `<span class="ev-badge">${ev.period_label}</span>` : '';
  const locBadge = ev.location ? `<span class="ev-badge">📍 ${ev.location}</span>` : '';
  const remindBadge = ev.kind === 'custom' && ev.remind_1day ? '<span class="ev-badge">🗓️ Nhắc trước 1 ngày</span>' : '';

  const td = buildTitleAndDetailHtml(ev.title, ev.subtitle);
  card.innerHTML = `
    <div class="event-time-col">
      <div class="ev-start">${ev.start}</div>
      <div class="ev-end">${ev.end || 'Nhắc giờ'}</div>
    </div>
    <div class="event-main-col">
      <div class="ev-meta-line">${statusBadge}${placeBadge}${periodBadge}${locBadge}${remindBadge}</div>
      <div class="ev-title">${ev.completed ? '✅ ' : ''}${td.title}</div>
      ${td.detail}
    </div>
    <div class="event-actions-col">
      <button class="mini-btn btn-speak-item" title="Nghe đọc mục này">🔊</button>
      ${ev.kind === 'custom'
        ? `<button class="mini-btn btn-toggle-item" title="Hoàn thành">${ev.completed ? '↩️' : '✓'}</button>
           <button class="mini-btn btn-edit-item" title="Sửa">✏️</button>
           <button class="mini-btn btn-del-task" title="Xóa">🗑️</button>`
        : `<button class="mini-btn btn-edit-item" title="Sửa lịch">✏️</button>
           <button class="mini-btn btn-del-weekly" title="Xóa dòng lịch tuần này">🗑️</button>`
      }
    </div>
  `;

  card.querySelector('.btn-speak-item').onclick = () => {
    const detail = splitSubtitleParts(ev.subtitle).join('. ');
    const txt = `Lúc ${ev.start.replace(':', ' giờ ')}: ${ev.title}. ${ev.location ? 'Tại ' + ev.location + '.' : ''} ${detail}`;
    speakText(txt);
  };

  card.querySelector('.btn-edit-item').onclick = () => {
    if (ev.kind === 'custom') openEditModal('date', ev.task_id);
    else openEditModal('weekly', ev.weekly_id);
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
      <p>Tải <strong>📸 Ảnh TKB nhiều nơi</strong> để đọc tự động vào đúng ngày tháng, bấm <strong>+ Thêm thủ công</strong>, hoặc nạp <strong>File (.xlsx / .json)</strong>.</p>
      <div class="blank-actions">
        <button type="button" class="btn-primary btn-gold" id="btnEmptyPhotoScan">📸 Quét ảnh TKB nhiều nơi</button>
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
    const pPlaces = [...new Set(primary.map((e) => e.group_label).filter(Boolean))];
    const pTitle = pPlaces.join(' • ') || settings.primary_group_title || 'Lịch Trường / Công Việc Chính';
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
    primary.forEach((ev) => list1.appendChild(buildEventCardElement(ev, 'type-primary', cardCounter++, hiInfo, pPlaces.length > 1)));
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
    const sPlaces = [...new Set(secondary.map((e) => e.group_label).filter(Boolean))];
    const sTitle = sPlaces.join(' • ') || settings.secondary_group_title || 'Dạy Thêm Trung Tâm / Ca Phụ';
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
    secondary.forEach((ev) => list2.appendChild(buildEventCardElement(ev, 'type-secondary', cardCounter++, hiInfo, sPlaces.length > 1)));
    container.appendChild(block2);
  }

  if (personal.length > 0) {
    const perPlaces = [...new Set(personal.map((e) => e.group_label).filter(Boolean))];
    const perTitle = perPlaces.join(' • ') || 'Cơ Sở Khác & Công Việc Riêng';
    const block3 = document.createElement('div');
    block3.className = 'schedule-group-block group-personal';
    block3.innerHTML = `
      <div class="group-block-header">
        <div class="group-block-title">🌟 ${perTitle}</div>
        <span class="group-count-pill">${personal.length} việc</span>
      </div>
      <div class="timeline-list" id="personalList"></div>
    `;
    const list3 = block3.querySelector('#personalList');
    personal.forEach((ev) => list3.appendChild(buildEventCardElement(ev, 'type-personal', cardCounter++, hiInfo, perPlaces.length > 1)));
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
        <div class="ev-subtitle">${t.remind_1day ? '🗓️ Nhắc trước 1 ngày • ' : ''}${t.location || ''} ${splitSubtitleParts(t.notes).join(' • ')}</div>
      </div>
      <div class="event-actions-col">
        <button class="mini-btn btn-edit-up" title="Sửa">✏️</button>
        <button class="mini-btn btn-del-up" title="Xóa">🗑️</button>
      </div>
    `;
    card.querySelector('.btn-edit-up').onclick = () => openEditModal('date', t.id);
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
  document.getElementById('setAdvanceMin').value = settings.advance_minutes || '60';
  document.getElementById('setAdvanceEnabled').checked = settings.advance_enabled !== '0';
  document.getElementById('setAdvanceMin').disabled = settings.advance_enabled === '0';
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
      <div class="mc-nums">
        <span class="mc-solar">${cell.day}</span>
        <span class="mc-lunar">${cell.lunar_day}</span>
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
  if (viewId === 'view-files') renderExportPicker();
}

// Danh sách TKB để chọn khi xuất Backup / Excel. Giữ lựa chọn cũ khi vẽ lại.
const exportPickState = { unchecked: new Set() };

function renderExportPicker() {
  const list = document.getElementById('exportPickList');
  if (!list || !window.LocalEngine.listScheduleSources) return;
  const sources = window.LocalEngine.listScheduleSources();
  list.innerHTML = '';
  if (!sources.length) {
    list.innerHTML = '<p style="font-size:0.84rem;color:var(--text-muted);">Chưa có lịch nào để xuất.</p>';
    return;
  }
  const icon = { primary: '🏫', secondary: '📐', personal: '🌟' };
  sources.forEach((src) => {
    const counts = [];
    if (src.weekly_count) counts.push(`${src.weekly_count} mục lịch tuần`);
    if (src.task_count) counts.push(`${src.task_count} mục theo ngày`);
    const row = document.createElement('label');
    row.className = 'check-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = src.key;
    cb.checked = !exportPickState.unchecked.has(src.key);
    cb.onchange = () => {
      if (cb.checked) exportPickState.unchecked.delete(src.key);
      else exportPickState.unchecked.add(src.key);
    };
    const span = document.createElement('span');
    span.textContent = `${icon[src.group_type] || '📌'} ${src.label} `;
    const small = document.createElement('small');
    small.textContent = `(${counts.join(', ')})`;
    span.appendChild(small);
    row.append(cb, span);
    list.appendChild(row);
  });
}

// null = xuất tất cả; [] = chưa chọn gì
function getExportPickKeys() {
  const boxes = [...document.querySelectorAll('#exportPickList input[type="checkbox"]')];
  if (!boxes.length) return null;
  const keys = boxes.filter((b) => b.checked).map((b) => b.value);
  return keys.length === boxes.length ? null : keys;
}

// Hướng dẫn nhận nhắc khi đã tắt app, theo từng loại máy
function renderBackgroundNotifyGuide() {
  const box = document.getElementById('bgNotifyGuide');
  if (!box) return;
  const nb = window.NativeBridge;
  if (nb.isNativeApp()) {
    box.innerHTML = `
      <h3>🔔 Nhắc cả khi đã tắt app</h3>
      <p>Bản cài đặt này tự đặt lịch thông báo trên máy cho 10 ngày tới, kể cả khi đã tắt app. Mỗi lần mở app hoặc sửa lịch, danh sách nhắc được cập nhật lại. Chỉ cần bấm <strong>Cấp quyền thông báo</strong> một lần.</p>`;
    return;
  }
  const ios = nb.isIOSDevice();
  box.innerHTML = `
    <h3>🔔 Nhắc cả khi đã tắt app${ios ? ' (iPhone)' : ''}</h3>
    <p>Bản web chỉ tự báo được khi app đang mở. Để điện thoại vẫn báo khi đã tắt app, hãy thêm lịch vào <strong>app Lịch của máy</strong>: app Lịch sẽ báo trước giờ theo cài đặt (mặc định 1 tiếng) và báo tóm tắt mỗi sáng.</p>
    <ol>
      <li>Bấm nút <strong>📅 Thêm vào Lịch điện thoại</strong> ở trên.</li>
      ${ios
        ? '<li>Trong bảng Chia sẻ chọn <strong>Lịch</strong>. Nếu không thấy, chọn <strong>Lưu vào Tệp</strong>, mở app Tệp, chạm vào tệp <em>Lich_Nhac_Viec.ics</em>.</li><li>Bấm <strong>Thêm tất cả</strong>, nên chọn một lịch riêng (ví dụ "Lịch Nhắc Việc").</li>'
        : '<li>Mở tệp vừa tải và chọn thêm vào Lịch (Google Calendar / Lịch).</li>'}
      <li>Khi đổi TKB: xoá lịch riêng đó trong app Lịch rồi thêm lại để không bị trùng.</li>
    </ol>`;
}

function setAddModalMode(mode) {
  const isWeekly = mode === 'weekly';
  document.getElementById('entryMode').value = isWeekly ? 'weekly' : 'date';
  document.getElementById('modeBtnWeekly').classList.toggle('active', isWeekly);
  document.getElementById('modeBtnDate').classList.toggle('active', !isWeekly);
  document.getElementById('dateFieldWrap').style.display = isWeekly ? 'none' : 'block';
  document.getElementById('weekdayFieldWrap').style.display = isWeekly ? 'block' : 'none';
  document.getElementById('dateRemindChecks').style.display = isWeekly ? 'none' : 'block';
}

function setAddModalEditing(editing) {
  document.getElementById('addModalTitle').textContent = editing ? '✏️ Sửa Lịch Đã Lưu' : '✨ Thêm Lịch Nhắc Việc Mới';
  document.getElementById('btnSubmitAdd').textContent = editing ? '💾 Lưu Thay Đổi' : '💾 Lưu Vào Lịch';
  document.getElementById('addModeSwitch').style.display = editing ? 'none' : '';
  if (!editing) document.getElementById('entryEditId').value = '';
}

function openAddModal() {
  const modal = document.getElementById('addModal');
  setAddModalEditing(false);
  document.getElementById('addEntryForm').reset();
  setAddModalMode('date');
  document.getElementById('entryDate').value = state.selectedDate || todayISO();
  document.getElementById('entryWeekday').value = String(state.bootstrap?.day?.weekday ?? 0);
  modal.classList.add('open');
}

function openEditModal(kind, id) {
  const isWeekly = kind === 'weekly';
  const item = isWeekly ? window.LocalEngine.getWeeklyItem(id) : window.LocalEngine.getCustomTask(id);
  if (!item) {
    showToast('Không tìm thấy mục lịch này, có thể đã bị xóa.');
    return;
  }
  setAddModalMode(isWeekly ? 'weekly' : 'date');
  setAddModalEditing(true);
  document.getElementById('entryEditId').value = String(id);

  let gtype = isWeekly ? (item.group_type || 'primary') : (item.category || 'primary');
  if (gtype === 'school') gtype = 'primary';
  if (gtype === 'center') gtype = 'secondary';

  document.getElementById('entryTitle').value = item.title || '';
  document.getElementById('entryGroupType').value = gtype;
  document.getElementById('entryStart').value = item.start_time || '';
  document.getElementById('entryEnd').value = item.end_time || '';
  document.getElementById('entryPeriod').value = item.period_label || '';
  document.getElementById('entryLocation').value = item.location || '';
  if (isWeekly) {
    document.getElementById('entryWeekday').value = String(item.weekday ?? 0);
    document.getElementById('entryNotes').value = notesToLines(item.subtitle);
  } else {
    document.getElementById('entryDate').value = item.task_date || todayISO();
    document.getElementById('entryNotes').value = notesToLines(item.notes);
    document.getElementById('entryRemind1Day').checked = Boolean(item.remind_1day);
    document.getElementById('entryRemind30m').checked = item.remind_30m !== false;
  }
  document.getElementById('addModal').classList.add('open');
}

// ==================== QUÉT ĐA ẢNH TKB NHIỀU NƠI & GẮN ĐÚNG NGÀY THÁNG ====================
const photoState = {
  nextPhotoId: 1,
  queue: [], // [{ id, fileName, thumbUrl, img, rotation, crop, groupType, placeLabel, scannedCount }]
  activeIdx: -1,
  scannedRows: [],
};

function getActivePhotoItem() {
  if (photoState.activeIdx >= 0 && photoState.activeIdx < photoState.queue.length) {
    return photoState.queue[photoState.activeIdx];
  }
  return null;
}

function getDefaultPlaceLabelForGroup(groupType) {
  const s = state.bootstrap?.settings || {};
  if (groupType === 'secondary') return s.secondary_group_title || 'Trung Tâm / Ca Phụ';
  if (groupType === 'personal') return 'Cơ Sở Khác / Lịch Riêng';
  return s.primary_group_title || 'Trường / Việc Chính';
}

function computeDateForWeekdayFromAnchor(anchorIso, weekday) {
  const baseIso = /^\d{4}-\d{2}-\d{2}$/.test(anchorIso) ? anchorIso : todayISO();
  const mondayIso = window.ImageScheduleScanner.getMondayOfISO(baseIso);
  return window.ImageScheduleScanner.addDaysISO(mondayIso, Number(weekday || 0));
}

function formatVNDateShort(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function openPhotoScannerModal() {
  const savedKey = localStorage.getItem('lnv_gemini_api_key') || '';
  document.getElementById('geminiApiKeyInput').value = savedKey;
  const effInput = document.getElementById('photoEffectiveDate');
  if (!effInput.value) {
    effInput.value = window.ImageScheduleScanner.getMondayOfISO(state.selectedDate || todayISO());
  }
  const activeItem = getActivePhotoItem();
  if (!activeItem) {
    const gt = document.getElementById('photoTargetGroup').value;
    document.getElementById('photoPlaceLabel').placeholder = `VD: ${getDefaultPlaceLabelForGroup(gt)}`;
  }
  const modalEl = document.getElementById('photoScanModal');
  modalEl.classList.add('open');
  const cardEl = modalEl.querySelector('.modal-card');
  if (cardEl) cardEl.scrollTop = 0;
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
  const item = getActivePhotoItem();
  if (!item) return;
  const overlay = document.getElementById('cropRectOverlay');
  const { x, y, w, h } = item.crop;
  overlay.style.left = `${x * 100}%`;
  overlay.style.top = `${y * 100}%`;
  overlay.style.width = `${w * 100}%`;
  overlay.style.height = `${h * 100}%`;
}

function getFullResCroppedCanvasForItem(item) {
  const fullCanvas = document.createElement('canvas');
  drawRotatedSourceToCanvas(item.img, item.rotation, fullCanvas, 2200);
  const sx = Math.round(item.crop.x * fullCanvas.width);
  const sy = Math.round(item.crop.y * fullCanvas.height);
  const sw = Math.max(40, Math.round(item.crop.w * fullCanvas.width));
  const sh = Math.max(40, Math.round(item.crop.h * fullCanvas.height));

  const cropped = document.createElement('canvas');
  cropped.width = sw;
  cropped.height = sh;
  cropped.getContext('2d').drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return cropped;
}

function renderPhotoQueueStrip() {
  const wrap = document.getElementById('photoQueueWrap');
  const strip = document.getElementById('photoQueueStrip');
  const countTxt = document.getElementById('photoQueueCountText');
  const btnAll = document.getElementById('btnRunAllPhotosScan');
  const fileLabel = document.getElementById('photoFileNameLabel');

  if (photoState.queue.length === 0) {
    strip.innerHTML = '';
    wrap.style.display = 'none';
    document.getElementById('photoCropSection').style.display = 'none';
    btnAll.style.display = 'none';
    fileLabel.textContent = 'Chạm để chụp hoặc chọn 1 / nhiều ảnh TKB';
    return;
  }

  wrap.style.display = 'block';
  countTxt.textContent = `Đã tải ${photoState.queue.length} ảnh TKB — Chạm từng ảnh để đặt tên nơi & cắt vùng:`;
  fileLabel.textContent = photoState.queue.length === 1
    ? `Đã chọn: ${photoState.queue[0].fileName}`
    : `Đã tải ${photoState.queue.length} ảnh TKB từ các nơi`;

  if (photoState.queue.length >= 2) {
    btnAll.style.display = 'inline-flex';
    btnAll.textContent = `⚡ Quét Gộp Tất Cả ${photoState.queue.length} Ảnh TKB Đã Tải`;
  } else {
    btnAll.style.display = 'none';
  }

  strip.innerHTML = '';
  photoState.queue.forEach((item, idx) => {
    const card = document.createElement('div');
    card.className = 'pq-thumb-card' + (idx === photoState.activeIdx ? ' active' : '');
    const titleStr = item.placeLabel || `Nơi ${idx + 1}`;
    const statusStr = item.scannedCount !== null
      ? `✅ ${item.scannedCount} mục`
      : '⏳ Chờ đọc';

    card.innerHTML = `
      <button type="button" class="pq-remove-btn" title="Bỏ ảnh này">✕</button>
      <img src="${item.thumbUrl}" alt="${titleStr}" />
      <div class="pq-thumb-title">${idx + 1}. ${titleStr}</div>
      <div class="pq-thumb-status">${statusStr}</div>
    `;
    card.onclick = (ev) => {
      if (ev.target.closest('.pq-remove-btn')) return;
      selectActivePhotoInQueue(idx);
    };
    card.querySelector('.pq-remove-btn').onclick = (ev) => {
      ev.stopPropagation();
      const removed = photoState.queue.splice(idx, 1)[0];
      if (removed) {
        photoState.scannedRows = photoState.scannedRows.filter((r) => r.source_photo_id !== removed.id);
      }
      if (photoState.activeIdx >= photoState.queue.length) {
        photoState.activeIdx = photoState.queue.length - 1;
      }
      renderPhotoQueueStrip();
      if (photoState.activeIdx >= 0) {
        selectActivePhotoInQueue(photoState.activeIdx);
      }
      renderScannedReviewRows();
    };
    strip.appendChild(card);
  });
}

function selectActivePhotoInQueue(idx) {
  if (idx < 0 || idx >= photoState.queue.length) return;
  photoState.activeIdx = idx;
  const item = photoState.queue[idx];

  document.getElementById('photoTargetGroup').value = item.groupType;
  document.getElementById('photoPlaceLabel').value = item.placeLabel;
  document.getElementById('photoPlaceLabel').placeholder = `VD: ${getDefaultPlaceLabelForGroup(item.groupType)}`;

  const previewCanvas = document.getElementById('photoPreviewCanvas');
  drawRotatedSourceToCanvas(item.img, item.rotation, previewCanvas, 920);
  document.getElementById('photoCropSection').style.display = 'block';
  updateCropOverlayDOM();
  renderPhotoQueueStrip();
}

function renderScannedReviewRows() {
  const sec = document.getElementById('scannedReviewSection');
  const wrap = document.getElementById('scannedItemsTable');
  document.getElementById('scannedCountNum').textContent = photoState.scannedRows.length;

  const distinctPlaces = [...new Set(photoState.scannedRows.map((r) => r.place_label).filter(Boolean))];
  document.getElementById('scannedPlacesSummary').textContent =
    distinctPlaces.length > 0 ? `${distinctPlaces.length} nơi: ${distinctPlaces.join(', ')}` : '1 nơi';

  if (photoState.scannedRows.length === 0) {
    wrap.innerHTML = '';
    return;
  }
  sec.style.display = 'block';
  wrap.innerHTML = '';

  const wOpts = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
  const anchorIso = document.getElementById('photoEffectiveDate').value || todayISO();

  photoState.scannedRows.forEach((row, idx) => {
    if (!row.task_date) {
      row.task_date = computeDateForWeekdayFromAnchor(anchorIso, row.weekday);
    }
    const div = document.createElement('div');
    div.className = `scanned-row-card group-${row.group_type || 'primary'}`;
    const optionsHtml = wOpts
      .map((label, wIdx) => `<option value="${wIdx}"${Number(row.weekday) === wIdx ? ' selected' : ''}>${label}</option>`)
      .join('');

    div.innerHTML = `
      <div class="sr-top-line">
        <input type="date" class="sr-date" value="${row.task_date}" title="Ngày tháng áp dụng" />
        <select class="sr-wday" title="Thứ trong tuần">${optionsHtml}</select>
        <button type="button" class="mini-btn sr-del" title="Xóa dòng này" style="width:34px;height:36px;">✕</button>
      </div>
      <div class="sr-mid-line">
        <div class="scanned-time-pair">
          <input type="text" class="sr-start" value="${row.start_time || '07:00'}" placeholder="07:00" />
          <span>→</span>
          <input type="text" class="sr-end" value="${row.end_time || ''}" placeholder="07:45" />
        </div>
        <input type="text" class="sr-place" value="${(row.place_label || '').replace(/"/g, '&quot;')}" placeholder="Tên trường / trung tâm..." />
      </div>
      <div class="sr-title-wrap">
        <input type="text" class="sr-title" value="${(row.title || '').replace(/"/g, '&quot;')}" placeholder="Tên lớp / Môn / Công việc..." />
      </div>
      <div class="sr-extra-line">
        <input type="text" class="sr-loc" value="${(row.location || '').replace(/"/g, '&quot;')}" placeholder="Phòng" />
        <input type="text" class="sr-sub" value="${(row.subtitle || '').replace(/"/g, '&quot;')}" placeholder="Giảng viên / ghi chú" />
      </div>
      ${row.period_label ? `<div class="sr-period">${row.period_label}</div>` : ''}
    `;

    const dateInp = div.querySelector('.sr-date');
    const wdaySel = div.querySelector('.sr-wday');

    dateInp.onchange = (e) => {
      const val = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        row.task_date = val;
        row.hasExplicitDate = true;
        row.weekday = window.ImageScheduleScanner.isoToWeekdayMonday0(val);
        wdaySel.value = String(row.weekday);
      }
    };

    wdaySel.onchange = (e) => {
      const newWd = Number(e.target.value);
      row.weekday = newWd;
      const baseRef = row.task_date || document.getElementById('photoEffectiveDate').value || todayISO();
      row.task_date = computeDateForWeekdayFromAnchor(baseRef, newWd);
      dateInp.value = row.task_date;
    };

    div.querySelector('.sr-start').onchange = (e) => { row.start_time = e.target.value.trim(); };
    div.querySelector('.sr-end').onchange = (e) => { row.end_time = e.target.value.trim(); };
    div.querySelector('.sr-place').oninput = (e) => { row.place_label = e.target.value.trim(); };
    div.querySelector('.sr-title').oninput = (e) => { row.title = e.target.value; };
    div.querySelector('.sr-loc').oninput = (e) => { row.location = e.target.value.trim(); };
    div.querySelector('.sr-sub').oninput = (e) => { row.subtitle = e.target.value.trim(); };
    div.querySelector('.sr-del').onclick = () => {
      photoState.scannedRows.splice(idx, 1);
      renderScannedReviewRows();
    };
    wrap.appendChild(div);
  });
}

async function scanSinglePhotoQueueItem(item, onProg) {
  const apiKey = document.getElementById('geminiApiKeyInput').value.trim();
  if (apiKey) localStorage.setItem('lnv_gemini_api_key', apiKey);
  const periodPreset = document.getElementById('photoPeriodPreset').value;
  const nameFilter = document.getElementById('photoNameFilter').value.trim();
  const effInput = document.getElementById('photoEffectiveDate');
  const fallbackYear = effInput.value ? Number(effInput.value.slice(0, 4)) : new Date().getFullYear();

  const croppedCanvas = getFullResCroppedCanvasForItem(item);
  const scanOpts = { periodPreset, nameFilter, fallbackYear };

  let extracted = [];
  if (apiKey) {
    extracted = await window.ImageScheduleScanner.scanWithGeminiVision(croppedCanvas, apiKey, item.groupType, onProg, scanOpts);
  } else {
    extracted = await window.ImageScheduleScanner.scanWithLocalVietnameseOCR(croppedCanvas, item.groupType, onProg, scanOpts);
  }

  // Nếu trên ảnh có ghi rõ ngày áp dụng ("Có tác dụng 14/12/26", "T2 15/12"...), tự cập nhật ô Ngày áp dụng!
  let anchorForThisPhoto = effInput.value || todayISO();
  const banner = document.getElementById('detectedDateBanner');
  if (extracted.detectedAnchorDate) {
    anchorForThisPhoto = extracted.detectedAnchorDate;
    effInput.value = extracted.rawDetectedDate || extracted.detectedAnchorDate;
    banner.style.display = 'block';
    banner.textContent = `✨ Đã phát hiện ngày trên ảnh (${formatVNDateShort(effInput.value)}) — Tự động gắn từng Thứ vào đúng Ngày/Tháng!`;
  }

  const resolvedPlace = (item.placeLabel || '').trim() || getDefaultPlaceLabelForGroup(item.groupType);
  item.scannedCount = extracted.length;

  // Thay thế kết quả cũ của riêng bức ảnh này (giữ nguyên kết quả đã quét của các bức ảnh nơi khác!)
  photoState.scannedRows = photoState.scannedRows.filter((r) => r.source_photo_id !== item.id);

  const mappedRows = extracted.map((it) => {
    const hasExp = Boolean(it.exact_date);
    const tDate = hasExp ? it.exact_date : computeDateForWeekdayFromAnchor(anchorForThisPhoto, it.weekday);
    return {
      source_photo_id: item.id,
      weekday: Number(it.weekday ?? 0),
      task_date: tDate,
      hasExplicitDate: hasExp,
      group_type: item.groupType,
      place_label: resolvedPlace,
      period_label: it.period_label || '',
      start_time: it.start_time || '07:00',
      end_time: it.end_time || '',
      title: it.title || '',
      location: it.location || '',
      subtitle: it.subtitle || '',
    };
  });

  photoState.scannedRows.push(...mappedRows);
  photoState.scannedRows.sort((a, b) => (a.task_date + a.start_time).localeCompare(b.task_date + b.start_time));
  return mappedRows.length;
}

function loadImageFileAsQueueItem(file, indexHint) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const lower = (file.name || '').toLowerCase();
      let guessedGroup = indexHint === 0 && photoState.queue.length === 0
        ? document.getElementById('photoTargetGroup').value
        : 'secondary';
      if (/them|trung[-_\s]?tam|center|toi/.test(lower)) guessedGroup = 'secondary';
      else if (/truong|tkb|school|chinh/.test(lower) && photoState.queue.length === 0) guessedGroup = 'primary';
      else if (photoState.queue.length >= 2) guessedGroup = 'secondary';

      const cleanBaseName = (file.name || '')
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();

      const defaultPlace = photoState.queue.length === 0 && indexHint === 0
        ? (document.getElementById('photoPlaceLabel').value.trim() || getDefaultPlaceLabelForGroup(guessedGroup))
        : (cleanBaseName.length >= 3 && cleanBaseName.length <= 28 ? cleanBaseName : `${getDefaultPlaceLabelForGroup(guessedGroup)} #${photoState.queue.length + 1}`);

      resolve({
        id: photoState.nextPhotoId++,
        fileName: file.name,
        thumbUrl: url,
        img,
        rotation: 0,
        crop: { x: 0.02, y: 0.02, w: 0.96, h: 0.96 },
        groupType: guessedGroup,
        placeLabel: defaultPlace,
        scannedCount: null,
      });
    };
    img.onerror = () => resolve(null);
    img.src = url;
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

  document.getElementById('photoInput').onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const firstNewIdx = photoState.queue.length;
    for (let i = 0; i < files.length; i++) {
      const qItem = await loadImageFileAsQueueItem(files[i], i);
      if (qItem) photoState.queue.push(qItem);
    }
    e.target.value = '';
    if (photoState.queue.length > 0) {
      selectActivePhotoInQueue(Math.min(firstNewIdx, photoState.queue.length - 1));
      if (files.length > 1) {
        showToast(`📸 Đã tải ${files.length} ảnh TKB! Bạn có thể bấm "Quét Gộp Tất Cả" hoặc cắt từng ảnh.`);
      }
    }
  };

  document.getElementById('photoTargetGroup').onchange = (e) => {
    const item = getActivePhotoItem();
    const gt = e.target.value;
    const placeInp = document.getElementById('photoPlaceLabel');
    placeInp.placeholder = `VD: ${getDefaultPlaceLabelForGroup(gt)}`;
    if (item) {
      item.groupType = gt;
      for (const r of photoState.scannedRows) {
        if (r.source_photo_id === item.id) r.group_type = gt;
      }
      renderPhotoQueueStrip();
      renderScannedReviewRows();
    }
  };

  document.getElementById('photoPlaceLabel').oninput = (e) => {
    const item = getActivePhotoItem();
    if (item) {
      item.placeLabel = e.target.value;
      const resolved = item.placeLabel.trim() || getDefaultPlaceLabelForGroup(item.groupType);
      for (const r of photoState.scannedRows) {
        if (r.source_photo_id === item.id) r.place_label = resolved;
      }
      renderPhotoQueueStrip();
    }
  };

  // Khi người dùng đổi Ngày/Tuần bắt đầu áp dụng -> Tự động dời tất cả các dòng theo Thứ về đúng tuần mới!
  document.getElementById('photoEffectiveDate').onchange = (e) => {
    const anchorVal = e.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorVal)) return;
    for (const r of photoState.scannedRows) {
      if (!r.hasExplicitDate) {
        r.task_date = computeDateForWeekdayFromAnchor(anchorVal, r.weekday);
      }
    }
    renderScannedReviewRows();
  };

  document.getElementById('btnRotatePhoto').onclick = () => {
    const item = getActivePhotoItem();
    if (!item) return;
    item.rotation = (item.rotation + 90) % 360;
    drawRotatedSourceToCanvas(item.img, item.rotation, previewCanvas, 920);
    item.crop = { x: 0.02, y: 0.02, w: 0.96, h: 0.96 };
    updateCropOverlayDOM();
  };

  document.getElementById('btnFullCropPhoto').onclick = () => {
    const item = getActivePhotoItem();
    if (!item) return;
    item.crop = { x: 0.01, y: 0.01, w: 0.98, h: 0.98 };
    updateCropOverlayDOM();
  };

  // Kéo thả khung cắt bằng ngón tay trên điện thoại hoặc chuột trên máy tính
  let dragMode = null;
  let startPt = null;
  let startCrop = null;

  const overlay = document.getElementById('cropRectOverlay');
  overlay.addEventListener('pointerdown', (e) => {
    const item = getActivePhotoItem();
    if (!item) return;
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    const rect = stage.getBoundingClientRect();
    dragMode = e.target.dataset.dir || 'move';
    startPt = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    startCrop = { ...item.crop };
  });

  overlay.addEventListener('pointermove', (e) => {
    const item = getActivePhotoItem();
    if (!dragMode || !item) return;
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
    item.crop = { x, y, w, h };
    updateCropOverlayDOM();
  });

  const endDrag = () => { dragMode = null; };
  overlay.addEventListener('pointerup', endDrag);
  overlay.addEventListener('pointercancel', endDrag);

  const runScanBatch = async (itemsToScan) => {
    if (!itemsToScan.length) {
      showToast('Vui lòng chọn ít nhất 1 ảnh Thời khóa biểu trước!');
      return;
    }
    const progWrap = document.getElementById('scanProgressWrap');
    const progText = document.getElementById('scanProgressText');
    const progFill = document.getElementById('scanProgressFill');
    progWrap.style.display = 'block';
    progFill.style.width = '5%';

    try {
      let totalFound = 0;
      for (let i = 0; i < itemsToScan.length; i++) {
        const it = itemsToScan[i];
        const prefix = itemsToScan.length > 1 ? `[Ảnh ${i + 1}/${itemsToScan.length} - ${it.placeLabel}] ` : '';
        const count = await scanSinglePhotoQueueItem(it, (pct, msg) => {
          const overallPct = Math.round(((i + pct / 100) / itemsToScan.length) * 100);
          progFill.style.width = `${overallPct}%`;
          progText.textContent = `${prefix}${msg}`;
        });
        totalFound += count;
      }

      progFill.style.width = '100%';
      progText.textContent = `Hoàn tất! Đang tổng hợp ${photoState.scannedRows.length} mục lịch...`;

      if (photoState.scannedRows.length === 0) {
        const active = getActivePhotoItem();
        const anchorIso = document.getElementById('photoEffectiveDate').value || todayISO();
        photoState.scannedRows.push({
          source_photo_id: active ? active.id : 0,
          weekday: 0,
          task_date: computeDateForWeekdayFromAnchor(anchorIso, 0),
          hasExplicitDate: false,
          group_type: active ? active.groupType : 'primary',
          place_label: active ? active.placeLabel : getDefaultPlaceLabelForGroup('primary'),
          period_label: 'Tiết 1',
          start_time: '07:00',
          end_time: '07:45',
          title: '',
        });
        showToast('Ảnh hơi mờ hoặc chưa khoanh sát bảng — bạn có thể khoanh lại hoặc điền trực tiếp bên dưới.');
      } else if (itemsToScan.length > 1) {
        showToast(`✨ Đã đọc gộp ${totalFound} mục từ ${itemsToScan.length} ảnh TKB các nơi!`);
      }

      document.getElementById('scannedReviewSection').style.display = 'block';
      renderPhotoQueueStrip();
      renderScannedReviewRows();
    } catch (err) {
      showToast(`❌ Lỗi quét ảnh: ${err.message}`);
    } finally {
      setTimeout(() => { progWrap.style.display = 'none'; }, 1100);
    }
  };

  document.getElementById('btnRunPhotoScan').onclick = () => {
    const active = getActivePhotoItem();
    runScanBatch(active ? [active] : []);
  };

  document.getElementById('btnRunAllPhotosScan').onclick = () => {
    runScanBatch([...photoState.queue]);
  };

  document.getElementById('btnAddScannedRow').onclick = () => {
    const active = getActivePhotoItem();
    const gt = active ? active.groupType : document.getElementById('photoTargetGroup').value;
    const place = active ? active.placeLabel : (document.getElementById('photoPlaceLabel').value.trim() || getDefaultPlaceLabelForGroup(gt));
    const anchorIso = document.getElementById('photoEffectiveDate').value || todayISO();
    photoState.scannedRows.push({
      source_photo_id: active ? active.id : 0,
      weekday: 0,
      task_date: computeDateForWeekdayFromAnchor(anchorIso, 0),
      hasExplicitDate: false,
      group_type: gt,
      place_label: place,
      period_label: '',
      start_time: gt === 'secondary' ? '17:45' : '07:00',
      end_time: gt === 'secondary' ? '19:15' : '07:45',
      title: '',
    });
    renderScannedReviewRows();
  };

  document.getElementById('btnClearScannedRows').onclick = () => {
    photoState.scannedRows = [];
    photoState.queue.forEach((q) => { q.scannedCount = null; });
    document.getElementById('scannedReviewSection').style.display = 'none';
    document.getElementById('detectedDateBanner').style.display = 'none';
    renderPhotoQueueStrip();
  };

  document.getElementById('btnSaveScannedSchedule').onclick = () => {
    const saveMode = document.getElementById('scannedSaveMode').value;
    const effectiveFrom = document.getElementById('photoEffectiveDate').value || todayISO();
    const res = window.LocalEngine.applyScannedScheduleSmart(photoState.scannedRows, {
      saveMode,
      effectiveFrom,
    });
    if (res.added === 0) {
      showToast('Chưa có dòng lịch mới nào có nội dung để lưu (hoặc lịch đã tồn tại)!');
      return;
    }
    const placesCount = new Set(photoState.scannedRows.filter((r) => r.title.trim()).map((r) => r.place_label)).size || 1;
    modal.classList.remove('open');
    showToast(`🎉 Đã thêm ${res.added} mục lịch (${placesCount} nơi) vào đúng ngày tháng!`);
    switchView('view-today');
    loadDay(res.earliestDate || state.selectedDate, true);
  };
}

async function runForegroundReminderTick() {
  const dueList = window.LocalEngine.checkDueRemindersForeground();
  for (const r of dueList) {
    showToast(r.title, 7000);
    // Trên App gốc, thông báo đã được lập lịch sẵn trên màn hình khóa -> không bắn thêm bản trùng
    if (!window.NativeBridge.isNativeApp()) {
      await window.NativeBridge.fireImmediateNotification(r.title, r.body, r.speech, state.swRegistration);
    }
    if (state.bootstrap?.settings?.auto_speak !== '0' && r.speech) {
      speakText(r.speech);
    }
  }
}

// ==================== KHỞI TẠO BẢN BETA ====================
document.addEventListener('DOMContentLoaded', async () => {
  initTactileButtons();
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
    document.getElementById('obFileNameLabel').textContent = f
      ? `✅ Đã chọn: ${f.name}`
      : 'Chạm để nạp tệp Backup (nếu có)';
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

  document.getElementById('importFileInput').addEventListener('change', (ev) => {
    const f = ev.target.files && ev.target.files[0];
    document.getElementById('importFileNameLabel').textContent = f
      ? `✅ Đã chọn: ${f.name}`
      : 'Chạm để chọn tệp .json hoặc .xlsx';
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get('autovoice') === '1') {
    const txt = params.get('speech') || state.bootstrap?.day?.morning_speech;
    if (txt) setTimeout(() => speakText(txt), 600);
  }

  // Trình duyệt chưa cho đọc to khi chưa chạm vào trang: báo người dùng chạm 1 lần để nghe
  window.addEventListener('lnv-speech-blocked', () => {
    showToast('🔊 Chạm vào màn hình để nghe lời nhắc', 8000);
  });

  // Mở app (hoặc quay lại app) là kiểm tra nhắc ngay, không phải chờ 20 giây
  setTimeout(runForegroundReminderTick, 1500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') runForegroundReminderTick();
  });

  // Tắt nhắc trước giờ thì khóa ô số phút cho rõ ràng
  const advToggle = document.getElementById('setAdvanceEnabled');
  if (advToggle) {
    advToggle.addEventListener('change', () => {
      document.getElementById('setAdvanceMin').disabled = !advToggle.checked;
    });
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
    const obFile = fileInput.files && fileInput.files[0];
    if (obFile && !/\.json$/i.test(obFile.name) && window.ScheduleImport) {
      // TKB (Excel, Word, PDF, ảnh...) => mở màn hình xem trước để kiểm tra trước khi lưu
      fileInput.value = '';
      document.getElementById('onboardingModal').classList.remove('open');
      loadDay(state.selectedDate, true);
      window.ScheduleImport.openWithFile(obFile);
      return;
    }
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

  document.getElementById('modeBtnDate').onclick = () => setAddModalMode('date');
  document.getElementById('modeBtnWeekly').onclick = () => setAddModalMode('weekly');

  document.getElementById('addEntryForm').onsubmit = (e) => {
    e.preventDefault();
    const mode = document.getElementById('entryMode').value;
    const gtype = document.getElementById('entryGroupType').value;
    const title = document.getElementById('entryTitle').value.trim();
    const editId = document.getElementById('entryEditId').value;

    if (editId) {
      const val = (elId) => document.getElementById(elId).value.trim();
      let ok;
      let goDate = state.selectedDate;
      if (mode === 'weekly') {
        ok = window.LocalEngine.updateWeeklyItem(editId, {
          weekday: Number(val('entryWeekday')),
          group_type: gtype,
          period_label: val('entryPeriod'),
          start_time: val('entryStart'),
          end_time: val('entryEnd'),
          title,
          location: val('entryLocation'),
          subtitle: cleanMultiline(val('entryNotes')),
        });
      } else {
        goDate = val('entryDate') || todayISO();
        ok = window.LocalEngine.updateCustomTask(editId, {
          title,
          task_date: goDate,
          category: gtype,
          period_label: val('entryPeriod'),
          start_time: val('entryStart'),
          end_time: val('entryEnd'),
          location: val('entryLocation'),
          notes: cleanMultiline(val('entryNotes')),
          remind_1day: document.getElementById('entryRemind1Day').checked,
          remind_30m: document.getElementById('entryRemind30m').checked,
        });
      }
      addModal.classList.remove('open');
      setAddModalEditing(false);
      showToast(ok
        ? (mode === 'weekly' ? '✅ Đã lưu thay đổi (áp dụng cho mọi tuần).' : '✅ Đã lưu thay đổi lịch.')
        : 'Không tìm thấy mục lịch này, có thể đã bị xóa.');
      loadDay(goDate, true);
      return;
    }

    if (mode === 'weekly') {
      window.LocalEngine.addWeeklyItem({
        weekday: Number(document.getElementById('entryWeekday').value),
        group_type: gtype,
        period_label: document.getElementById('entryPeriod').value.trim(),
        start_time: document.getElementById('entryStart').value,
        end_time: document.getElementById('entryEnd').value,
        title,
        location: document.getElementById('entryLocation').value.trim(),
        subtitle: cleanMultiline(document.getElementById('entryNotes').value),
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
        period_label: document.getElementById('entryPeriod').value.trim(),
        start_time: document.getElementById('entryStart').value,
        end_time: document.getElementById('entryEnd').value,
        location: document.getElementById('entryLocation').value.trim(),
        notes: cleanMultiline(document.getElementById('entryNotes').value),
        remind_1day: document.getElementById('entryRemind1Day').checked,
        remind_30m: document.getElementById('entryRemind30m').checked,
      });
      addModal.classList.remove('open');
      document.getElementById('entryTitle').value = '';
      showToast('✅ Đã lưu lịch mới! Điện thoại sẽ tự nhắc trước 1 ngày & trước giờ.');
      loadDay(tDate, true);
    }
  };

  // Khôi phục từ File Backup (.json) hoặc Cập nhật File Excel (.xlsx) Offline
  document.getElementById('importScheduleForm').onsubmit = async (e) => {
    e.preventDefault();
    const fInput = document.getElementById('importFileInput');
    if (!fInput.files || !fInput.files.length) return;
    const chosen = fInput.files[0];
    if (!/\.json$/i.test(chosen.name) && window.ScheduleImport) {
      // Tệp lịch (không phải bản sao lưu .json) => xem trước & sửa trước khi lưu
      const modeSel = document.getElementById('importModeSelect').value;
      document.getElementById('tkbSaveMode').value = modeSel === 'append' ? 'weekly_append' : 'weekly_replace_all';
      fInput.value = '';
      document.getElementById('importFileNameLabel').textContent = 'Chạm để chọn tệp .json hoặc .xlsx';
      window.ScheduleImport.openWithFile(chosen);
      return;
    }
    try {
      const mode = document.getElementById('importModeSelect').value;
      const res = await window.LocalEngine.importScheduleFileOffline(fInput.files[0], mode);
      const whoMsg = res.restored_profile ? ` cho ${res.restored_profile}` : '';
      showToast(`✅ Đã khôi phục${whoMsg}: ${res.weekly_imported} mục lịch tuần, ${res.tasks_imported} công việc!`);
      fInput.value = '';
      document.getElementById('importFileNameLabel').textContent = 'Chạm để chọn tệp .json hoặc .xlsx';
      switchView('view-today');
      loadDay(state.selectedDate, true);
    } catch (err) {
      showToast(`❌ Không đọc được file: ${err.message}`);
    }
  };

  // Sao lưu trọn gói ra file Backup (.json)
  document.getElementById('btnExportPickAll').onclick = () => {
    exportPickState.unchecked.clear();
    renderExportPicker();
  };

  document.getElementById('btnExportFullBackupJson').onclick = async () => {
    const keys = getExportPickKeys();
    if (keys && !keys.length) { showToast('Bạn chưa chọn TKB nào để xuất.'); return; }
    await window.LocalEngine.exportFullBackupJson(keys);
    showToast(keys ? `💾 Đã tải file Backup (${keys.length} TKB đã chọn)!` : '💾 Đã tải xuống file Backup trọn gói (.json)!');
  };

  // Xuất File Excel hiện tại Offline
  document.getElementById('btnExportCurrentXlsx').onclick = async () => {
    const keys = getExportPickKeys();
    if (keys && !keys.length) { showToast('Bạn chưa chọn TKB nào để xuất.'); return; }
    await window.LocalEngine.exportCurrentScheduleXlsx(keys);
    showToast(keys ? `📥 Đã xuất Excel (${keys.length} TKB đã chọn)!` : '📥 Đã xuất file Excel cập nhật lịch!');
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
    showToast(window.NativeBridge.isIOSDevice()
      ? '📅 Chọn "Lịch" (hoặc Lưu vào Tệp rồi mở tệp) và bấm "Thêm tất cả".'
      : '📅 Đã tạo tệp lịch (.ics). Mở tệp để thêm vào Lịch điện thoại.');
  };
  renderBackgroundNotifyGuide();

  // Lưu cài đặt trên máy
  document.getElementById('settingsForm').onsubmit = (e) => {
    e.preventDefault();
    window.LocalEngine.updateSettings({
      primary_group_title: document.getElementById('setPrimaryTitle').value.trim(),
      secondary_group_title: document.getElementById('setSecondaryTitle').value.trim(),
      morning_time: document.getElementById('setMorningTime').value,
      advance_minutes: document.getElementById('setAdvanceMin').value || '60',
      advance_enabled: document.getElementById('setAdvanceEnabled').checked ? '1' : '0',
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
