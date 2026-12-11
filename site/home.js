/* 後埔國小：首頁改成「充電車清單」
 * 每台車一列：代號方塊、車名、平均電量、要處理台數，點一下在原地展開每格電量和功能鍵（複製清單、巡車單、QR 碼，呼叫 cart.js 的 window.hpesCart）。
 * 單車頁（#cart=…）保留給掃 QR 碼的保管老師。
 * 使用率分頁的每車格子也改成同樣的清單，點一下展開。
 * 原本的總覽、今日巡檢、格子圖、很久沒回報等，收進「全校要處理」那一列，點開才看到。
 * 只讀 data.json，不改原本的程式。
 */
(() => {
  'use strict';
  const KEY = 'hpes-home-detail';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hrs = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600e3 : Infinity);
  const isAC2 = (d) => !!d.mdmExpiresAt && new Date(d.mdmExpiresAt).getTime() < Date.now();
  const ac2Soon = (d) => !!d.mdmExpiresAt && !isAC2(d) && new Date(d.mdmExpiresAt).getTime() - Date.now() < 30 * 864e5;
  const FLAGS = ['critical', 'persist', 'night', 'low'];
  const isCart = (l) => /^[A-Za-z]{1,2}\s*車/.test(l);
  const badgeChar = (l) => { const m = /^([A-Za-z]{1,2})\s*車/.exec(l); return m ? m[1].toUpperCase() : [...l][0]; };
  const shortName = (l) => l.replace(/（.*?）/, '');

  const style = document.createElement('style');
  style.textContent = `
  #homeList{padding:0;background:none;border:0;box-shadow:none}
  .h-sec{margin:18px 0 8px;font-size:var(--fs-lg);font-weight:800;padding-left:6px}
  .h-group{background:var(--card);border-radius:18px;overflow:hidden;border:1px solid var(--line)}
  .h-row{display:flex;align-items:center;gap:14px;width:100%;padding:12px 16px;border:0;background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer;position:relative;min-height:62px}
  .h-row + .h-row::before{content:"";position:absolute;top:0;left:70px;right:0;border-top:1px solid var(--line)}
  .h-row:hover,.h-row:focus-visible{background:var(--bg)}
  .h-badge{width:40px;height:40px;border-radius:10px;color:#fff;display:grid;place-items:center;font-weight:800;font-size:19px;flex:none}
  .h-name{flex:1;font-size:var(--fs-md);font-weight:600;min-width:0}
  .h-name small{display:block;color:var(--muted);font-weight:400;font-size:13px}
  .h-pct{font-size:var(--fs-md);font-weight:800;font-variant-numeric:tabular-nums}
  .h-warn{background:var(--crit);color:#fff;border-radius:999px;font-size:12px;font-weight:700;padding:1px 8px;white-space:nowrap}
  .h-chev{color:var(--muted);font-size:22px;line-height:1;flex:none}
  .h-alert .h-name{font-weight:800}
  .b-item + .b-item > .h-row::before{content:"";position:absolute;top:0;left:70px;right:0;border-top:1px solid var(--line)}
  .b-detail{padding:0 16px 14px 70px}
  .b-sum{margin:0 0 10px;font-size:var(--fs-sm)}
  .b-acts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}
  @media (max-width:420px){.b-acts{grid-template-columns:1fr 1fr}.b-acts .b-go:last-child{grid-column:span 2}}
  .b-go{display:block;width:100%;border:1px solid var(--brand);background:none;color:var(--brand);border-radius:12px;padding:10px 12px;font:inherit;font-size:var(--fs-sm);font-weight:700;cursor:pointer;min-height:44px}
  @media (max-width:480px){.b-detail{padding:0 12px 12px}}
  body.home-compact main > #tiles,
  body.home-compact main > #todo,
  body.home-compact main > section:has(#carts),
  body.home-compact main > section:has(#staleList),
  body.home-compact main > .ac2-home,
  body.home-compact main > .how{display:none!important}
  body.cart-mode #homeList{display:none!important}
  /* 2026-12-11：全校電量總覽卡（圓環＋三個數字＋一句話列出要去哪幾台車） */
  .s-card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px 18px;margin-top:6px}
  .s-card h2{margin:0 0 10px;font-size:var(--fs-md);color:var(--muted);font-weight:800}
  .s-top{display:grid;grid-template-columns:auto 1fr;gap:clamp(14px,4vw,28px);align-items:center}
  .s-ring{width:clamp(112px,30vw,150px);height:auto;display:block}
  .s-ring text{font-family:inherit;fill:var(--ink)}
  .s-rows{display:grid;gap:8px}
  .s-row{display:flex;align-items:baseline;gap:10px;font-size:var(--fs-md)}
  .s-row i{width:12px;height:12px;border-radius:50%;flex:none;align-self:center}
  .s-row span{flex:1}
  .s-row b{font-size:clamp(24px,6vw,30px);font-weight:900;font-variant-numeric:tabular-nums;line-height:1}
  .s-sub{font-size:var(--fs-sm);color:var(--muted);margin:-4px 0 0 22px}
  .s-sub i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px}
  .s-lines{border-top:1px solid var(--line);margin-top:14px;padding-top:10px;display:grid;gap:6px;font-size:var(--fs-sm);line-height:1.6}
  .s-lines p{margin:0}
  .s-lines b{font-weight:800}
  .s-more{margin-top:10px;border:0;background:none;color:var(--brand);font:inherit;font-size:var(--fs-sm);font-weight:700;cursor:pointer;padding:6px 0}
  body:not(.cart-mode) #cartPage{display:none!important}
  `;
  document.head.appendChild(style);

  const main = document.querySelector('main');
  const box = document.createElement('section');
  box.id = 'homeList';
  box.className = 'panel';
  // 放在電量／使用率分頁的下面、原本內容的上面
  const anchor = document.getElementById('tiles');
  if (anchor) anchor.before(box); else main.prepend(box);
  // 已經在使用率或單車頁時先藏起來（之後切換由原本程式處理）
  const up = document.getElementById('usage');
  box.hidden = document.body.classList.contains('cart-mode') || !!(up && !up.hidden);

  let open = false;
  try { open = localStorage.getItem(KEY) === '1'; } catch (e) { /* 沒關係 */ }
  const applyOpen = () => document.body.classList.toggle('home-compact', !open);
  applyOpen();

  let data = null;
  const openB = new Set(); // 電量頁展開中的車

  function stat(label) {
    const th = data.thresholds || { low: 50, critical: 20, staleHours: 72 };
    const list = (data.devices || []).filter((d) => d.cartLabel === label);
    const gone = list.filter((d) => isAC2(d) || hrs(d.reportedAt) > th.staleHours);
    const todo = list.filter((d) => !gone.includes(d) && ((d.flags || []).some((f) => FLAGS.includes(f)) || ac2Soon(d)));
    const live = list.filter((d) => !gone.includes(d) && d.battery != null);
    const avg = live.length ? Math.round(live.reduce((a, d) => a + d.battery, 0) / live.length) : null;
    return { th, list, gone, todo, avg };
  }

  function row(label) {
    const s = stat(label);
    const need = s.todo.length + s.gone.length;
    let c = 'var(--ok)';
    if (s.avg == null) c = 'var(--stale)';
    else if (s.avg < s.th.low) c = 'var(--crit)';
    const sub = `${s.list.length} 台${s.gone.length ? `・${s.gone.length} 台沒回報` : ''}`;
    const isOpen = openB.has(label);
    return `<div class="b-item"><button type="button" class="h-row${s.avg != null && s.avg < s.th.low ? ' h-alert' : ''}" data-cart="${esc(label)}" aria-expanded="${isOpen}">
      <span class="h-badge" style="background:${c}">${esc(badgeChar(label))}</span>
      <span class="h-name">${esc(shortName(label))}<small>${sub}</small></span>
      ${need ? `<span class="h-warn" title="要處理 ${s.todo.length} 台、沒回報 ${s.gone.length} 台">${need}</span>` : ''}
      <span class="h-pct" style="color:${c}">${s.avg == null ? '—' : `${s.avg}%`}</span>
      <span class="h-chev" aria-hidden="true">${isOpen ? '⌃' : '›'}</span></button>
      ${isOpen ? detail(label, s) : ''}</div>`;
  }

  // 展開後：每格電量（跟單車頁同樣的格子），下面一顆按鈕到完整車頁
  const AC2C = '#9b3fb5'; const CONNC = '#2b7bd9';
  const pad = (n) => String(n).padStart(2, '0');
  const slotText = (d) => (d.kind === 'other' || d.slot == null ? d.name : pad(d.slot));
  function detail(label, s) {
    const th = s.th;
    const list = [...s.list].sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name));
    const ok = s.list.length - s.todo.length - s.gone.length;
    const cell = (d) => {
      if (isAC2(d)) return `<div class="c-slot ac2" style="--c:${AC2C}" title="${esc(d.name)}・管理描述檔過期"><span class="n">${esc(slotText(d))}</span><span class="v">AC2</span></div>`;
      const h = hrs(d.reportedAt);
      if (h > th.staleHours) {
        if (hrs(d.contactAt) <= th.staleHours) return `<div class="c-slot conn" style="--c:${CONNC}" title="${esc(d.name)}・有連線，電量沒更新"><span class="n">${esc(slotText(d))}</span><span class="v">連線</span></div>`;
        return `<div class="c-slot gone" style="--c:var(--stale)" title="${esc(d.name)}"><span class="n">${esc(slotText(d))}</span><span class="v"><small>離線</small>${Number.isFinite(h) ? `${Math.floor(h / 24)}天` : '?'}</span></div>`;
      }
      let c = 'var(--ok)';
      if (d.battery != null && d.battery < th.low) c = 'var(--low)';
      if (d.battery != null && d.battery < th.critical) c = 'var(--crit)';
      if ((d.flags || []).includes('night')) c = 'var(--night)';
      return `<div class="c-slot${h > 4 ? ' old' : ''}" style="--c:${c}" title="${esc(d.name)}"><span class="n">${esc(slotText(d))}</span><span class="bt" style="--p:${Math.max(0, Math.min(100, d.battery ?? 0))}%"><b>${d.battery ?? '?'}%</b></span><span class="nub"></span></div>`;
    };
    return `<div class="b-detail">
      <p class="b-sum"><b style="color:var(--crit)">要處理 ${s.todo.length}</b>・<b style="color:var(--muted)">沒回報 ${s.gone.length}</b>・<b style="color:var(--ok)">正常 ${ok}</b></p>
      <div class="c-grid">${list.map(cell).join('')}</div>
      <div class="b-acts">
        <button type="button" class="b-go" data-fn="copyTodo" data-l="${esc(label)}">📋 複製要處理清單</button>
        <button type="button" class="b-go" data-fn="printSheets" data-l="${esc(label)}">🖨️ 列印巡車單</button>
        <button type="button" class="b-go" data-fn="showQR" data-l="${esc(label)}">▦ QR 碼</button>
      </div>
    </div>`;
  }

  // ---- 全校電量總覽卡：數字跟每台車那一列用同一套判斷（stat），兩邊一定對得起來 ----
  const letters = (ls) => {
    const c = ls.filter(isCart).map(badgeChar).sort((x, y) => x.localeCompare(y, 'en'));
    const o = ls.filter((l) => !isCart(l)).map(shortName);
    return [c.length ? `${c.join('、')} 車` : '', ...o].filter(Boolean).join('、');
  };
  function summary(labels) {
    let todo = 0; let gone = 0; let ac2 = 0; let total = 0;
    const todoL = []; const allGone = []; const mostGone = []; const ac2L = [];
    labels.forEach((l) => {
      const s = stat(l);
      if (!s.list.length) return;
      const a = s.list.filter(isAC2).length;
      total += s.list.length; todo += s.todo.length; gone += s.gone.length; ac2 += a;
      if (s.todo.length) todoL.push(l);
      if (s.gone.length === s.list.length) allGone.push(l);
      else if (s.gone.length / s.list.length >= 0.5) mostGone.push(l);
      if (a) ac2L.push(l);
    });
    const ok = total - todo - gone;
    // 圓環：要處理（紅）→ 沒回報（灰）→ AC2（紫）→ 正常（綠）
    const segs = [[todo, 'var(--crit)'], [gone - ac2, 'var(--stale)'], [ac2, '#9b3fb5'], [ok, 'var(--ok)']];
    const R = 52; const C = 2 * Math.PI * R; let off = 0;
    const arcs = segs.filter(([n]) => n > 0).map(([n, c]) => {
      const len = (n / (total || 1)) * C;
      const gap = len > 4 ? 2 : 0;
      const el = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${c}" stroke-width="16" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`;
      off += len; return el;
    }).join('');
    const line = (cls, label, ls, tail = '') => (ls.length ? `<p><b style="color:${cls}">${label}：</b>${esc(letters(ls))}${tail}</p>` : '');
    return `<div class="s-card">
      <h2>全校電量</h2>
      <div class="s-top">
        <svg class="s-ring" viewBox="0 0 140 140" role="img" aria-label="全校 ${total} 台：要處理 ${todo}、沒回報 ${gone}、正常 ${ok}">
          <circle cx="70" cy="70" r="${R}" fill="none" stroke="var(--line)" stroke-width="16"/>${arcs}
          <text x="70" y="72" text-anchor="middle" font-size="30" font-weight="900">${total}</text>
          <text x="70" y="94" text-anchor="middle" font-size="13" style="fill:var(--muted)">台</text></svg>
        <div class="s-rows">
          <div class="s-row"><i style="background:var(--crit)"></i><span>要處理</span><b>${todo}</b></div>
          <div class="s-row"><i style="background:var(--stale)"></i><span>沒回報</span><b>${gone}</b></div>
          ${ac2 ? `<div class="s-sub"><i style="background:#9b3fb5"></i>其中 AC2 ${ac2} 台</div>` : ''}
          <div class="s-row"><i style="background:var(--ok)"></i><span>正常</span><b>${ok}</b></div>
        </div>
      </div>
      ${todoL.length + allGone.length + mostGone.length + ac2L.length ? `<div class="s-lines">
        ${line('var(--crit)', '要處理', todoL)}
        ${line('var(--muted)', '整車沒回報', allGone)}
        ${line('var(--muted)', '大多沒回報', mostGone)}
        ${line('#9b3fb5', '要用 AC2 重置', ac2L, `，共 ${ac2} 台（管理描述檔已過期，遠端救不回來）`)}
      </div>` : '<div class="s-lines"><p>全部平板電量正常、都有回報 👍</p></div>'}
      <button type="button" class="s-more" data-act="detail" aria-expanded="${open}">${open ? '收起全校細節 ⌃' : '看全校細節（巡檢任務、格子圖、很久沒回報）⌄'}</button>
    </div>`;
  }

  function render() {
    const seen = new Set();
    const labels = [];
    for (const l of [...(data.carts || []), ...(data.devices || []).map((d) => d.cartLabel)]) if (!seen.has(l)) { seen.add(l); labels.push(l); }
    const carts = labels.filter(isCart).sort((a, b) => a.localeCompare(b, 'en'));
    const others = labels.filter((l) => !isCart(l));
    box.innerHTML = `
      ${summary(labels)}
      <h2 class="h-sec">充電車</h2>
      <div class="h-group">${carts.map(row).join('')}</div>
      ${others.length ? `<h2 class="h-sec">其他群組</h2><div class="h-group">${others.map(row).join('')}</div>` : ''}`;
  }

  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.fn) {
      // 功能在 cart.js（window.hpesCart）；萬一還沒載到新版，就改開那台車的完整頁
      const api = window.hpesCart;
      const l = b.dataset.l;
      if (api && typeof api[b.dataset.fn] === 'function') api[b.dataset.fn](b.dataset.fn === 'printSheets' ? [l] : l);
      else location.hash = '#cart=' + encodeURIComponent(l);
      return;
    }
    if (b.dataset.cart) {
      const l = b.dataset.cart;
      if (openB.has(l)) openB.delete(l); else openB.add(l);
      const item = b.closest('.b-item');
      if (item && data) item.outerHTML = row(l);
      return;
    }
    if (b.dataset.act === 'detail') {
      open = !open;
      try { localStorage.setItem(KEY, open ? '1' : '0'); } catch (err) { /* 沒關係 */ }
      applyOpen();
      if (data) render();
      if (open) document.getElementById('tiles')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  async function load() {
    try {
      const r = await fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      data = await r.json();
    } catch (e) {
      if (!data) box.innerHTML = '<p class="hint">讀不到資料，請稍後重新整理。</p>';
      return;
    }
    render();
  }

  // 單車頁左上角加「‹ 全部充電車」（主畫面 App 沒有上一頁鍵）；按鈕交給 cart.js 的 data-act="home" 處理
  const cartPage = document.getElementById('cartPage');
  const addBack = () => {
    const top = cartPage?.querySelector('.c-top');
    if (top && !top.querySelector('[data-act="home"]') && !document.body.classList.contains('solo')) {
      top.insertAdjacentHTML('afterbegin', '<button class="c-btn" type="button" data-act="home">‹ 全部充電車</button>');
    }
  };
  if (cartPage) { new MutationObserver(addBack).observe(cartPage, { childList: true }); addBack(); }

  // ---- 使用率分頁：每車也改成清單，點一下才展開格子 ----
  const usage = document.getElementById('usage');
  const openU = new Set();
  const listifyUsage = () => {
    // 「只看有未的車」拿掉了：若以前勾過，先取消勾選讓清單顯示全部
    const ob = usage?.querySelector('#uOnlyBad');
    if (ob && ob.checked) { ob.checked = false; ob.dispatchEvent(new Event('change', { bubbles: true })); return; }
    const wrap = usage?.querySelector('.u-carts');
    if (!wrap || wrap.dataset.listed) return;
    const cards = [...wrap.querySelectorAll('.u-cart')];
    if (!cards.length) return;
    wrap.dataset.listed = '1';
    const item = (card) => {
      const label = card.querySelector('h3 span')?.textContent || '';
      const pctEl = card.querySelector('h3 small b');
      const good = pctEl?.classList.contains('u-good');
      const pct = pctEl?.textContent || '';
      const total = card.querySelectorAll('.u-slot').length;
      const miss = card.querySelectorAll('.u-slot.miss, .u-slot.ac2').length;
      const grid = card.querySelector('.u-grid');
      const c = good ? 'var(--ok)' : 'var(--crit)';
      const el = document.createElement('div');
      el.className = 'u-item';
      el.innerHTML = `<button type="button" class="h-row${good ? '' : ' h-alert'}" data-ucart="${esc(label)}" aria-expanded="${openU.has(label)}">
        <span class="h-badge" style="background:${c}">${esc(badgeChar(label))}</span>
        <span class="h-name">${esc(shortName(label))}<small>${total - miss}/${total} 台有連上</small></span>
        ${miss ? `<span class="h-warn" title="還沒連上 ${miss} 台">未 ${miss}</span>` : ''}
        <span class="h-pct" style="color:${c}">${esc(pct)}</span>
        <span class="h-chev" aria-hidden="true">${openU.has(label) ? '⌃' : '›'}</span></button>`;
      if (grid) { grid.classList.add('u-open'); grid.hidden = !openU.has(label); el.appendChild(grid); }
      return { label, el };
    };
    const items = cards.map(item);
    const carts = items.filter((x) => isCart(x.label)).sort((a, b) => a.label.localeCompare(b.label, 'en'));
    const others = items.filter((x) => !isCart(x.label));
    const group = (title, list) => {
      if (!list.length) return [];
      const h = document.createElement('h2'); h.className = 'h-sec'; h.textContent = title;
      const g = document.createElement('div'); g.className = 'h-group';
      list.forEach((x) => g.appendChild(x.el));
      return [h, g];
    };
    wrap.replaceChildren(...group('充電車', carts), ...group('其他群組', others));
    wrap.classList.add('u-listed');
  };
  if (usage) {
    const us = document.createElement('style');
    us.textContent = `
    .u-filter label.chk:has(#uOnlyBad){display:none}
    .u-carts.u-listed{display:block}
    .u-carts.u-listed .h-sec:first-child{margin-top:4px}
    .u-item + .u-item > .h-row::before{content:"";position:absolute;top:0;left:70px;right:0;border-top:1px solid var(--line)}
    .u-grid.u-open[hidden]{display:none}
    .u-grid.u-open{padding:0 16px 14px 70px}
    @media (max-width:480px){.u-grid.u-open{padding:0 12px 12px}}
    `;
    document.head.appendChild(us);
    new MutationObserver(listifyUsage).observe(usage, { childList: true });
    listifyUsage();
    usage.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ucart]');
      if (!b) return;
      const label = b.dataset.ucart;
      const grid = b.parentElement.querySelector('.u-grid');
      const show = !openU.has(label);
      if (show) openU.add(label); else openU.delete(label);
      if (grid) grid.hidden = !show;
      b.setAttribute('aria-expanded', String(show));
      b.querySelector('.h-chev').textContent = show ? '⌃' : '›';
    });
  }

  document.getElementById('reload')?.addEventListener('click', () => setTimeout(load, 300));
  setInterval(load, 5 * 60 * 1000);
  load();
})();
