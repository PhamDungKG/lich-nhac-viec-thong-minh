/* ==========================================================================
   PERIOD-SETTINGS.JS — CHO MỖI NGƯỜI TỰ CHỈNH GIỜ TIẾT HỌC
   Mỗi trường (THPT, Cao đẳng, Đại học...) giờ vào tiết khác nhau. Thêm lựa chọn
   "Tự chỉnh giờ tiết" vào các ô chọn khung giờ: nhập giờ vào tiết 1 buổi Sáng /
   Chiều / Tối, số phút mỗi tiết, phút nghỉ giữa tiết. Lưu trên máy, dùng chung
   cho quét ảnh và nhập tệp TKB.
   ========================================================================== */
(function (global) {
  'use strict';
  const SELECT_IDS = ['photoPeriodPreset', 'tkbPeriodPreset'];
  const CHOICE_KEY = 'lnv_period_preset';

  function SP() { return global.ScheduleParser; }

  function summary(c) {
    return `Sáng ${c.morning} • Chiều ${c.afternoon} • Tối ${c.evening} • ${c.minutes} phút/tiết`;
  }

  function buildPanel(sel) {
    const c = SP().loadCustomPeriods();
    const box = document.createElement('div');
    box.className = 'period-custom-box';
    box.dataset.for = sel.id;
    box.innerHTML = `
      <div class="period-custom-grid">
        <label>Sáng tiết 1<input type="time" data-k="morning" value="${c.morning}"></label>
        <label>Chiều tiết 1<input type="time" data-k="afternoon" value="${c.afternoon}"></label>
        <label>Tối tiết 1<input type="time" data-k="evening" value="${c.evening}"></label>
        <label>Mỗi tiết (phút)<input type="number" min="20" max="120" data-k="minutes" value="${c.minutes}"></label>
        <label>Nghỉ giữa tiết (phút)<input type="number" min="0" max="60" data-k="brk" value="${c.brk}"></label>
      </div>
      <div class="period-custom-preview"></div>`;
    sel.insertAdjacentElement('afterend', box);
    box.addEventListener('change', () => {
      const cfg = {};
      box.querySelectorAll('input').forEach((inp) => {
        cfg[inp.dataset.k] = inp.type === 'number' ? Number(inp.value) : inp.value;
      });
      const saved = SP().setCustomPeriods(cfg);
      refreshAll(saved);
      // Báo cho bảng xem trước (nhập tệp) đọc lại theo giờ mới
      SELECT_IDS.forEach((id) => {
        const s = document.getElementById(id);
        if (s && s.value === 'custom' && s !== sel) s.dispatchEvent(new Event('change'));
      });
      sel.dispatchEvent(new Event('change'));
    });
    return box;
  }

  function refreshAll(c) {
    c = c || SP().loadCustomPeriods();
    const p = SP().buildPeriods(c);
    const preview = `Sáng: ${p.morning.slice(0, 5).map((r, i) => `T${i + 1} ${r[0]}`).join(', ')}<br>` +
      `Chiều: ${p.afternoon.slice(0, 5).map((r, i) => `T${i + 1} ${r[0]}`).join(', ')}<br>` +
      `Tối: ${p.evening.slice(0, 4).map((r, i) => `T${i + 1} ${r[0]}`).join(', ')}`;
    SELECT_IDS.forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const opt = sel.querySelector('option[value="custom"]');
      if (opt) opt.textContent = `⚙️ Tự chỉnh: ${summary(c)}`;
      const box = document.querySelector(`.period-custom-box[data-for="${id}"]`);
      if (box) {
        box.style.display = sel.value === 'custom' ? 'block' : 'none';
        box.querySelector('.period-custom-preview').innerHTML = preview;
        box.querySelectorAll('input').forEach((inp) => { if (document.activeElement !== inp) inp.value = c[inp.dataset.k]; });
      }
    });
  }

  function init() {
    if (!SP() || !SP().setCustomPeriods) return;
    let saved = '';
    try { saved = localStorage.getItem(CHOICE_KEY) || ''; } catch (e) { /* bỏ qua */ }
    SELECT_IDS.forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel || sel.querySelector('option[value="custom"]')) return;
      const opt = document.createElement('option');
      opt.value = 'custom';
      sel.appendChild(opt);
      buildPanel(sel);
      if (saved && sel.querySelector(`option[value="${saved}"]`)) sel.value = saved;
      sel.addEventListener('change', () => {
        try { localStorage.setItem(CHOICE_KEY, sel.value); } catch (e) { /* bỏ qua */ }
        SELECT_IDS.forEach((other) => {
          const o = document.getElementById(other);
          if (o && o !== sel && o.value !== sel.value) o.value = sel.value;
        });
        refreshAll();
      });
    });
    refreshAll();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
