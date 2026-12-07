/* 後埔國小：深色模式
 * 右上角 🌙／☀️ 切換；沒選過就跟著手機或電腦的深淺設定。只改畫面顏色，列印永遠是白底。
 */
(() => {
  'use strict';
  const KEY = 'hpes-theme';
  const get = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const set = (v) => { try { localStorage.setItem(KEY, v); } catch (e) { /* 存不了就算了 */ } };
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const current = () => get() || (mq && mq.matches ? 'dark' : 'light');

  const D = 'html[data-theme="dark"]';
  const style = document.createElement('style');
  style.textContent = `
  ${D}{color-scheme:dark;
    --bg:#14191b;--card:#1e2528;--ink:#e6ecee;--muted:#a2adb2;--line:#323b3f;
    --brand:#3aa486;--ok:#4cc27c;--low:#f0a030;--crit:#ff6b5e;--night:#8f8ff2;--stale:#7d878e;
    --shadow:0 1px 2px rgba(0,0,0,.4),0 6px 20px rgba(0,0,0,.35)}
  ${D} body{background:var(--bg);color:var(--ink)}
  ${D} header.top{background:var(--card)}
  ${D} .btn-ghost,${D} .chk{background:var(--card);color:var(--ink);border-color:var(--line)}
  ${D} .todo.done,${D} .mission-board .todo.done{background:#1b2a22;border-color:#2c4a37}
  ${D} .tag{background:color-mix(in srgb,var(--t) 22%,#1e2528)}
  ${D} .mission-board{background:linear-gradient(135deg,#1f1d2e 0%,#1a2530 54%,#2a2418 100%);border-color:#3a3550}
  ${D} .mission-progress{background:#2a3138;color:#c9d6ea}
  ${D} .mission-board .chk{background:#262d31;border-color:#3a4247;color:var(--ink)}
  ${D} .mission-board .todo{background:var(--card)}
  ${D} .mission-state,${D} .mission-detail{color:#b9a7f0}
  ${D} .mission-board .done-box{color:#c4d0d8}
  ${D} .cart{background:#192023}
  ${D} .slot .n,${D} .slot-top .n{color:#b8c7c2!important}
  ${D} .slot .v,${D} .slot .v small{color:var(--ink)!important}
  ${D} .where{color:var(--ink)!important}
  ${D} .meta{color:var(--muted)!important}
  ${D} .done-box,${D} .fp-icon,${D} .version-tag{background:#2a3236!important}
  ${D} .mission-board h2{color:var(--ink)!important}
  ${D} .mission-board .hint{color:var(--muted)!important}
  ${D} .site-credit,${D} .site-credit *{color:var(--muted)!important}
  ${D} .slot{border-color:color-mix(in srgb,var(--c) 55%,#1e2528);background:#1e2528}
  ${D} .slot::before{background:color-mix(in srgb,var(--c) 35%,#1e2528)}
  ${D} .slot.stale,${D} .pixel-cart .slot.stale,${D} .pixel-cart .slot.unknown{background:repeating-linear-gradient(135deg,#252c2f 0 5px,#1e2528 5px 10px);border-color:#3c464b}
  ${D} .pixel-cart .slot.status-critical{background:#4a1d19}
  ${D} .pixel-cart .slot.status-low{background:#45350f}
  ${D} .pixel-cart .slot.status-review{background:#262148}
  ${D} .pixel-cart .slot.flag .slot-state{filter:brightness(.62)}
  ${D} .stale-item{background:#232a2d;color:var(--ink)}
  ${D} .detail{background:var(--card);color:var(--ink)}
  ${D} .detail .close{background:#2a3236;color:var(--ink)}
  ${D} .detail .advice{background:#3a3020;color:#f3e3c4}
  ${D} .toast{background:#e6ecee;color:#14191b}
  ${D} .update-bar{background:var(--card);color:var(--ink)}
  ${D} .site-footer{background:#101416;color:var(--muted)}
  ${D} .vtabs .badge{background:#14191b}
  ${D} .u-note{background:#3a3020;color:#f3e3c4}
  ${D} .u-note.ok{background:#1b2f23;color:#bfe8cc}
  ${D} .u-slot{background:#1b2f23;border-color:#2f6b45}
  ${D} .u-slot.miss{background:var(--card);border-color:var(--crit)}
  ${D} .u-slot.ac2,${D} .c-slot.ac2,${D} .c-gone div.ac2{background:#2c1f33}
  ${D} .cartnav a,${D} .cartnav button:not(.qrall){background:var(--card);color:var(--ink)}
  ${D} .qr-dlg{background:var(--card);color:var(--ink)}
  ${D} .qr-dlg img{background:#fff;padding:8px;border-radius:8px}
  .theme-btn{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;width:40px;height:40px;font-size:18px;cursor:pointer;display:inline-grid;place-items:center;padding:0;margin-left:4px}
  @media print{${D}{--bg:#fff;--card:#fff;--ink:#1f2a2e;--muted:#5d6a70;--line:#e3ded3}}
  `;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'theme-btn';
  const apply = () => {
    const t = current();
    document.documentElement.dataset.theme = t;
    btn.textContent = t === 'dark' ? '☀️' : '🌙';
    btn.title = t === 'dark' ? '切換成淺色' : '切換成深色';
    btn.setAttribute('aria-label', btn.title);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === 'dark' ? '#1e2528' : '#1f6f5c';
  };
  btn.addEventListener('click', () => { set(current() === 'dark' ? 'light' : 'dark'); apply(); });
  (document.getElementById('status') || document.querySelector('header.top') || document.body).appendChild(btn);
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (!get()) apply(); });
  apply();
})();
