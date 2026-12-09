/* 後埔：標出「除帳留用」的平板
 * Jamf 部門設成「除帳留用」的平板，fetch_jamf.py 會在 data.json 加上 retired: true。
 * 這支程式不改原本的畫面程式，只在畫好的格子／卡片上加一個「除帳」小標籤：
 *   - 首頁的充電車格子、待檢查卡片、很久沒回報清單（有 data-id 的按鈕）
 *   - 單車頁的電量格子（用 title 開頭的裝置名稱對）
 *   - 點開的平板詳情視窗
 */
(function () {
  let ids = new Set(), names = new Set(), lastId = null, queued = false;
  const TIP = 'Jamf 部門：除帳留用（財產已除帳，平板照常使用）';

  const css = document.createElement('style');
  css.textContent = '.rt-badge{position:absolute;top:2px;right:2px;z-index:2;background:#8d6e63;color:#fff;' +
    'font-size:10px;font-weight:700;line-height:1;padding:2px 4px;border-radius:6px;pointer-events:none}' +
    '[data-rt]{position:relative}' +
    '.rt-note{background:#8d6e63!important;color:#fff!important}';
  document.head.appendChild(css);

  function badge(el) {
    if (el.querySelector(':scope > .rt-badge')) return;
    el.dataset.rt = '1';
    el.insertAdjacentHTML('beforeend', '<span class="rt-badge" title="' + TIP + '">除帳</span>');
  }

  function mark() {
    queued = false;
    if (!ids.size) return;
    document.querySelectorAll('[data-id]').forEach((el) => { if (ids.has(String(el.dataset.id))) badge(el); });
    document.querySelectorAll('.c-slot').forEach((el) => {
      const n = (el.getAttribute('title') || '').split('・')[0];
      if (names.has(n)) badge(el);
    });
    const db = document.getElementById('detailBody');
    if (db && lastId && ids.has(String(lastId)) && !db.querySelector('.rt-note')) {
      const tags = db.querySelector('.tags');
      if (tags) tags.insertAdjacentHTML('afterbegin', '<span class="tag rt-note" title="' + TIP + '">除帳留用</span>');
    }
  }
  function later() { if (!queued) { queued = true; requestAnimationFrame(mark); } }

  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-id]');
    if (t) { lastId = t.dataset.id; setTimeout(mark, 0); }
  }, true);

  function load() {
    fetch('data.json?t=' + Date.now(), { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        const list = (d.devices || []).filter((x) => x.retired);
        ids = new Set(list.map((x) => String(x.id)));
        names = new Set(list.map((x) => String(x.name)));
        later();
      })
      .catch(() => {});
  }

  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  load();
  setInterval(load, 10 * 60 * 1000);
})();
