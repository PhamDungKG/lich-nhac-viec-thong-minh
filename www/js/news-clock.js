/* ==========================================================================
   ĐỒNG HỒ ĐIỆN TỬ GÓC PHẢI + THẺ "TIN HOT TRONG NGÀY"
   - Đồng hồ: HH:MM + giây nhỏ, thứ/ngày bên dưới, cập nhật mỗi giây.
   - Tin: lấy trực tuyến từ RSS của VnExpress (báo có nhiều người đọc nhất VN):
       "Tin xem nhiều" = xếp theo lượt đọc thật của người dùng,
       "Tin nổi bật"   = ban biên tập chọn,
       "Tin mới nhất".
     Trình duyệt chặn đọc thẳng RSS từ trang khác (CORS) nên thử lần lượt
     vài cổng chuyển tiếp công khai; cổng nào chạy được thì lần sau ưu tiên.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------------------- ĐỒNG HỒ ---------------------------- */
  const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const pad = (n) => String(n).padStart(2, '0');

  function tickClock() {
    const hm = document.getElementById('hcHM');
    if (!hm) return;
    const d = new Date();
    hm.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    document.getElementById('hcSec').textContent = pad(d.getSeconds());
    document.getElementById('hcDate').textContent = `${WD[d.getDay()]} • ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }

  function startClock() {
    tickClock();
    // Canh đúng đầu giây để số giây nhảy đều
    setTimeout(() => { tickClock(); setInterval(tickClock, 1000); }, 1000 - (Date.now() % 1000));
  }

  /* ----------------------- HUY HIỆU TRỰC TUYẾN ----------------------- */
  function updateOnlineBadge() {
    const badge = document.getElementById('platformModeBadge');
    if (!badge) return;
    const isNative = window.NativeBridge && window.NativeBridge.isNativeApp && window.NativeBridge.isNativeApp();
    if (isNative) return;
    badge.textContent = navigator.onLine ? 'TRỰC TUYẾN' : 'NGOẠI TUYẾN';
    badge.classList.toggle('is-offline', !navigator.onLine);
  }

  /* ----------------------------- TIN TỨC ----------------------------- */
  const FEED_URL = (name) => `https://vnexpress.net/rss/${name}.rss`;
  const CACHE_KEY = 'lnv_news_cache_v1';
  const PROXY_KEY = 'lnv_news_proxy_v1';
  const REFRESH_MS = 15 * 60 * 1000;   // tự làm mới 15 phút/lần
  const STALE_MS = 10 * 60 * 1000;     // mở lại app sau 10 phút thì tải lại
  const SHOW_FEW = 5;
  const SHOW_MANY = 10;

  let currentFeed = 'tin-xem-nhieu';
  let expanded = false;
  let loading = false;

  // Mỗi cổng trả về mảng tin đã chuẩn hoá {title, link, img, time(ms), desc}
  const PROVIDERS = [
    {
      id: 'rss2json',
      run: async (url, signal) => {
        const r = await fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(url)}`, { signal, cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        if (j.status !== 'ok' || !Array.isArray(j.items)) throw new Error('rss2json lỗi');
        return j.items.map((it) => ({
          title: textFromHtml(it.title),
          link: it.link,
          img: it.thumbnail || (it.enclosure && it.enclosure.link) || imgFromHtml(it.description),
          // rss2json trả giờ UTC dạng "YYYY-MM-DD HH:mm:ss"
          time: parseLooseDate(it.pubDate, true),
          desc: textFromHtml(it.description)
        }));
      }
    },
    {
      id: 'allorigins',
      run: async (url, signal) => {
        const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`, { signal, cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return parseRssXml(await r.text());
      }
    },
    {
      id: 'corsproxy',
      run: async (url, signal) => {
        const r = await fetch(`https://corsproxy.io/?url=${encodeURIComponent(url)}`, { signal, cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return parseRssXml(await r.text());
      }
    }
  ];

  function parseLooseDate(s, assumeUtc) {
    if (!s) return 0;
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      const args = [+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)];
      return assumeUtc ? Date.UTC(...args) : new Date(...args).getTime();
    }
    const t = Date.parse(s);
    return isNaN(t) ? 0 : t;
  }

  function htmlDoc(html) {
    return new DOMParser().parseFromString(String(html || ''), 'text/html');
  }
  function imgFromHtml(html) {
    const img = htmlDoc(html).querySelector('img');
    return img ? (img.getAttribute('data-src') || img.getAttribute('src') || '') : '';
  }
  function textFromHtml(html) {
    return (htmlDoc(html).body.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function parseRssXml(xmlText) {
    const xml = new DOMParser().parseFromString(xmlText, 'text/xml');
    const items = Array.from(xml.querySelectorAll('item'));
    if (!items.length) throw new Error('RSS rỗng');
    const pick = (el, tag) => { const n = el.getElementsByTagName(tag)[0]; return n ? n.textContent.trim() : ''; };
    return items.map((el) => {
      const desc = pick(el, 'description');
      const enc = el.getElementsByTagName('enclosure')[0];
      return {
        title: pick(el, 'title'),
        link: pick(el, 'link') || pick(el, 'guid'),
        img: (enc && enc.getAttribute('url')) || imgFromHtml(desc),
        time: parseLooseDate(pick(el, 'pubDate'), false),
        desc: textFromHtml(desc)
      };
    });
  }

  function cleanItems(items) {
    const seen = new Set();
    return items.filter((it) => {
      if (!it.title || !/^https?:\/\//i.test(it.link || '') || seen.has(it.link)) return false;
      seen.add(it.link);
      if (it.img && !/^https?:\/\//i.test(it.img)) it.img = '';
      return true;
    }).slice(0, SHOW_MANY);
  }

  async function withTimeout(fn, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try { return await fn(ctl.signal); } finally { clearTimeout(timer); }
  }

  async function fetchFeed(name) {
    const url = FEED_URL(name);
    const preferred = localStorage.getItem(PROXY_KEY);
    const order = PROVIDERS.slice().sort((a, b) => (b.id === preferred) - (a.id === preferred));
    let lastErr;
    for (const p of order) {
      try {
        const items = cleanItems(await withTimeout((signal) => p.run(url, signal), 9000));
        if (items.length) {
          localStorage.setItem(PROXY_KEY, p.id);
          return items;
        }
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('Không tải được tin');
  }

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { return {}; }
  }
  function writeCache(name, items) {
    const c = readCache();
    c[name] = { at: Date.now(), items };
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) { /* đầy bộ nhớ: bỏ qua */ }
  }

  function timeAgo(ms) {
    if (!ms) return '';
    const diff = Math.max(0, Date.now() - ms);
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'Vừa xong';
    if (min < 60) return `${min} phút trước`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} giờ trước`;
    const d = new Date(ms);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  const hhmm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  function setStatus(text, isError) {
    const el = document.getElementById('newsStatus');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', !!isError);
  }

  function renderSkeleton() {
    const list = document.getElementById('newsList');
    list.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const li = document.createElement('li');
      li.className = 'news-item news-skeleton';
      li.innerHTML = '<span class="news-rank"></span><span class="news-text"><span class="sk-line"></span><span class="sk-line short"></span></span><span class="news-thumb"></span>';
      list.appendChild(li);
    }
  }

  function renderItems(items) {
    const list = document.getElementById('newsList');
    const more = document.getElementById('btnNewsMore');
    list.innerHTML = '';
    const shown = items.slice(0, expanded ? SHOW_MANY : SHOW_FEW);
    shown.forEach((it, idx) => {
      const li = document.createElement('li');
      li.className = 'news-item';
      li.style.animationDelay = `${idx * 0.04}s`;

      const a = document.createElement('a');
      a.href = it.link;
      a.target = '_blank';
      a.rel = 'noopener';
      a.className = 'news-link';

      const rank = document.createElement('span');
      rank.className = 'news-rank' + (idx < 3 ? ' top' : '');
      rank.textContent = idx + 1;

      const text = document.createElement('span');
      text.className = 'news-text';
      const title = document.createElement('span');
      title.className = 'news-title';
      title.textContent = it.title;
      const meta = document.createElement('span');
      meta.className = 'news-meta';
      meta.textContent = timeAgo(it.time);
      text.append(title, meta);

      a.append(rank, text);
      if (it.img) {
        const img = document.createElement('img');
        img.className = 'news-thumb';
        img.src = it.img;
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => img.remove();
        a.appendChild(img);
      }
      li.appendChild(a);
      list.appendChild(li);
    });
    more.hidden = items.length <= SHOW_FEW;
    more.textContent = expanded ? 'Thu gọn ▴' : 'Xem thêm ▾';
  }

  async function loadNews(force) {
    if (loading) return;
    const name = currentFeed;
    const cached = readCache()[name];
    if (cached && cached.items && cached.items.length) {
      renderItems(cached.items);
      setStatus(`Cập nhật ${hhmm(cached.at)}`);
      if (!force && Date.now() - cached.at < STALE_MS) return;
    } else {
      renderSkeleton();
    }

    if (!navigator.onLine) {
      setStatus(cached ? `Mất mạng • tin lúc ${hhmm(cached.at)}` : 'Cần kết nối mạng để xem tin', true);
      if (!cached) document.getElementById('newsList').innerHTML = '';
      return;
    }

    loading = true;
    const btn = document.getElementById('btnNewsRefresh');
    btn.classList.add('spinning');
    setStatus('Đang tải tin…');
    try {
      const items = await fetchFeed(name);
      writeCache(name, items);
      if (name === currentFeed) {
        renderItems(items);
        setStatus(`Cập nhật ${hhmm(Date.now())}`);
      }
    } catch (e) {
      if (name === currentFeed) {
        if (cached && cached.items && cached.items.length) {
          setStatus(`Chưa tải được • tin lúc ${hhmm(cached.at)}`, true);
        } else {
          document.getElementById('newsList').innerHTML = '';
          setStatus('Chưa tải được tin, chạm ↻ để thử lại', true);
        }
      }
    } finally {
      loading = false;
      btn.classList.remove('spinning');
    }
  }

  function initNews() {
    const card = document.getElementById('newsCard');
    if (!card) return;

    card.querySelectorAll('.news-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        if (tab.dataset.feed === currentFeed) return;
        card.querySelectorAll('.news-tab').forEach((t) => t.classList.toggle('active', t === tab));
        currentFeed = tab.dataset.feed;
        expanded = false;
        loading = false;
        loadNews(false);
      });
    });
    document.getElementById('btnNewsRefresh').addEventListener('click', () => loadNews(true));
    document.getElementById('btnNewsMore').addEventListener('click', () => {
      expanded = !expanded;
      const c = readCache()[currentFeed];
      if (c && c.items) renderItems(c.items);
    });

    window.addEventListener('online', () => { updateOnlineBadge(); loadNews(true); });
    window.addEventListener('offline', () => { updateOnlineBadge(); loadNews(false); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') loadNews(false);
    });
    setInterval(() => { if (document.visibilityState === 'visible') loadNews(true); }, REFRESH_MS);

    loadNews(false);
  }

  document.addEventListener('DOMContentLoaded', () => {
    startClock();
    updateOnlineBadge();
    initNews();
  });
})();
