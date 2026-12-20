/* ==========================================================================
   LOCAL-ENGINE.JS — ENGINE LƯU TRỮ & LẬP LỊCH ĐỘC LẬP 100% OFFLINE TRÊN ĐIỆN THOẠI
   - Hoạt động hoàn toàn không cần Server khi đóng gói APK / AAB (CH Play) & IPA (App Store)
   - Đọc / Xuất file cập nhật lịch Excel (.xlsx) & JSON trực tiếp trên thiết bị (SheetJS)
   - Xuất lịch chuẩn iCalendar (.ics) trực tiếp trên điện thoại
   ========================================================================== */

(function (global) {
  const STORAGE_KEY = 'lnv_clean_store_v2';

  const WEEKDAY_NAMES_VI = {
    0: 'Thứ Hai',
    1: 'Thứ Ba',
    2: 'Thứ Tư',
    3: 'Thứ Năm',
    4: 'Thứ Sáu',
    5: 'Thứ Bảy',
    6: 'Chủ Nhật',
  };

  function createDefaultStore() {
    const randCode = Math.floor(1000 + Math.random() * 9000);
    return {
      nextWeeklyId: 1,
      nextTaskId: 1,
      settings: {
        onboarded: '0',
        display_name: '',
        occupation: '',
        age: '',
        primary_group_title: 'Công Việc Chính / Ban Ngày',
        secondary_group_title: 'Ca Chiều Tối / Trung Tâm',
        show_school_week: '0',
        morning_time: '06:00',
        advance_minutes: '60',
        advance_enabled: '1',
        reminder_v2: '1',
        prev_day_time: '20:00',
        voice_name: 'vi-VN-HoaiMyNeural',
        auto_speak: '1',
        ntfy_topic: `lich-nhac-viec-${randCode}`,
        week_offset: '0',
      },
      weekly: [],
      tasks: [],
      firedKeys: {},
    };
  }

  let store = loadStore();

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const def = createDefaultStore();
        const oldSettings = parsed.settings || {};
        const settings = { ...def.settings, ...oldSettings };
        // Nâng cấp 1 lần: mặc định cũ "nhắc trước 30 phút" -> "nhắc trước 1 tiếng"
        if (oldSettings.reminder_v2 !== '1') {
          if (!oldSettings.advance_minutes || String(oldSettings.advance_minutes) === '30') settings.advance_minutes = '60';
          settings.reminder_v2 = '1';
        }
        return {
          ...def,
          ...parsed,
          settings,
          weekly: Array.isArray(parsed.weekly) ? parsed.weekly : [],
          tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
          firedKeys: parsed.firedKeys || {},
        };
      }
    } catch (_) {}
    return createDefaultStore();
  }

  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (e) {
      console.warn('[LocalEngine] Save error:', e);
    }
    if (global.NativeBridge) {
      global.NativeBridge.syncNativeScheduledNotifications(buildDayBundle, store.settings, store.tasks);
    }
  }

  // ===== Chọn TKB để xuất: mỗi "nguồn" là một nơi / khối lịch (theo nhãn nhóm) =====
  function defaultLabelForGroup(gtype) {
    if (gtype === 'secondary') return store.settings.secondary_group_title || 'Trung tâm / Dạy thêm';
    if (gtype === 'personal') return 'Cơ sở khác / Cá nhân';
    return store.settings.primary_group_title || 'Trường / Công việc chính';
  }

  function normalizeGroupType(g) {
    if (g === 'school') return 'primary';
    if (g === 'center') return 'secondary';
    return g || 'primary';
  }

  function sourceKeyOf(gtype, label) {
    const g = normalizeGroupType(gtype);
    return `${g}::${label || defaultLabelForGroup(g)}`;
  }

  function listScheduleSources() {
    const map = new Map();
    const bump = (gtype, label, field) => {
      const g = normalizeGroupType(gtype);
      const key = sourceKeyOf(g, label);
      if (!map.has(key)) map.set(key, { key, group_type: g, label: label || defaultLabelForGroup(g), weekly_count: 0, task_count: 0 });
      map.get(key)[field]++;
    };
    store.weekly.forEach((w) => bump(w.group_type, w.group_label, 'weekly_count'));
    store.tasks.forEach((t) => bump(t.category, t.group_label, 'task_count'));
    const order = { primary: 0, secondary: 1, personal: 2 };
    return [...map.values()].sort((a, b) => (order[a.group_type] ?? 3) - (order[b.group_type] ?? 3) || a.label.localeCompare(b.label, 'vi'));
  }

  // keys: mảng key từ listScheduleSources(); null/undefined = xuất tất cả
  function pickScheduleData(keys) {
    if (!Array.isArray(keys)) return { weekly: store.weekly, tasks: store.tasks, partial: false };
    const set = new Set(keys);
    return {
      weekly: store.weekly.filter((w) => set.has(sourceKeyOf(w.group_type, w.group_label))),
      tasks: store.tasks.filter((t) => set.has(sourceKeyOf(t.category, t.group_label))),
      partial: true,
    };
  }

  function exportNameSuffix(keys) {
    if (!Array.isArray(keys)) return '';
    const labels = listScheduleSources().filter((x) => keys.includes(x.key)).map((x) => x.label);
    if (labels.length !== 1) return labels.length ? `_${labels.length}_TKB` : '';
    const slug = labels[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
    return slug ? `_${slug}` : '';
  }

  /**
   * Xuất bản Sao lưu trọn gói (.json Backup) gồm cả Hồ sơ, Cài đặt, Lịch tuần & Việc đặt trước
   */
  async function exportFullBackupJson(keys) {
    const disp = store.settings.display_name || 'Ca_Nhan';
    const picked = pickScheduleData(keys);
    const payload = {
      backup_version: '1.0',
      exported_at: new Date().toISOString(),
      profile_and_settings: { ...store.settings },
      weekly: picked.weekly,
      tasks: picked.tasks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const cleanName = disp.replace(/\s+/g, '_');
    const todayStr = formatISODate(new Date());
    await global.NativeBridge.exportFile(`Backup_Lich_Nhac_Viec_${cleanName}${exportNameSuffix(keys)}_${todayStr}.json`, blob);
  }

  function jsDateToWeekdayMonday0(dt) {
    const d = dt.getDay(); // 0 = Sun .. 6 = Sat
    return d === 0 ? 6 : d - 1;
  }

  function parseISODate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function formatISODate(dt) {
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function getSchoolWeek(isoDate, weekOffset = 0) {
    const target = parseISODate(isoDate);
    const wday = jsDateToWeekdayMonday0(target);
    const targetMonday = new Date(target.getFullYear(), target.getMonth(), target.getDate() - wday);
    const anchorMonday = new Date(2026, 11, 14); // 2026-12-14 = Tuần 15
    const diffDays = Math.round((targetMonday - anchorMonday) / 86400000);
    const deltaWeeks = Math.floor(diffDays / 7);
    const w = 15 + deltaWeeks + Number(weekOffset || 0);
    return Math.max(1, Math.min(35, w));
  }

  // Lời chào ngắn gọn: "Xin chào bạn [tên]!" (gọi bằng tên riêng, chữ cuối của họ tên) hoặc "Xin chào bạn!"
  function buildShortGreeting(settings) {
    const parts = String(settings.display_name || '').trim().split(/\s+/).filter(Boolean);
    const given = parts.length ? parts[parts.length - 1] : '';
    return given ? `Xin chào bạn ${given}!` : 'Xin chào bạn!';
  }

  /** 60 -> "1 tiếng", 90 -> "1 tiếng 30 phút", 45 -> "45 phút" */
  function formatLeadTime(mins) {
    const m = Math.max(0, Math.round(Number(mins) || 0));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return `${h} tiếng ${r} phút`;
    if (h) return `${h} tiếng`;
    return `${r} phút`;
  }

  /** "07:30" -> "7 giờ 30", "14:00" -> "14 giờ" (để đọc to cho tự nhiên) */
  function timeToSpeech(hhmm) {
    const [h, m] = String(hhmm || '').split(':').map(Number);
    if (Number.isNaN(h)) return hhmm || '';
    return m ? `${h} giờ ${m}` : `${h} giờ`;
  }

  function getAdvanceMinutes(settings) {
    const n = Number((settings || store.settings).advance_minutes);
    return Number.isFinite(n) && n > 0 ? n : 60;
  }

  function hhmmToMins(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return 0;
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function computeTransitionGap(primaryEvents, secondaryEvents) {
    if (!primaryEvents.length || !secondaryEvents.length) return null;
    let lastPrimary = primaryEvents[0];
    for (const e of primaryEvents) {
      if (hhmmToMins(e.end || e.start) > hhmmToMins(lastPrimary.end || lastPrimary.start)) {
        lastPrimary = e;
      }
    }
    let firstSecondary = secondaryEvents[0];
    for (const e of secondaryEvents) {
      if (hhmmToMins(e.start) < hhmmToMins(firstSecondary.start)) {
        firstSecondary = e;
      }
    }
    const endStr = lastPrimary.end || lastPrimary.start;
    const startStr = firstSecondary.start;
    const diff = hhmmToMins(startStr) - hhmmToMins(endStr);

    if (diff > 0) {
      const hrs = Math.floor(diff / 60);
      const mins = diff % 60;
      const dur = hrs > 0 && mins > 0 ? `${hrs} giờ ${mins} phút` : (hrs > 0 ? `${hrs} giờ` : `${mins} phút`);
      return {
        minutes: diff,
        from_time: endStr,
        to_time: startStr,
        status: 'ok',
        label: `Khoảng nghỉ & di chuyển sang Trung tâm / Ca phụ: ${dur} (${endStr} → ${startStr})`,
      };
    }
    if (diff === 0) {
      return {
        minutes: 0,
        from_time: endStr,
        to_time: startStr,
        status: 'tight',
        label: `Chuyển ca sát giờ (${endStr} → ${startStr}) — Lưu ý chuẩn bị di chuyển sớm`,
      };
    }
    return {
      minutes: diff,
      from_time: endStr,
      to_time: startStr,
      status: 'overlap',
      label: `Lưu ý trùng khung giờ giữa hai khối lịch (${endStr} và ${startStr})`,
    };
  }

  function buildDayBundle(isoDate) {
    const dt = parseISODate(isoDate);
    const wday = jsDateToWeekdayMonday0(dt);
    const wname = WEEKDAY_NAMES_VI[wday];
    const weekOffset = Number(store.settings.week_offset || 0);
    const schoolWeek = getSchoolWeek(isoDate, weekOffset);
    const insp = global.LunarWisdom.getDailyInspiration(isoDate);

    const events = [];

    // 1. Lịch cố định hằng tuần (hỗ trợ khoảng ngày hiệu lực effective_from -> effective_to cho TKB từng đợt)
    for (const w of store.weekly) {
      if (Number(w.weekday) !== wday) continue;
      if (w.effective_from && isoDate < w.effective_from) continue;
      if (w.effective_to && isoDate > w.effective_to) continue;
      let sub = w.subtitle || '';
      if (w.ppct_grade && w.ppct_order) {
        const ppctTxt = global.LunarWisdom.getPPCTTitle(w.ppct_grade, schoolWeek, w.ppct_order);
        sub = sub ? `${ppctTxt} • ${sub}` : ppctTxt;
      }
      const gtype = w.group_type || 'primary';
      const defaultGrpLabel = gtype === 'secondary'
        ? store.settings.secondary_group_title
        : (gtype === 'personal' ? 'Lịch Cơ Sở Khác / Cá Nhân' : store.settings.primary_group_title);
      events.push({
        id: `wk_${w.id}_${isoDate}`,
        weekly_id: w.id,
        kind: 'weekly',
        group_type: gtype,
        group_label: w.group_label || defaultGrpLabel,
        period_label: w.period_label || 'Lịch tuần',
        start: w.start_time,
        end: w.end_time || '',
        title: w.title,
        location: w.location || '',
        subtitle: sub,
        remind_30m: w.remind_30m !== false,
        completed: false,
      });
    }

    // 2. Công việc & Lịch TKB gắn theo ngày tháng cụ thể
    for (const t of store.tasks) {
      if (t.task_date !== isoDate) continue;
      let cat = t.category || 'primary';
      if (cat === 'school') cat = 'primary';
      if (cat === 'center') cat = 'secondary';
      const defaultTaskGrp = cat === 'secondary'
        ? store.settings.secondary_group_title
        : (cat === 'personal' ? 'Việc Đặt Lịch Trước / Cá Nhân' : store.settings.primary_group_title);
      events.push({
        id: `task_${t.id}`,
        task_id: t.id,
        kind: 'custom',
        group_type: cat,
        group_label: t.group_label || defaultTaskGrp,
        period_label: t.period_label || 'Theo ngày',
        start: t.start_time,
        end: t.end_time || '',
        title: t.title,
        location: t.location || '',
        subtitle: t.notes || (t.remind_1day ? 'Nhắc trước 1 ngày & trước giờ' : ''),
        remind_1day: Boolean(t.remind_1day),
        remind_30m: Boolean(t.remind_30m),
        completed: Boolean(t.completed),
      });
    }

    events.sort((a, b) => a.start.localeCompare(b.start));

    const primary = events.filter((e) => e.group_type === 'primary');
    const secondary = events.filter((e) => e.group_type === 'secondary');
    const personal = events.filter((e) => e.group_type !== 'primary' && e.group_type !== 'secondary');
    const transition_gap = computeTransitionGap(primary, secondary);
    const short_greeting = buildShortGreeting(store.settings);

    const ddStr = String(dt.getDate()).padStart(2, '0');
    const mmStr = String(dt.getMonth() + 1).padStart(2, '0');
    const lDay = String(insp.lunar.day).padStart(2, '0');
    const lMon = String(insp.lunar.month).padStart(2, '0');

    // Màn hình khóa điện thoại: Tách dòng rõ ràng giữa Lịch Trường và Lịch Trung tâm
    const notifBlocks = [
      `📅 ${wname} ${ddStr}/${mmStr}/${dt.getFullYear()} (${lDay}/${lMon} ÂL)${store.settings.show_school_week === '1' ? ' • Tuần ' + schoolWeek : ''}`,
    ];
    if (primary.length) {
      const pPlaces = [...new Set(primary.map((e) => e.group_label).filter(Boolean))];
      const pHead = pPlaces.join(' & ') || store.settings.primary_group_title;
      const lines = [`🏫 ${pHead} (${primary.length}):`];
      primary.forEach((e) => {
        const pTag = e.period_label && !['Lịch tuần', 'Theo ngày'].includes(e.period_label) ? `${e.period_label}: ` : '';
        const placePrefix = pPlaces.length > 1 && e.group_label ? `[${e.group_label}] ` : '';
        lines.push(`• ${e.start} ${placePrefix}${pTag}${e.title}`);
      });
      notifBlocks.push(lines.join('\n'));
    }
    if (secondary.length) {
      const sPlaces = [...new Set(secondary.map((e) => e.group_label).filter(Boolean))];
      const sHead = sPlaces.join(' & ') || store.settings.secondary_group_title;
      const lines = [`📐 ${sHead} (${secondary.length}):`];
      secondary.forEach((e) => {
        const rng = e.end ? `${e.start}-${e.end}` : e.start;
        const placePrefix = sPlaces.length > 1 && e.group_label ? `[${e.group_label}] ` : '';
        lines.push(`• ${rng}: ${placePrefix}${e.title}`);
      });
      notifBlocks.push(lines.join('\n'));
    }
    if (personal.length) {
      const lines = [`📌 Việc riêng (${personal.length}):`];
      personal.forEach((e) => lines.push(`• ${e.start}: ${e.title}`));
      notifBlocks.push(lines.join('\n'));
    }
    if (!events.length) {
      notifBlocks.push('🌿 Hôm nay chưa có lịch nhắc nào.');
    }
    const lockscreen_summary = notifBlocks.join('\n\n');

    // Lời đọc giọng nói Tiếng Việt súc tích, đi thẳng vào lời nhắc
    const speechParts = [
      `${short_greeting} ${wname} ngày ${dt.getDate()} tháng ${dt.getMonth() + 1}. ${insp.quote.quote}`,
    ];
    if (!events.length) {
      speechParts.push('Hôm nay chưa có công việc nào trong lịch nhắc.');
    } else {
      const activePrimary = primary.filter((e) => !e.completed);
      if (activePrimary.length) {
        const txt = activePrimary.map((e) => `lúc ${e.start.replace(':', ' giờ ')} ${e.period_label} ${e.title}`).join('; ');
        speechParts.push(`Lịch chính gồm ${activePrimary.length} mục: ${txt}.`);
      }
      if (transition_gap && transition_gap.minutes > 0) {
        speechParts.push(`Nghỉ chuyển ca ${transition_gap.minutes} phút.`);
      }
      const activeSec = secondary.filter((e) => !e.completed);
      if (activeSec.length) {
        const txt = activeSec.map((e) => `lúc ${e.start.replace(':', ' giờ ')} ${e.title}`).join('; ');
        speechParts.push(`Lịch trung tâm chiều tối gồm ${activeSec.length} ca: ${txt}.`);
      }
      const activePer = personal.filter((e) => !e.completed);
      if (activePer.length) {
        const txt = activePer.map((e) => `lúc ${e.start.replace(':', ' giờ ')} ${e.title}`).join('; ');
        speechParts.push(`Việc riêng có: ${txt}.`);
      }
    }

    return {
      date: isoDate,
      weekday: wday,
      weekday_name: wname,
      day: dt.getDate(),
      month: dt.getMonth() + 1,
      year: dt.getFullYear(),
      school_week: schoolWeek,
      short_greeting,
      lunar: insp.lunar,
      quote: insp.quote,
      lucky: insp.lucky,
      events,
      groups: { primary, secondary, personal, transition_gap },
      counts: {
        primary: primary.length,
        secondary: secondary.length,
        personal: personal.length,
        total: events.length,
      },
      lockscreen_summary,
      morning_speech: speechParts.join(' '),
    };
  }

  function getBootstrapData(isoDate) {
    const targetIso = isoDate || formatISODate(new Date());
    const day = buildDayBundle(targetIso);
    const dt = parseISODate(targetIso);
    const wday = jsDateToWeekdayMonday0(dt);
    const monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - wday);
    const todayStr = formatISODate(new Date());

    const week_strip = [];
    const shortLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      const dIso = formatISODate(d);
      const b = buildDayBundle(dIso);
      week_strip.push({
        date: dIso,
        day: d.getDate(),
        month: d.getMonth() + 1,
        lunar_day: b.lunar.day,
        lunar_month: b.lunar.month,
        weekday: i,
        short_label: shortLabels[i],
        is_today: dIso === todayStr,
        primary_count: b.counts.primary,
        secondary_count: b.counts.secondary,
        personal_count: b.counts.personal,
        total_count: b.counts.total,
      });
    }

    const upcoming_tasks = [...store.tasks]
      .filter((t) => t.task_date >= todayStr)
      .sort((a, b) => (a.task_date + a.start_time).localeCompare(b.task_date + b.start_time));

    return {
      settings: { ...store.settings },
      day,
      week_strip,
      upcoming_tasks,
    };
  }

  function getMonthData(year, month) {
    const first = new Date(year, month - 1, 1);
    const wday = jsDateToWeekdayMonday0(first);
    const startGrid = new Date(year, month - 1, 1 - wday);
    const todayStr = formatISODate(new Date());
    const cells = [];

    for (let i = 0; i < 42; i++) {
      const d = new Date(startGrid.getFullYear(), startGrid.getMonth(), startGrid.getDate() + i);
      const iso = formatISODate(d);
      const b = buildDayBundle(iso);
      cells.push({
        date: iso,
        day: d.getDate(),
        month: d.getMonth() + 1,
        in_month: d.getMonth() + 1 === month,
        is_today: iso === todayStr,
        lunar_day: b.lunar.day,
        lunar_month: b.lunar.month,
        school_week: b.school_week,
        counts: b.counts,
      });
    }
    return { year, month, cells };
  }

  // ==================== CRUD THAO TÁC DỮ LIỆU CỤC BỘ ====================
  function saveOnboarding({ display_name, occupation, age }) {
    const isTeacher = /giáo viên|giảng viên|dạy|sư phạm/i.test(occupation || '');
    store.settings.onboarded = '1';
    store.settings.display_name = display_name;
    store.settings.occupation = occupation || 'Tự do';
    store.settings.age = String(age || '');
    store.settings.show_school_week = isTeacher ? '1' : '0';
    store.settings.primary_group_title = isTeacher ? 'Lịch Dạy Ở Trường / Chính Khóa' : 'Công Việc Chính / Ban Ngày';
    store.settings.secondary_group_title = isTeacher ? 'Lịch Dạy Thêm Toán Ở Trung Tâm' : 'Ca Chiều Tối / Công Việc Phụ';
    saveStore();
  }

  function updateSettings(partial) {
    store.settings = { ...store.settings, ...partial };
    saveStore();
  }

  function resetToBlankApp() {
    store = createDefaultStore();
    saveStore();
  }

  function addWeeklyItem(item) {
    const gtype = item.group_type || 'primary';
    const defLabel = gtype === 'secondary' ? store.settings.secondary_group_title : store.settings.primary_group_title;
    store.weekly.push({
      id: store.nextWeeklyId++,
      weekday: Number(item.weekday || 0),
      group_type: gtype,
      group_label: item.group_label || defLabel,
      period_label: item.period_label || '',
      start_time: item.start_time || '07:30',
      end_time: item.end_time || '',
      title: item.title,
      location: item.location || '',
      subtitle: item.subtitle || '',
      ppct_grade: Number(item.ppct_grade || 0),
      ppct_order: Number(item.ppct_order || 0),
      remind_30m: true,
    });
    saveStore();
  }

  function deleteWeeklyItem(id) {
    store.weekly = store.weekly.filter((w) => w.id !== Number(id));
    saveStore();
  }

  function getWeeklyItem(id) {
    const w = store.weekly.find((x) => x.id === Number(id));
    return w ? { ...w } : null;
  }

  function updateWeeklyItem(id, patch) {
    const w = store.weekly.find((x) => x.id === Number(id));
    if (!w) return false;
    const allowed = ['weekday', 'group_type', 'group_label', 'period_label', 'start_time', 'end_time', 'title', 'location', 'subtitle'];
    for (const k of allowed) {
      if (patch[k] !== undefined) w[k] = k === 'weekday' ? Number(patch[k]) : patch[k];
    }
    if (patch.group_type && patch.group_label === undefined) {
      // Đổi khối thì bỏ nhãn cũ để dùng nhãn mặc định của khối mới
      const oldDefaults = [store.settings.primary_group_title, store.settings.secondary_group_title];
      if (!w.group_label || oldDefaults.includes(w.group_label)) w.group_label = '';
    }
    saveStore();
    return true;
  }

  function getCustomTask(id) {
    const t = store.tasks.find((x) => x.id === Number(id));
    return t ? { ...t } : null;
  }

  function updateCustomTask(id, patch) {
    const t = store.tasks.find((x) => x.id === Number(id));
    if (!t) return false;
    const allowed = ['title', 'task_date', 'start_time', 'end_time', 'category', 'group_label', 'period_label', 'location', 'notes', 'remind_1day', 'remind_30m'];
    for (const k of allowed) {
      if (patch[k] !== undefined) t[k] = patch[k];
    }
    if (patch.category && patch.group_label === undefined) {
      const oldDefaults = [store.settings.primary_group_title, store.settings.secondary_group_title];
      if (!t.group_label || oldDefaults.includes(t.group_label)) t.group_label = '';
    }
    saveStore();
    return true;
  }

  function addCustomTask(item) {
    store.tasks.push({
      id: store.nextTaskId++,
      title: item.title,
      task_date: item.task_date || formatISODate(new Date()),
      start_time: item.start_time || '08:00',
      end_time: item.end_time || '',
      category: item.category || 'primary',
      group_label: item.group_label || '',
      period_label: item.period_label || '',
      location: item.location || '',
      notes: item.notes || '',
      remind_1day: item.remind_1day !== false,
      remind_30m: item.remind_30m !== false,
      remind_morning: true,
      completed: false,
    });
    saveStore();
  }

  function toggleCustomTask(id) {
    const t = store.tasks.find((x) => x.id === Number(id));
    if (t) {
      t.completed = !t.completed;
      saveStore();
    }
  }

  function deleteCustomTask(id) {
    store.tasks = store.tasks.filter((x) => x.id !== Number(id));
    saveStore();
  }

  // ==================== ĐỌC & XUẤT FILE EXCEL (.XLSX) OFFLINE BẰNG SHEETJS ====================
  async function importScheduleFileOffline(file, mode = 'replace') {
    const name = (file.name || '').toLowerCase();
    if (name.endsWith('.json')) {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      if (parsed.profile_and_settings) {
        store.settings = {
          ...store.settings,
          ...parsed.profile_and_settings,
          onboarded: '1',
        };
      }
      applyImportedRecords(parsed.weekly || [], parsed.tasks || [], mode);
      return {
        weekly_imported: (parsed.weekly || []).length,
        tasks_imported: (parsed.tasks || []).length,
        restored_profile: parsed.profile_and_settings?.display_name || '',
      };
    }

    // Các định dạng khác (Excel, CSV, Word, PDF, văn bản...) => bộ đọc ScheduleParser.
    // Giao diện chính dùng màn hình xem trước (schedule-import.js); hàm này giữ lại để tương thích.
    const parsed = await parseScheduleFileOffline(file);
    const items = parsed.items;
    const dated = items.filter((x) => x.hasExplicitDate && x.task_date);
    const weekly = items.filter((x) => !(x.hasExplicitDate && x.task_date));
    const saveMode = mode === 'append' ? 'weekly_append' : 'weekly_replace_all';
    const r1 = weekly.length ? applyScannedScheduleSmart(weekly, { saveMode, effectiveFrom: parsed.meta.effectiveFrom || '' }) : { added: 0 };
    const r2 = dated.length ? applyScannedScheduleSmart(dated, { saveMode: 'exact_dates' }) : { added: 0 };
    return { weekly_imported: r1.added, tasks_imported: r2.added };
  }

  /** Đọc tệp TKB bất kỳ định dạng thành danh sách mục (chưa lưu) — xem ScheduleParser.parseFile */
  async function parseScheduleFileOffline(file, opts = {}, deps = {}) {
    if (!global.ScheduleParser) throw new Error('Bộ đọc thời khoá biểu chưa sẵn sàng, vui lòng thử lại.');
    return global.ScheduleParser.parseFile(file, opts, { XLSX: global.XLSX, ...deps });
  }

  function applyImportedRecords(weeklyList, tasksList, mode, targetGroupType = null) {
    if (mode === 'replace') {
      store.weekly = [];
    } else if (mode === 'replace_group' && targetGroupType) {
      store.weekly = store.weekly.filter((w) => (w.group_type || 'primary') !== targetGroupType);
    }
    const defLabelFor = (gt) =>
      gt === 'secondary' ? store.settings.secondary_group_title : store.settings.primary_group_title;

    for (const w of weeklyList) {
      const gt = w.group_type || targetGroupType || 'primary';
      store.weekly.push({
        id: store.nextWeeklyId++,
        ...w,
        group_type: gt,
        group_label: w.group_label || defLabelFor(gt),
        remind_30m: true,
      });
    }
    for (const t of tasksList) {
      store.tasks.push({
        id: store.nextTaskId++,
        ...t,
        remind_morning: true,
        completed: false,
      });
    }
    saveStore();
  }

  function addDaysToISODate(iso, delta) {
    const dt = parseISODate(iso);
    const out = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + delta);
    return formatISODate(out);
  }

  /**
   * Lưu thông minh dữ liệu quét từ nhiều ảnh TKB của nhiều nơi:
   * - saveMode = 'exact_dates' | 'exact_dates_2w' | 'exact_dates_4w':
   *   Thêm trực tiếp vào đúng Ngày/Tháng/Năm (store.tasks) cho từng mục, tự nhắc trước 1 ngày & trước giờ.
   * - saveMode = 'weekly_append':
   *   Gộp thêm vào TKB cố định hằng tuần (giữ nguyên TKB các nơi khác), có ngày bắt đầu hiệu lực (effectiveFrom).
   * - saveMode = 'weekly_replace_place':
   *   Thay thế TKB tuần cũ của riêng (các) nơi vừa quét từ ngày hiệu lực (effectiveFrom), giữ nguyên các nơi còn lại.
   * - saveMode = 'weekly_replace_all':
   *   Thay thế toàn bộ TKB tuần cũ bằng danh sách mới.
   */
  function applyScannedScheduleSmart(items, options = {}) {
    const saveMode = options.saveMode || 'exact_dates';
    const effectiveFrom = (options.effectiveFrom || '').trim();
    const effectiveTo = (options.effectiveTo || '').trim();
    const todayStr = formatISODate(new Date());

    const defaultLabelFor = (gt) => {
      if (gt === 'secondary') return store.settings.secondary_group_title;
      if (gt === 'personal') return 'Cơ Sở Khác / Lịch Riêng';
      return store.settings.primary_group_title;
    };

    const validItems = (items || [])
      .map((it) => {
        const gt = it.group_type || 'primary';
        const place = String(it.place_label || it.group_label || '').trim() || defaultLabelFor(gt);
        let tDate = String(it.task_date || it.exact_date || '').trim();
        let wd = Number(it.weekday ?? 0);
        if (/^\d{4}-\d{2}-\d{2}$/.test(tDate)) {
          wd = jsDateToWeekdayMonday0(parseISODate(tDate));
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
          const baseWd = jsDateToWeekdayMonday0(parseISODate(effectiveFrom));
          const mondayIso = addDaysToISODate(effectiveFrom, -baseWd);
          tDate = addDaysToISODate(mondayIso, wd);
        } else {
          const curWd = jsDateToWeekdayMonday0(parseISODate(todayStr));
          const mondayIso = addDaysToISODate(todayStr, -curWd);
          tDate = addDaysToISODate(mondayIso, wd);
        }
        return {
          weekday: wd,
          task_date: tDate,
          group_type: gt,
          group_label: place,
          period_label: String(it.period_label || '').trim(),
          start_time: String(it.start_time || '07:00').trim(),
          end_time: String(it.end_time || '').trim(),
          title: String(it.title || '').trim(),
          location: String(it.location || '').trim(),
          subtitle: String(it.subtitle || '').trim(),
          ppct_grade: Number(it.ppct_grade) || 0,
          ppct_order: Number(it.ppct_order) || 0,
        };
      })
      .filter((x) => x.title.length > 0);

    if (!validItems.length) {
      return { added: 0, mode: saveMode, earliestDate: null };
    }

    let earliestDate = validItems[0].task_date;
    for (const v of validItems) {
      if (v.task_date && v.task_date < earliestDate) earliestDate = v.task_date;
    }

    // CHẾ ĐỘ 1: THÊM TRỰC TIẾP VÀO ĐÚNG NGÀY THÁNG TRÊN LỊCH (1 tuần / 2 tuần / 4 tuần)
    if (saveMode.startsWith('exact_dates')) {
      const weeksCount = saveMode === 'exact_dates_4w' ? 4 : (saveMode === 'exact_dates_2w' ? 2 : 1);
      const existingTaskKeys = new Set(
        store.tasks.map((t) => `${t.task_date}|${t.start_time}|${t.title}|${t.group_label || ''}`)
      );
      let addedCount = 0;

      for (let wIdx = 0; wIdx < weeksCount; wIdx++) {
        for (const it of validItems) {
          const targetDate = wIdx === 0 ? it.task_date : addDaysToISODate(it.task_date, wIdx * 7);
          if (effectiveTo && targetDate > effectiveTo) continue;
          const key = `${targetDate}|${it.start_time}|${it.title}|${it.group_label}`;
          if (existingTaskKeys.has(key)) continue;
          existingTaskKeys.add(key);

          store.tasks.push({
            id: store.nextTaskId++,
            title: it.title,
            task_date: targetDate,
            start_time: it.start_time,
            end_time: it.end_time,
            category: it.group_type,
            group_label: it.group_label,
            period_label: it.period_label || 'TKB theo ngày',
            location: it.location,
            notes: it.subtitle || `Nơi: ${it.group_label}`,
            remind_1day: true,
            remind_30m: true,
            remind_morning: true,
            completed: false,
          });
          addedCount++;
        }
      }
      saveStore();
      return { added: addedCount, mode: 'exact_dates', earliestDate };
    }

    // CHẾ ĐỘ 2: LƯU LÀM TKB LẶP HẰNG TUẦN (CÓ NGÀY HIỆU LỰC BẮT ĐẦU & KẾT THÚC)
    if (saveMode === 'weekly_replace_all') {
      store.weekly = [];
    } else if (saveMode === 'weekly_replace_place') {
      const scannedPlaces = new Set(validItems.map((x) => `${x.group_type}::${x.group_label.toLowerCase()}`));
      const nextWeekly = [];
      for (const oldW of store.weekly) {
        const oldGt = oldW.group_type || 'primary';
        const oldPlace = (oldW.group_label || defaultLabelFor(oldGt)).trim().toLowerCase();
        const matchKey = `${oldGt}::${oldPlace}`;
        if (!scannedPlaces.has(matchKey)) {
          nextWeekly.push(oldW);
        } else if (effectiveFrom && effectiveFrom > todayStr && (!oldW.effective_from || oldW.effective_from < effectiveFrom)) {
          // Giữ lịch tuần hiện tại cho đến hết ngày trước ngày hiệu lực của TKB mới!
          nextWeekly.push({
            ...oldW,
            effective_to: addDaysToISODate(effectiveFrom, -1),
          });
        }
      }
      store.weekly = nextWeekly;
    }

    const existingWeeklyKeys = new Set(
      store.weekly.map((w) => `${w.weekday}|${w.start_time}|${w.title}|${w.group_label || ''}|${w.effective_from || ''}`)
    );
    let addedWeekly = 0;

    for (const it of validItems) {
      const wKey = `${it.weekday}|${it.start_time}|${it.title}|${it.group_label}|${effectiveFrom}`;
      if (existingWeeklyKeys.has(wKey)) continue;
      existingWeeklyKeys.add(wKey);

      store.weekly.push({
        id: store.nextWeeklyId++,
        weekday: it.weekday,
        group_type: it.group_type,
        group_label: it.group_label,
        period_label: it.period_label,
        start_time: it.start_time,
        end_time: it.end_time,
        title: it.title,
        location: it.location,
        subtitle: it.subtitle,
        effective_from: effectiveFrom || '',
        effective_to: effectiveTo || '',
        ppct_grade: it.ppct_grade || 0,
        ppct_order: it.ppct_order || 0,
        remind_30m: true,
      });
      addedWeekly++;
    }

    saveStore();
    return { added: addedWeekly, mode: saveMode, earliestDate: effectiveFrom || earliestDate };
  }

  function applyScannedWeeklyItems(items, mode = 'replace_group', targetGroupType = 'primary', customGroupLabel = '') {
    const mappedMode = mode === 'replace'
      ? 'weekly_replace_all'
      : (mode === 'append' ? 'weekly_append' : 'weekly_replace_place');
    const enriched = (items || []).map((it) => ({
      ...it,
      group_type: it.group_type || targetGroupType,
      place_label: it.place_label || customGroupLabel || '',
    }));
    return applyScannedScheduleSmart(enriched, { saveMode: mappedMode }).added;
  }

  async function exportCurrentScheduleXlsx(keys) {
    if (!global.XLSX) return;
    const picked = pickScheduleData(keys);
    const wb = global.XLSX.utils.book_new();
    const disp = store.settings.display_name || 'Ca_Nhan';

    const aoa1 = [
      [`FILE CẬP NHẬT LỊCH — ${disp} (Sửa file này rồi nạp lại lên App khi đổi lịch)`],
      ['Thứ', 'Nhóm lịch', 'Tên đơn vị / Nhóm', 'Tiết / Ca', 'Giờ bắt đầu', 'Giờ kết thúc', 'Nội dung / Lớp dạy', 'Địa điểm', 'Chi tiết / Phòng / Ghi chú', 'Khối PPCT', 'Tiết thứ'],
    ];
    for (const w of picked.weekly) {
      const gVi = w.group_type === 'secondary' ? 'Trung tâm / Dạy thêm' : (w.group_type === 'personal' ? 'Cá nhân' : 'Trường / Công việc chính');
      aoa1.push([
        WEEKDAY_NAMES_VI[w.weekday] || 'Thứ Hai',
        gVi,
        w.group_label || '',
        w.period_label || '',
        w.start_time || '',
        w.end_time || '',
        w.title || '',
        w.location || '',
        w.subtitle || '',
        w.ppct_grade || '',
        w.ppct_order || '',
      ]);
    }
    const ws1 = global.XLSX.utils.aoa_to_sheet(aoa1);
    global.XLSX.utils.book_append_sheet(wb, ws1, 'Lich_Co_Dinh_Tuan');

    const aoa2 = [
      ['BẢNG 2: CÔNG VIỆC ĐẶT TRƯỚC THEO NGÀY'],
      ['Ngày (YYYY-MM-DD)', 'Giờ bắt đầu', 'Giờ kết thúc', 'Nhóm lịch', 'Nội dung công việc', 'Địa điểm', 'Ghi chú', 'Nhắc trước 1 ngày', 'Nhắc trước 30 phút'],
    ];
    for (const t of picked.tasks) {
      aoa2.push([
        t.task_date,
        t.start_time,
        t.end_time || '',
        t.category === 'secondary' ? 'Trung tâm / Dạy thêm' : 'Trường / Công việc chính',
        t.title,
        t.location || '',
        t.notes || '',
        t.remind_1day ? 'Có' : 'Không',
        t.remind_30m ? 'Có' : 'Không',
      ]);
    }
    const ws2 = global.XLSX.utils.aoa_to_sheet(aoa2);
    global.XLSX.utils.book_append_sheet(wb, ws2, 'Cong_Viec_Theo_Ngay');

    const wbOut = global.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbOut], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const cleanName = disp.replace(/\s+/g, '_');
    await global.NativeBridge.exportFile(`File_Cap_Nhat_Lich_${cleanName}${exportNameSuffix(keys)}.xlsx`, blob);
  }

  /**
   * Tạo nội dung .ics để nạp vào app Lịch của điện thoại. App Lịch tự báo theo VALARM
   * kể cả khi app này đã tắt (cách duy nhất chạy offline trên iPhone khi dùng bản web).
   * - Lịch tuần: sự kiện lặp hằng tuần (RRULE), không hết hạn sau vài tuần.
   * - Việc theo ngày: sự kiện riêng từ hôm nay trở đi.
   * - Tóm tắt buổi sáng: daysAhead ngày tới.
   */
  function buildCalendarIcs(daysAhead = 35) {
    const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const pad = (n) => String(n).padStart(2, '0');
    const disp = store.settings.display_name || 'Cá Nhân';
    const [mH, mM] = (store.settings.morning_time || '06:00').split(':').map(Number);
    const advMin = getAdvanceMinutes();
    const advOn = store.settings.advance_enabled !== '0';
    const TZ = 'Asia/Ho_Chi_Minh';

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Lich Nhac Viec Beta//VI',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${esc('Lịch Nhắc Việc - ' + disp)}`,
      `X-WR-TIMEZONE:${TZ}`,
      'BEGIN:VTIMEZONE',
      `TZID:${TZ}`,
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0700',
      'TZOFFSETTO:+0700',
      'TZNAME:ICT',
      'END:STANDARD',
      'END:VTIMEZONE',
    ];

    const today = new Date();
    const todayIso = formatISODate(today);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const detailOf = (txt) => String(txt || '').split(/\s*\|\s*|\n+/).map((x) => x.trim()).filter(Boolean).join('\n');
    const endOf = (start, end) => {
      const [sh, sm] = start.split(':').map(Number);
      if (end && end.includes(':')) {
        const [eh, em] = end.split(':').map(Number);
        if (eh * 60 + em > sh * 60 + sm) return `${pad(eh)}${pad(em)}00`;
      }
      const t = sh * 60 + sm + 45;
      return `${pad(Math.min(23, Math.floor(t / 60)))}${pad(t >= 24 * 60 ? 59 : t % 60)}00`;
    };
    const iconOf = (g) => (g === 'secondary' ? '📐' : (g === 'primary' ? '🏫' : '📌'));
    const pushAlarms = (sum, withAdvance, with1Day, start, title) => {
      if (advOn && withAdvance) {
        lines.push('BEGIN:VALARM', `TRIGGER:-PT${advMin}M`, 'ACTION:DISPLAY',
          `DESCRIPTION:${esc(`Còn ${formatLeadTime(advMin)}: ${sum}`)}`, 'END:VALARM');
      }
      if (with1Day) {
        lines.push('BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY',
          `DESCRIPTION:${esc(`Nhắc trước 1 ngày: Ngày mai ${start} - ${title}`)}`, 'END:VALARM');
      }
    };

    // 1. Lịch cố định hằng tuần -> sự kiện lặp
    for (const w of store.weekly) {
      if (!w.start_time || !w.start_time.includes(':')) continue;
      if (w.effective_to && w.effective_to < todayIso) continue;
      const fromIso = w.effective_from && w.effective_from > todayIso ? w.effective_from : todayIso;
      const first = parseISODate(fromIso);
      const delta = (Number(w.weekday) - jsDateToWeekdayMonday0(first) + 7) % 7;
      first.setDate(first.getDate() + delta);
      const firstIso = formatISODate(first);
      if (w.effective_to && firstIso > w.effective_to) continue;
      const ymd = firstIso.replace(/-/g, '');
      const [sh, sm] = w.start_time.split(':').map(Number);
      const gtype = w.group_type || 'primary';
      const label = w.group_label || (gtype === 'secondary' ? store.settings.secondary_group_title : store.settings.primary_group_title);
      const sum = `${iconOf(gtype)} ${w.title}`;
      let rrule = 'RRULE:FREQ=WEEKLY';
      if (w.effective_to) rrule += `;UNTIL=${w.effective_to.replace(/-/g, '')}T165959Z`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:weekly-${w.id}@lnv.beta`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=${TZ}:${ymd}T${pad(sh)}${pad(sm)}00`,
        `DTEND;TZID=${TZ}:${ymd}T${endOf(w.start_time, w.end_time)}`,
        rrule,
        `SUMMARY:${esc(sum)}`,
        `LOCATION:${esc(w.location)}`,
        `DESCRIPTION:${esc([label, w.period_label, detailOf(w.subtitle)].filter(Boolean).join('\n'))}`
      );
      pushAlarms(sum, w.remind_30m !== false, false, w.start_time, w.title);
      lines.push('END:VEVENT');
    }

    // 2. Việc / TKB gắn theo ngày cụ thể (từ hôm nay trở đi)
    for (const t of store.tasks) {
      if (!t.task_date || t.task_date < todayIso || t.completed) continue;
      if (!t.start_time || !t.start_time.includes(':')) continue;
      const ymd = t.task_date.replace(/-/g, '');
      const [sh, sm] = t.start_time.split(':').map(Number);
      let cat = t.category || 'primary';
      if (cat === 'school') cat = 'primary';
      if (cat === 'center') cat = 'secondary';
      const sum = `${iconOf(cat)} ${t.title}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:task-${t.id}@lnv.beta`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=${TZ}:${ymd}T${pad(sh)}${pad(sm)}00`,
        `DTEND;TZID=${TZ}:${ymd}T${endOf(t.start_time, t.end_time)}`,
        `SUMMARY:${esc(sum)}`,
        `LOCATION:${esc(t.location)}`,
        `DESCRIPTION:${esc([t.group_label, t.period_label, detailOf(t.notes)].filter(Boolean).join('\n'))}`
      );
      pushAlarms(sum, Boolean(t.remind_30m), Boolean(t.remind_1day), t.start_time, t.title);
      lines.push('END:VEVENT');
    }

    // 3. Tóm tắt đầu buổi sáng cho các ngày tới
    for (let offset = 0; offset <= daysAhead; offset++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      const iso = formatISODate(d);
      const bundle = buildDayBundle(iso);
      if (bundle.counts.total === 0) continue;
      const ymd = iso.replace(/-/g, '');
      const endMin = mH * 60 + mM + 15;
      lines.push(
        'BEGIN:VEVENT',
        `UID:morning-${ymd}@lnv.beta`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=${TZ}:${ymd}T${pad(mH)}${pad(mM)}00`,
        `DTEND;TZID=${TZ}:${ymd}T${pad(Math.floor(endMin / 60) % 24)}${pad(endMin % 60)}00`,
        `SUMMARY:${esc(`🌅 Lịch hôm nay (${bundle.counts.total} mục)`)}`,
        `DESCRIPTION:${esc(bundle.lockscreen_summary)}`,
        'BEGIN:VALARM',
        'TRIGGER:PT0M',
        'ACTION:DISPLAY',
        `DESCRIPTION:${esc(bundle.lockscreen_summary)}`,
        'END:VALARM',
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');
    // Gấp dòng dài theo chuẩn iCalendar (tối đa 75 byte/dòng, không cắt giữa ký tự)
    const enc = new TextEncoder();
    const fold = (line) => {
      if (enc.encode(line).length <= 75) return line;
      const out = [];
      let cur = '';
      let limit = 75;
      for (const ch of line) {
        if (enc.encode(cur + ch).length > limit) {
          out.push(cur);
          cur = '';
          limit = 74; // dòng nối bắt đầu bằng 1 dấu cách
        }
        cur += ch;
      }
      out.push(cur);
      return out.join('\r\n ');
    };
    return lines.map(fold).join('\r\n');
  }

  async function exportCalendarIcs(daysAhead = 35) {
    const blob = new Blob([buildCalendarIcs(daysAhead)], { type: 'text/calendar;charset=utf-8' });
    await global.NativeBridge.exportFile('Lich_Nhac_Viec.ics', blob, { preferShare: true });
  }

  /**
   * Kiểm tra nhắc việc theo thời gian thực khi ứng dụng đang mở trên trình duyệt / PWA
   */
  function checkDueRemindersForeground() {
    if (store.settings.onboarded !== '1') return [];
    const now = new Date();
    const todayStr = formatISODate(now);
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const advMin = getAdvanceMinutes();
    const due = [];

    const bundle = buildDayBundle(todayStr);

    if (hhmm === store.settings.morning_time && bundle.counts.total > 0) {
      const key = `morn_${todayStr}_${hhmm}`;
      if (!store.firedKeys[key]) {
        store.firedKeys[key] = Date.now();
        due.push({
          title: `🌅 Lịch nhắc hôm nay (${bundle.counts.total} mục)`,
          body: bundle.lockscreen_summary,
          speech: bundle.morning_speech,
        });
      }
    }

    // Nhắc trước giờ (mặc định 1 tiếng). Nếu app được mở muộn (đã qua mốc nhắc nhưng việc chưa bắt đầu)
    // thì vẫn nhắc ngay 1 lần, kèm số phút còn lại thực tế.
    if (store.settings.advance_enabled !== '0') {
      const nowMins = now.getHours() * 60 + now.getMinutes();
      for (const ev of bundle.events) {
        if (ev.completed || !ev.remind_30m || !ev.start) continue;
        const startMins = hhmmToMins(ev.start);
        const remindMins = startMins - advMin;
        if (nowMins < remindMins || nowMins >= startMins) continue;
        const key = `adv_${todayStr}_${ev.id}`;
        if (store.firedKeys[key]) continue;
        store.firedKeys[key] = Date.now();
        const left = formatLeadTime(startMins - nowMins);
        const where = ev.location ? ` tại ${ev.location}` : '';
        due.push({
          title: `⏰ Còn ${left} (${ev.start}): ${ev.title}`,
          body: `${ev.group_label}\n${ev.subtitle || ev.location || ''}`,
          speech: `Xin chào bạn. Còn ${left} nữa, lúc ${timeToSpeech(ev.start)}, bạn có lịch ${ev.title}${where}. Hãy chuẩn bị nhé.`,
        });
      }
    }

    if (due.length > 0) {
      // Dọn các khóa đã nhắc cũ hơn 3 ngày cho bộ nhớ gọn
      const cutoff = Date.now() - 3 * 86400000;
      for (const k of Object.keys(store.firedKeys)) {
        if (store.firedKeys[k] < cutoff) delete store.firedKeys[k];
      }
    }
    if (due.length > 0) saveStore();
    return due;
  }

  global.LocalEngine = {
    exportFullBackupJson,
    getBootstrapData,
    getMonthData,
    buildDayBundle,
    saveOnboarding,
    updateSettings,
    resetToBlankApp,
    addWeeklyItem,
    deleteWeeklyItem,
    getWeeklyItem,
    updateWeeklyItem,
    addCustomTask,
    getCustomTask,
    updateCustomTask,
    toggleCustomTask,
    deleteCustomTask,
    importScheduleFileOffline,
    parseScheduleFileOffline,
    applyScannedWeeklyItems,
    applyScannedScheduleSmart,
    exportCurrentScheduleXlsx,
    listScheduleSources,
    exportCalendarIcs,
    buildCalendarIcs,
    checkDueRemindersForeground,
    formatISODate,
    formatLeadTime,
    timeToSpeech,
  };
})(window);
