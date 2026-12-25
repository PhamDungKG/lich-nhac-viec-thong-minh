/* ==========================================================================
   NATIVE-BRIDGE.JS — CẦU NỐI CAPACITOR (CH PLAY ANDROID & APP STORE iOS)
   - Lập lịch Local Notifications gốc trên màn hình khóa điện thoại (Offline 100%)
   - Xuất / Chia sẻ file Excel (.xlsx) & Lịch (.ics) trên cả App gốc và Web
   ========================================================================== */

(function (global) {
  function isNativeApp() {
    return Boolean(global.Capacitor && typeof global.Capacitor.isNativePlatform === 'function' && global.Capacitor.isNativePlatform());
  }

  function getPlugins() {
    return (global.Capacitor && global.Capacitor.Plugins) ? global.Capacitor.Plugins : {};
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

  async function fireImmediateNotification(title, body, swReg) {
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
        data: { url: './' },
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
      const advNum = Number(settings.advance_minutes);
      const advMin = Number.isFinite(advNum) && advNum > 0 ? advNum : 60;
      const advOn = settings.advance_enabled !== '0';
      const fmtLead = (global.LocalEngine && global.LocalEngine.formatLeadTime) || ((m) => `${m} phút`);
      const leadTxt = fmtLead(advMin);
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
            });
          }
        }

        // 2. Nhắc trước giờ (mặc định 1 tiếng) cho từng tiết / ca / việc — có thể tắt trong Cài đặt
        for (const ev of bundle.events) {
          if (!advOn || ev.completed || !ev.remind_30m || !ev.start) continue;
          const [sh, sm] = ev.start.split(':').map(Number);
          const remindAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), sh, sm, 0);
          remindAt.setMinutes(remindAt.getMinutes() - advMin);
          if (remindAt > now) {
            const icon = ev.group_type === 'secondary' ? '📐' : (ev.group_type === 'primary' ? '🏫' : '📌');
            const bodyTxt = `${ev.group_label} • ${ev.start}${ev.end ? ' - ' + ev.end : ''}\n${ev.subtitle || ev.location || ''}`;
            notifications.push({
              id: nextId++,
              title: `${icon} Còn ${leadTxt} (${ev.start}): ${ev.title}`,
              body: bodyTxt,
              largeBody: bodyTxt,
              schedule: { at: remindAt, allowWhileIdle: true },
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
          });
        }
      }

      // Sắp theo thời gian rồi mới lấy 60 thông báo gần nhất (iOS giới hạn 64 thông báo chờ),
      // để các lời nhắc sắp tới không bị bỏ sót vì danh sách bị cắt theo thứ tự thêm vào.
      notifications.sort((a, b) => a.schedule.at - b.schedule.at);
      if (notifications.length > 0) {
        await plugins.LocalNotifications.schedule({ notifications: notifications.slice(0, 60) });
      }
    } catch (err) {
      console.warn('[Native Notifications Sync]', err);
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

  function isIOSDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isStandaloneWebApp() {
    return window.navigator.standalone === true
      || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }

  async function exportFile(filename, blob, opts = {}) {
    const plugins = getPlugins();
    // iPhone bản web thêm vào màn hình chính: tải tệp thường không mở được, nên dùng bảng Chia sẻ
    if (!isNativeApp() && (opts.preferShare || isStandaloneWebApp()) && isIOSDevice()
        && navigator.canShare && typeof File === 'function') {
      try {
        const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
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
    requestNotificationPermissions,
    fireImmediateNotification,
    syncNativeScheduledNotifications,
    exportFile,
    isIOSDevice,
    isStandaloneWebApp,
  };
})(window);
