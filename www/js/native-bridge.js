/* ==========================================================================
   NATIVE-BRIDGE.JS — CẦU NỐI CAPACITOR (CH PLAY ANDROID & APP STORE iOS)
   - Lập lịch Local Notifications gốc trên màn hình khóa điện thoại (Offline 100%)
   - Đọc giọng nói Tiếng Việt qua Native OS TTS + Server Neural TTS + Web Speech
   - Xuất / Chia sẻ file Excel (.xlsx) & Lịch (.ics) trên cả App gốc và Web
   ========================================================================== */

(function (global) {
  let activeAudio = null;

  function isNativeApp() {
    return Boolean(global.Capacitor && typeof global.Capacitor.isNativePlatform === 'function' && global.Capacitor.isNativePlatform());
  }

  function getPlugins() {
    return (global.Capacitor && global.Capacitor.Plugins) ? global.Capacitor.Plugins : {};
  }

  function normalizeForSpeech(text) {
    if (!text) return '';
    const map = [
      ['THPT', 'Trung học phổ thông'],
      ['THCS', 'Trung học cơ sở'],
      ['GD Trí tuệ NT', 'Giáo dục Trí tuệ nhân tạo'],
      ['CSDL', 'Cơ sở dữ liệu'],
      ['PPCT', 'Phân phối chương trình'],
      ['T/cường', 'Tăng cường'],
      ['TQK', 'cơ sở Tê Quy Ka'],
      ['Trệt TQK', 'phòng trệt Tê Quy Ka'],
      ['Trên TQK', 'lầu trên Tê Quy Ka'],
      ['(LT)', 'lý thuyết'],
      ['(TH)', 'thực hành'],
      ['1.1+1.2', '1 chấm 1 và 1 chấm 2'],
      ['1.1+2.1', '1 chấm 1 và 2 chấm 1'],
      ['2.1+2.2', '2 chấm 1 và 2 chấm 2'],
      ['Phòng 2.2', 'Phòng 2 chấm 2'],
    ];
    let out = text.replace(/\bTT\s+(?=[A-ZÀ-Ỹ])/g, 'Trung tâm ');
    for (const [k, v] of map) {
      out = out.split(k).join(v);
    }
    return out;
  }

  async function stopSpeaking() {
    const plugins = getPlugins();
    if (isNativeApp() && plugins.TextToSpeech) {
      try { await plugins.TextToSpeech.stop(); } catch (_) {}
    }
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch (_) {}
      activeAudio = null;
    }
    if ('speechSynthesis' in global) {
      try { global.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  async function speakVietnamese(rawText, voiceName, onStateChange) {
    const text = normalizeForSpeech(rawText);
    if (!text) return;
    await stopSpeaking();
    if (onStateChange) onStateChange(true);

    const plugins = getPlugins();

    // 1. Khi chạy trong App Native Android (.apk/.aab) hoặc iOS (.ipa)
    if (isNativeApp() && plugins.TextToSpeech) {
      try {
        await plugins.TextToSpeech.speak({
          text,
          lang: 'vi-VN',
          rate: 1.0,
          pitch: 1.0,
          volume: 1.0,
          category: 'ambient',
        });
        if (onStateChange) onStateChange(false);
        return;
      } catch (_) {}
    }

    // 2. Khi chạy bản thử nghiệm có kết nối server.py (Giọng AI Neural Hoài My / Nam Minh)
    if (!isNativeApp() && location.protocol.startsWith('http')) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5500);
        const resp = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: voiceName || 'vi-VN-HoaiMyNeural' }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          const blob = await resp.blob();
          const url = URL.createObjectURL(blob);
          activeAudio = new Audio(url);
          activeAudio.onended = () => {
            URL.revokeObjectURL(url);
            if (onStateChange) onStateChange(false);
          };
          activeAudio.onerror = () => {
            URL.revokeObjectURL(url);
            browserSpeechFallback(text, onStateChange);
          };
          await activeAudio.play();
          return;
        }
      } catch (_) {}
    }

    // 3. Dự phòng Offline 100% qua Web Speech API của thiết bị
    browserSpeechFallback(text, onStateChange);
  }

  function browserSpeechFallback(text, onStateChange) {
    if (!('speechSynthesis' in global)) {
      if (onStateChange) onStateChange(false);
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    utter.rate = 1.0;
    const voices = global.speechSynthesis.getVoices();
    const vi = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('vi'));
    if (vi) utter.voice = vi;
    utter.onend = () => { if (onStateChange) onStateChange(false); };
    utter.onerror = () => { if (onStateChange) onStateChange(false); };
    global.speechSynthesis.speak(utter);
  }

  async function requestNotificationPermissions() {
    const plugins = getPlugins();
    if (isNativeApp() && plugins.LocalNotifications) {
      try {
        const res = await plugins.LocalNotifications.requestPermissions();
        return res.display === 'granted';
      } catch (_) {
        return false;
      }
    }
    if ('Notification' in global) {
      const p = await Notification.requestPermission();
      return p === 'granted';
    }
    return false;
  }

  async function fireImmediateNotification(title, body, speechText, swReg) {
    const plugins = getPlugins();
    if (isNativeApp() && plugins.LocalNotifications) {
      try {
        await plugins.LocalNotifications.schedule({
          notifications: [{
            id: Math.floor(Date.now() % 2000000000),
            title,
            body,
            largeBody: body,
            schedule: { at: new Date(Date.now() + 800) },
            extra: { speech: speechText || '' },
          }],
        });
        return true;
      } catch (_) {}
    }

    if ('Notification' in global && Notification.permission === 'granted') {
      const opts = {
        body,
        icon: './assets/icon-192.png',
        badge: './assets/icon-192.png',
        vibrate: [200, 100, 200],
        tag: 'lnv-' + Date.now(),
        renotify: true,
        data: { url: './?autovoice=1', speech: speechText || '' },
      };
      try {
        if (swReg && swReg.showNotification) {
          await swReg.showNotification(title, opts);
        } else {
          new Notification(title, opts);
        }
        return true;
      } catch (_) {}
    }
    return false;
  }

  /**
   * Lập lịch trước 14 ngày thông báo gốc trên điện thoại Android / iOS (Capacitor LocalNotifications)
   * Hoạt động ngay cả khi tắt mạng, khóa màn hình hoặc đóng ứng dụng!
   */
  async function syncNativeScheduledNotifications(buildDayBundleFn, settings, customTasks) {
    const plugins = getPlugins();
    if (!isNativeApp() || !plugins.LocalNotifications) return;

    try {
      const perm = await plugins.LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') return;

      // Xóa các thông báo cũ trước khi cập nhật lịch mới
      const pending = await plugins.LocalNotifications.getPending();
      if (pending && pending.notifications && pending.notifications.length > 0) {
        await plugins.LocalNotifications.cancel({ notifications: pending.notifications });
      }

      const now = new Date();
      const [mH, mM] = (settings.morning_time || '06:00').split(':').map(Number);
      const [pH, pM] = (settings.prev_day_time || '20:00').split(':').map(Number);
      const advMin = Number(settings.advance_minutes || 30);
      const notifications = [];
      let nextId = 1001;

      for (let offset = 0; offset < 10; offset++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const bundle = buildDayBundleFn(iso);

        // 1. Nhắc đầu buổi sáng
        if (bundle.counts.total > 0) {
          const morningAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), mH, mM, 0);
          if (morningAt > now) {
            notifications.push({
              id: nextId++,
              title: `🌅 Lịch nhắc hôm nay (${bundle.counts.total} mục)`,
              body: bundle.lockscreen_summary,
              largeBody: bundle.lockscreen_summary,
              schedule: { at: morningAt, allowWhileIdle: true },
              extra: { speech: bundle.morning_speech },
            });
          }
        }

        // 2. Nhắc trước 30 phút cho từng tiết / ca / việc
        for (const ev of bundle.events) {
          if (ev.completed || !ev.remind_30m) continue;
          const [sh, sm] = ev.start.split(':').map(Number);
          const remindAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), sh, sm, 0);
          remindAt.setMinutes(remindAt.getMinutes() - advMin);
          if (remindAt > now) {
            const icon = ev.group_type === 'secondary' ? '📐' : (ev.group_type === 'primary' ? '🏫' : '📌');
            const bodyTxt = `${ev.group_label} • ${ev.start}${ev.end ? ' - ' + ev.end : ''}\n${ev.subtitle || ev.location || ''}`;
            const speechTxt = `Còn ${advMin} phút nữa, lúc ${ev.start.replace(':', ' giờ ')}, có lịch ${ev.title}.`;
            notifications.push({
              id: nextId++,
              title: `${icon} Còn ${advMin}p (${ev.start}): ${ev.title}`,
              body: bodyTxt,
              largeBody: bodyTxt,
              schedule: { at: remindAt, allowWhileIdle: true },
              extra: { speech: speechTxt },
            });
          }
        }
      }

      // 3. Nhắc trước 1 ngày cho các công việc đặt lịch trước
      for (const t of (customTasks || [])) {
        if (t.completed || !t.remind_1day) continue;
        const [ty, tm, td] = t.task_date.split('-').map(Number);
        const eveBefore = new Date(ty, tm - 1, td - 1, pH, pM, 0);
        if (eveBefore > now) {
          const bodyTxt = `Ngày mai lúc ${t.start_time}: ${t.title}\n${t.location || ''}`;
          notifications.push({
            id: nextId++,
            title: `🗓️ Nhắc trước 1 ngày (${td}/${tm})`,
            body: bodyTxt,
            largeBody: bodyTxt,
            schedule: { at: eveBefore, allowWhileIdle: true },
            extra: { speech: `Nhắc sớm trước một ngày: Ngày mai lúc ${t.start_time.replace(':', ' giờ ')} có việc: ${t.title}.` },
          });
        }
      }

      if (notifications.length > 0) {
        await plugins.LocalNotifications.schedule({ notifications: notifications.slice(0, 60) });
      }
    } catch (err) {
      console.warn('[Native Notifications Sync]', err);
    }
  }

  function registerNotificationTapHandler(onSpeechTrigger) {
    const plugins = getPlugins();
    if (isNativeApp() && plugins.LocalNotifications) {
      plugins.LocalNotifications.addListener('localNotificationActionPerformed', (evt) => {
        const sp = evt?.notification?.extra?.speech;
        if (sp && onSpeechTrigger) onSpeechTrigger(sp);
      });
    }
  }

  function triggerBrowserDownload(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 500);
  }

  async function exportFile(filename, blob) {
    const plugins = getPlugins();
    if (isNativeApp() && plugins.Filesystem && plugins.Share) {
      try {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result.split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        const saved = await plugins.Filesystem.writeFile({
          path: filename,
          data: base64,
          directory: 'CACHE',
        });
        await plugins.Share.share({
          title: filename,
          url: saved.uri,
        });
        return;
      } catch (_) {}
    }
    triggerBrowserDownload(filename, blob);
  }

  global.NativeBridge = {
    isNativeApp,
    normalizeForSpeech,
    speakVietnamese,
    stopSpeaking,
    requestNotificationPermissions,
    fireImmediateNotification,
    syncNativeScheduledNotifications,
    registerNotificationTapHandler,
    exportFile,
  };
})(window);
