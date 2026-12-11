/* 後埔國小：每台充電車的獨立頁＋QR 碼
 * 網址 …/#cart=R%20車 只顯示那台車：電量、要處理的平板、本週使用率。
 * QR 碼可單張列印貼在車上，或一次印全部車。只讀 data.json，不改原本的電量程式。
 */
(() => {
  'use strict';
  const QR_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  const TZ_MS = 8 * 3600e3;
  const FLAG = {
    critical: { t: '電量危險', c: 'var(--crit)', why: '低於 20%，請檢查充電線有沒有插好。' },
    persist: { t: '連續低電量', c: 'var(--crit)', why: '連續兩次都低於 50% 而且沒回升，表示沒在充電，請檢查充電線。' },
    night: { t: '半夜沒充飽', c: 'var(--night)', why: '半夜回報時還不到 80%，充電線可能鬆了或壞了。' },
    low: { t: '電量偏低', c: 'var(--low)', why: '低於 50%，留意一下有沒有在充電。' },
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const slotText = (d) => (d.kind === 'other' || d.slot == null ? d.name : pad(d.slot));
  const hrs = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600e3 : Infinity);
  const ago = (iso, verb = '回報') => {
    const h = hrs(iso);
    if (!Number.isFinite(h)) return `沒有${verb}紀錄`;
    if (h < 1) return `${Math.max(1, Math.round(h * 60))} 分鐘前${verb}`;
    if (h < 24) return `${Math.round(h)} 小時前${verb}`;
    const d = Math.floor(h / 24);
    return d < 60 ? `${d} 天前${verb}` : `${Math.round(d / 30)} 個月前${verb}`;
  };
  const weekStart = () => {
    const t = new Date(Date.now() + TZ_MS);
    const dow = (t.getUTCDay() + 6) % 7;
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - dow) - TZ_MS);
  };
  /* 專車模式：QR 碼網址帶 ?solo=1，掃進來只看得到這台車（隱藏車子選單、全校使用率連結；不是安全限制，只是畫面精簡） */
  const SOLO = /[?&]solo=1(&|$)/.test(location.search);
  const cartUrl = (label) => `${location.origin}${location.pathname}?solo=1#cart=${encodeURIComponent(label)}`;
  const badgeChar = (label) => {
    const m = /^([A-Za-z]{1,2})\s*車/.exec(label);
    return m ? m[1].toUpperCase() : [...label][0];
  };
  const PALETTE = ['#d93a2b', '#1f6f5c', '#5b5bd6', '#e8890c', '#2b7bd9', '#9b3fb5', '#2f9e5b', '#c2185b'];
  const colorOf = (label) => PALETTE[[...label].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
  // AC2：管理描述檔過期（遠端救不回來，要用 Apple Configurator 2 重置）
  const AC2C = '#9b3fb5';
  const CONNC = '#2b7bd9'; // 有開機連網，只是電量沒更新
  const DAY = 864e5;
  const isAC2 = (d) => !!d.mdmExpiresAt && new Date(d.mdmExpiresAt).getTime() < Date.now();
  const ac2Soon = (d) => !!d.mdmExpiresAt && !isAC2(d) && new Date(d.mdmExpiresAt).getTime() - Date.now() < 30 * DAY;
  const ymd = (iso) => { const t = new Date(new Date(iso).getTime() + TZ_MS); return `${t.getUTCFullYear()}/${t.getUTCMonth() + 1}/${t.getUTCDate()}`; };

  let data = null;

  // ---- 樣式 ----
  const style = document.createElement('style');
  style.textContent = `
  .cartnav{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 0 4px;scrollbar-width:thin}
  .cartnav .lbl{color:var(--muted);font-size:var(--fs-sm);white-space:nowrap}
  .cartnav a,.cartnav button{flex:none;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 12px;font:inherit;font-size:var(--fs-sm);text-decoration:none;cursor:pointer;white-space:nowrap;min-height:36px;display:inline-flex;align-items:center}
  .cartnav a:hover{border-color:var(--brand)}
  .cartnav select{flex:1 1 180px;max-width:300px;min-height:42px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:12px;padding:6px 10px;font:inherit;font-size:var(--fs-md)}
  .cartnav .qrall{background:var(--brand);color:#fff;border-color:var(--brand)}
  #cartPage .c-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px}
  #cartPage .c-top .sp{flex:1}
  #cartPage .c-btn{border:1px solid var(--line);background:var(--card);border-radius:999px;padding:8px 14px;font:inherit;font-size:var(--fs-sm);cursor:pointer;min-height:40px;color:var(--ink)}
  #cartPage .c-btn.pri{background:var(--brand);color:#fff;border-color:var(--brand)}
  /* 2026-12-11：手機上「複製清單／巡車單／QR 碼」排成一樣寬的一列，「‹ 全部充電車」單獨一行靠左 */
  @media (max-width:600px){
    #cartPage .c-top{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;align-items:stretch}
    #cartPage .c-top .sp{display:none}
    #cartPage .c-top [data-act="home"]{grid-column:1/-1;justify-self:start}
    #cartPage .c-top .c-btn:not([data-act="home"]){border-radius:14px;padding:8px 6px;line-height:1.25;text-align:center}
  }
  .c-head{display:flex;gap:14px;align-items:center;margin-bottom:6px}
  .c-badge{width:64px;height:64px;border-radius:16px;color:#fff;display:grid;place-items:center;font-size:30px;font-weight:800;flex:none}
  .c-head h2{margin:0;font-size:var(--fs-lg)}
  .c-head p{margin:2px 0 0;color:var(--muted);font-size:var(--fs-sm)}
  .c-sum{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:14px 0}
  .c-sum div{background:var(--bg);border-radius:12px;padding:10px 12px;border-top:4px solid var(--c)}
  .c-sum b{display:block;font-size:var(--fs-xl);line-height:1.1}
  .c-sum span{color:var(--muted);font-size:var(--fs-sm)}
  .c-list{display:grid;gap:10px;margin:8px 0 6px}
  .c-item{display:grid;grid-template-columns:auto 1fr;gap:12px;align-items:start;border:1px solid var(--line);border-radius:12px;padding:10px 12px}
  .c-item .no{font-size:26px;font-weight:800;min-width:48px}
  .c-item .pc{font-weight:800;font-size:var(--fs-md)}
  .c-tag{display:inline-block;border-radius:999px;padding:1px 9px;color:#fff;font-size:13px;margin:0 4px 4px 0}
  .c-item p{margin:2px 0;font-size:var(--fs-sm);color:var(--muted)}
  body.solo .cartnav,body.solo [data-act="usage"]{display:none!important}
  /* 2026-12-11：保管老師掃 QR 進來的單頁，不顯示「複製清單／列印巡車單／QR 碼」與需要通關碼的「更新資料」 */
  body.solo #cartPage .c-top [data-act="copy"],body.solo #cartPage .c-top [data-act="sheet"],body.solo #cartPage .c-top [data-act="qr"],body.solo .run-btn{display:none!important}
  .c-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(62px,1fr));gap:7px}
  .c-slot{border:2px solid var(--c);border-radius:10px;padding:4px 2px;text-align:center;background:var(--card);position:relative;overflow:hidden;min-height:58px}
  .c-slot .n{display:block;font-size:13px;color:var(--muted);position:relative}
  .c-slot .v{display:block;font-size:20px;font-weight:800;position:relative}
  .c-slot .fill{position:absolute;left:0;right:0;bottom:0;background:var(--c);opacity:.18}
  .c-slot.old{opacity:.5}
  .c-slot.gone{border-style:dashed;border-color:var(--stale)}
  .c-slot.gone .v{font-size:15px;color:var(--muted);line-height:1.15}
  .c-slot.gone .v small{display:block;font-size:12px;font-weight:600}
  .c-slot .bt{position:relative;display:inline-block;width:46px;height:24px;margin:3px 5px 2px 0;border:2px solid var(--c);border-radius:6px;overflow:hidden;vertical-align:middle;box-sizing:border-box}
  .c-slot .bt::before{content:"";position:absolute;left:0;top:0;bottom:0;width:var(--p);background:var(--c);opacity:.28}
  .c-slot .bt b{position:relative;display:block;font-size:14px;font-weight:800;line-height:20px;letter-spacing:-.3px}
  .c-slot .nub{display:inline-block;width:4px;height:10px;margin-left:-5px;background:var(--c);border-radius:0 3px 3px 0;vertical-align:middle}
  .c-slot.ac2{background:#f6eefa}
  .c-slot.ac2 .v{color:#9b3fb5;font-size:16px}
  .c-gone{display:flex;flex-wrap:wrap;gap:8px}
  .c-gone div{border:2px dashed var(--stale);border-radius:12px;padding:6px 12px;text-align:center;min-width:76px}
  .c-gone div.ac2{border:2px solid #9b3fb5;background:#f6eefa}
  .c-gone b{display:block;font-size:var(--fs-md)}
  .c-gone span{font-size:13px;color:var(--muted)}
  .c-gone div.ac2 span{color:#9b3fb5;font-weight:700}
  .ac2-home ul{margin:6px 0 0;padding-left:20px}
  .ac2-home li{margin:4px 0}
  .c-slot.conn{border-style:dashed;border-color:#2b7bd9}
  .c-slot.conn .v{font-size:15px;color:#2b7bd9}
  .c-gone div.conn{border-color:#2b7bd9}
  .c-gone div.conn span{color:#2b7bd9;font-weight:700}
  .c-legend{display:flex;flex-wrap:wrap;gap:6px 14px;color:var(--muted);font-size:var(--fs-sm);margin:10px 0 0}
  .c-legend i{display:inline-block;width:12px;height:12px;border-radius:3px;border:2px solid var(--c);margin-right:4px;vertical-align:-1px}
  .c-use{display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--bg);border-radius:12px;padding:12px 14px}
  .c-use b{font-size:var(--fs-xl)}
  .c-sec{margin-top:22px}
  .c-sec h3{margin:0 0 8px;font-size:var(--fs-md)}
  .qr-dlg{border:0;border-radius:18px;padding:22px;max-width:360px;width:calc(100% - 32px);text-align:center}
  .qr-dlg::backdrop{background:rgba(0,0,0,.45)}
  .qr-dlg .qr-box{display:grid;place-items:center;margin:12px 0}
  .qr-dlg .qr-box img,.qr-dlg .qr-box canvas{width:220px!important;height:220px!important}
  .qr-dlg h3{margin:0;font-size:var(--fs-lg)}
  .qr-dlg p{color:var(--muted);font-size:var(--fs-sm);word-break:break-all}
  .qr-dlg .row{display:flex;gap:8px;justify-content:center;margin-top:12px}
  body.cart-mode .vtabs{display:none!important}
  `;
  document.head.appendChild(style);

  // ---- 首頁：各車快速按鈕 ----
  const header = document.querySelector('header.top');
  const nav = document.createElement('nav');
  nav.className = 'wrap cartnav';
  nav.setAttribute('aria-label', '各充電車');
  header.after(nav);

  // ---- 單車頁 ----
  const main = document.querySelector('main');
  const page = document.createElement('section');
  page.id = 'cartPage';
  page.className = 'panel';
  page.hidden = true;
  main.prepend(page);

  const currentCart = () => {
    const m = /^#cart=(.+)$/.exec(location.hash);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return null; }
  };

  function labels() {
    const seen = new Set();
    const out = [];
    for (const l of data.carts || []) if (!seen.has(l)) { seen.add(l); out.push(l); }
    for (const d of data.devices || []) if (!seen.has(d.cartLabel)) { seen.add(d.cartLabel); out.push(d.cartLabel); }
    return out;
  }

  function renderNav() {
    const cur = currentCart() || '';
    nav.innerHTML = `<label class="lbl" for="cartSel">🚗 看單一台車：</label><select id="cartSel">
      <option value="">全部充電車</option>${labels()
      .map((l) => `<option value="${esc(l)}"${l === cur ? ' selected' : ''}>${esc(l.replace(/（.*?）/, ''))}</option>`).join('')}</select>
      <button type="button" class="qrall" id="sheetAll">🖨️ 各車巡車單</button>
      <button type="button" class="qrall" id="qrAll">🖨️ 列印全部 QR 碼</button>`;
  }

  function status(d, th) {
    if (isAC2(d)) return { key: 'ac2', c: AC2C };
    const h = hrs(d.reportedAt);
    if (h > th.staleHours) return hrs(d.contactAt) <= th.staleHours ? { key: 'conn', c: CONNC } : { key: 'gone', c: 'var(--stale)' };
    const f = d.flags || [];
    let c = 'var(--ok)';
    if (d.battery != null && d.battery < th.low) c = 'var(--low)';
    if (d.battery != null && d.battery < th.critical) c = 'var(--crit)';
    if (f.includes('night')) c = 'var(--night)';
    return { key: h > 4 ? 'old' : 'fresh', c };
  }

  function renderCart(label) {
    const th = data.thresholds || { low: 50, critical: 20, staleHours: 72 };
    const list = (data.devices || []).filter((d) => d.cartLabel === label)
      .sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name));
    if (!list.length) {
      page.innerHTML = `<div class="c-top"><button class="c-btn" type="button" data-act="home">‹ 全部充電車</button></div>
        <p>找不到「${esc(label)}」，可能車名改了。請回到首頁重新選。</p>`;
      return;
    }
    const gone = list.filter((d) => isAC2(d) || hrs(d.reportedAt) > th.staleHours);
    const ac2 = gone.filter(isAC2);
    const conn = gone.filter((d) => !isAC2(d) && hrs(d.contactAt) <= th.staleHours);
    const todo = list.filter((d) => !gone.includes(d) && ((d.flags || []).some((f) => FLAG[f]) || ac2Soon(d)));
    todo.sort((a, b) => (a.battery ?? 101) - (b.battery ?? 101));
    const ok = list.length - gone.length - todo.length;
    const ws = weekStart();
    const used = list.filter((d) => d.contactAt && new Date(d.contactAt) >= ws);
    const notUsed = list.filter((d) => !(d.contactAt && new Date(d.contactAt) >= ws));
    const upct = Math.round((used.length / list.length) * 1000) / 10;
    const gen = data.generatedAt ? new Date(data.generatedAt) : null;
    const genTxt = gen ? (() => { const t = new Date(gen.getTime() + TZ_MS); return `${t.getUTCMonth() + 1}/${t.getUTCDate()} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`; })() : '—';

    page.innerHTML = `
      <div class="c-top">
        <span class="sp"></span>
        <button class="c-btn" type="button" data-act="copy">📋 複製要處理清單</button>
        <button class="c-btn" type="button" data-act="sheet">🖨️ 列印巡車單</button>
        <button class="c-btn pri" type="button" data-act="qr">▦ QR 碼</button>
      </div>
      <div class="c-head">
        <div class="c-badge" style="background:${colorOf(label)}">${esc(badgeChar(label))}</div>
        <div><h2>${esc(label)}・iPad 電量</h2><p>資料時間 ${genTxt}（${ago(data.generatedAt, '更新')}）・上班日 8–18 點每小時更新</p></div>
      </div>
      <div class="c-sec" style="margin-top:12px"><h3>📊 本週使用率</h3>
        <div class="c-use">
          <b style="color:${upct >= 90 ? 'var(--ok)' : 'var(--crit)'}">${upct}%</b>
          <span>${used.length}/${list.length} 台這週有連上管理系統${upct >= 90 ? '，已達 90% 👍' : ''}</span>
        </div>
        ${notUsed.length ? `<p class="hint">還沒連上：${notUsed.map((d) => esc(slotText(d))).join('、')}。開機、連上學校 Wi-Fi 一次就算。</p>` : ''}
        <p class="hint"><a href="./#usage" data-act="usage">看全校使用率 ›</a></p>
      </div>
      <div class="c-sum">
        <div style="--c:var(--crit)"><b>${todo.length}</b><span>要處理</span></div>
        <div style="--c:var(--stale)"><b>${gone.length}</b><span>沒回報${ac2.length ? `（含 AC2 ${ac2.length} 台）` : ''}</span></div>
        <div style="--c:var(--ok)"><b>${ok}</b><span>正常</span></div>
      </div>

      <div class="c-sec"><h3>🔧 要處理的平板</h3>
        ${todo.length ? `<div class="c-list">${todo.map((d) => `
          <div class="c-item"><div class="no">${esc(slotText(d))}</div><div>
            <span class="pc" style="color:${status(d, th).c}">${d.battery ?? '?'}%</span>
            ${(d.flags || []).filter((f) => FLAG[f]).map((f) => `<span class="c-tag" style="background:${FLAG[f].c}">${FLAG[f].t}</span>`).join('')}
            ${ac2Soon(d) ? `<span class="c-tag" style="background:${AC2C}">描述檔 ${ymd(d.mdmExpiresAt)} 到期</span>` : ''}
            <p>${esc((d.flags || []).some((f) => FLAG[f]) ? FLAG[(d.flags || []).find((f) => FLAG[f])].why : '管理描述檔快到期了。到期前請開機、連上學校 Wi-Fi，讓 Jamf 有機會自動更新；過期就要用 AC2 重置。')}</p>
            <p>${esc(d.name)}・${ago(d.reportedAt)}</p></div></div>`).join('')}</div>`
        : '<p class="hint">這台車目前沒有要處理的平板 👍</p>'}
      </div>

      <div class="c-sec"><h3>🔋 每一台的電量</h3>
        <div class="c-grid">${list.map((d) => {
          const s = status(d, th);
          if (s.key === 'ac2') return `<div class="c-slot ac2" style="--c:${AC2C}" title="${esc(d.name)}・管理描述檔 ${ymd(d.mdmExpiresAt)} 過期"><span class="n">${esc(slotText(d))}</span><span class="v">AC2</span></div>`;
          if (s.key === 'conn') return `<div class="c-slot conn" style="--c:${CONNC}" title="${esc(d.name)}・${esc(ago(d.contactAt, '連線'))}，電量${esc(ago(d.reportedAt))}"><span class="n">${esc(slotText(d))}</span><span class="v">連線</span></div>`;
          const isGone = s.key === 'gone';
          const days = `<small>離線</small>${Number.isFinite(hrs(d.reportedAt)) ? `${Math.floor(hrs(d.reportedAt) / 24)}天` : '?'}`;
          return `<div class="c-slot ${isGone ? 'gone' : s.key === 'old' ? 'old' : ''}" style="--c:${s.c}" title="${esc(d.name)}・${esc(ago(d.reportedAt))}">
            <span class="n">${esc(slotText(d))}</span>${isGone ? `<span class="v">${days}</span>` : `<span class="bt" style="--p:${Math.max(0, Math.min(100, d.battery ?? 0))}%"><b>${d.battery ?? '?'}%</b></span><span class="nub"></span>`}</div>`;
        }).join('')}</div>
        <div class="c-legend">
          <span><i style="--c:var(--ok)"></i>50% 以上</span><span><i style="--c:var(--low)"></i>低於 50%</span>
          <span><i style="--c:var(--crit)"></i>低於 20%</span><span><i style="--c:var(--night)"></i>半夜沒充飽</span>
          <span>淡色：超過 4 小時沒回報</span><span><i style="--c:var(--stale);border-style:dashed"></i>離線：3 天以上沒回報（寫幾天）</span><span>🔋 電池框裡的數字＝電量</span><span><i style="--c:#2b7bd9;border-style:dashed"></i>連線：有開機連網，只是電量沒更新</span><span><i style="--c:#9b3fb5"></i>AC2：管理描述檔過期，請返廠重置 AC2</span>
        </div>
      </div>

      ${gone.length ? `<div class="c-sec"><h3>📴 沒回報（${gone.length} 台）</h3>
        <div class="c-gone">${gone.map((d) => (isAC2(d)
          ? `<div class="ac2"><b>${esc(slotText(d))}</b><span>AC2</span></div>`
          : conn.includes(d) ? `<div class="conn"><b>${esc(slotText(d))}</b><span>有連線</span></div>`
          : `<div><b>${esc(slotText(d))}</b><span>${esc(ago(d.reportedAt, ''))}</span></div>`)).join('')}</div>
        <p class="hint">${ac2.length ? `標「AC2」的 ${ac2.length} 台管理描述檔已過期、遠端救不回來，請返廠用 Apple Configurator 2 重置；` : ''}${conn.length ? `藍色「有連線」的 ${conn.length} 台有開機連網，只是電量還沒回報，通常不用處理；` : ''}${gone.length > ac2.length + conn.length ? `其他 ${gone.length - ac2.length - conn.length} 台很久沒連上 Wi-Fi，可能沒開機、沒電關機或不在車上，有空請開機連網。` : ''}</p>
      </div>` : ''}

`;
  }

  function enter(label) {
    document.body.classList.add('cart-mode');
    if (SOLO) document.body.classList.add('solo');
    [...main.children].forEach((el) => { el.hidden = el !== page; });
    const pb = document.getElementById('printSheetBtn');
    if (pb) pb.hidden = true;
    page.hidden = false;
    const sel = document.getElementById('cartSel');
    if (sel) sel.value = label;
    if (data) renderCart(label); else page.innerHTML = '<p class="hint">讀取中…</p>';
    document.title = `${label}｜平板管理`;
    window.scrollTo(0, 0);
  }

  function leave(hash = '') {
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    location.reload();
  }

  function route() {
    const label = currentCart();
    if (label) enter(label);
    else if (document.body.classList.contains('cart-mode')) leave(location.hash);
  }

  // ---- QR 碼 ----
  let qrLoading = null;
  function loadQR() {
    if (window.QRCode) return Promise.resolve();
    if (!qrLoading) {
      qrLoading = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = QR_LIB; s.onload = res; s.onerror = () => { qrLoading = null; rej(new Error('QR 產生器載入失敗')); };
        document.head.appendChild(s);
      });
    }
    return qrLoading;
  }
  async function qrDataUrl(text, size = 512) {
    await loadQR();
    const box = document.createElement('div');
    new window.QRCode(box, { text, width: size, height: size, correctLevel: window.QRCode.CorrectLevel.M });
    const canvas = box.querySelector('canvas');
    return canvas ? canvas.toDataURL('image/png') : box.querySelector('img').src;
  }

  const dlg = document.createElement('dialog');
  dlg.className = 'qr-dlg';
  document.body.appendChild(dlg);

  async function showQR(label) {
    const url = cartUrl(label);
    dlg.innerHTML = `<h3>${esc(label)}</h3><div class="qr-box">產生中…</div><p>${esc(url)}</p>
      <div class="row"><button class="c-btn pri" type="button" data-q="print">🖨️ 列印</button><button class="c-btn" type="button" data-q="close">關閉</button></div>`;
    dlg.showModal();
    try {
      const src = await qrDataUrl(url);
      dlg.querySelector('.qr-box').innerHTML = `<img src="${src}" alt="${esc(label)} QR 碼">`;
      dlg.dataset.label = label;
    } catch (e) {
      dlg.querySelector('.qr-box').textContent = '產生 QR 碼失敗，請確認有連上網路。';
    }
  }
  dlg.addEventListener('click', (e) => {
    const q = e.target.closest('[data-q]');
    if (!q) { if (e.target === dlg) dlg.close(); return; }
    if (q.dataset.q === 'close') dlg.close();
    if (q.dataset.q === 'print') printQR([dlg.dataset.label]);
  });

  async function printQR(list) {
    const w = window.open('', '_blank');
    if (!w) { alert('瀏覽器擋住了新視窗，請允許彈出視窗後再試一次。'); return; }
    w.document.write('<p style="font:16px sans-serif;padding:20px">QR 碼產生中…</p>');
    try {
      const cards = [];
      for (const l of list) cards.push({ l, src: await qrDataUrl(cartUrl(l)) });
      const school = data?.school?.shortName || '';
      w.document.open();
      w.document.write(`<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><title>充電車 QR 碼</title>
        <style>
          @page{size:A4;margin:12mm}
          body{font-family:system-ui,"Noto Sans TC","Microsoft JhengHei",sans-serif;margin:0;color:#1f2a2e}
          .sheet{display:grid;grid-template-columns:1fr 1fr;gap:10mm}
          .card{border:2px dashed #9aa1a8;border-radius:6mm;padding:8mm 6mm;text-align:center;break-inside:avoid;page-break-inside:avoid}
          .card h1{font-size:28pt;margin:0 0 2mm}
          .card img{width:48mm;height:48mm}
          .card p{margin:2mm 0 0;font-size:11pt;color:#5d6a70}
          .card p.scan{display:inline-block;text-align:left;font-size:16pt;font-weight:800;line-height:1.45}
          .card p.scan .l1{color:#111}.card p.scan .l2{color:#c62828;font-size:.8em}.card p.scan .l3{color:#2e7d32;font-size:.8em}.card p.scan>span{display:block;line-height:1.4}.card p.scan br{display:none}
          .card p.scan .ic{margin-right:0.25em}
          ${list.length === 1 ? '.sheet{grid-template-columns:1fr}.card img{width:90mm;height:90mm}.card h1{font-size:44pt}.card p.scan{font-size:22pt}' : ''}
        </style></head><body><div class="sheet">
        ${cards.map(({ l, src }) => `<div class="card"><h1>${esc(l)}</h1><img src="${src}" alt=""><p class="scan"><span class="l1">掃 QR Code 查看</span><br><span class="l2"><span class="ic">📊</span>本車使用率</span><br><span class="l3"><span class="ic">🔋</span>iPad 電量</span></p><p>後埔國小 資訊組</p></div>`).join('')}
        </div><script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
      w.document.close();
    } catch (e) {
      w.document.body.innerHTML = '<p style="font:16px sans-serif;padding:20px">產生 QR 碼失敗，請確認有連上網路後再試。</p>';
    }
  }

  // ---- 每車巡車單（一車一張：說明給老師看、單子留給老師、要處理的 iPad 帶回） ----
  function parts(label) {
    const th = data.thresholds || { low: 50, critical: 20, staleHours: 72 };
    const list = (data.devices || []).filter((d) => d.cartLabel === label)
      .sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name));
    const gone = list.filter((d) => isAC2(d) || hrs(d.reportedAt) > th.staleHours);
    const todo = list.filter((d) => !gone.includes(d) && ((d.flags || []).some((f) => FLAG[f]) || ac2Soon(d)));
    todo.sort((a, b) => (a.battery ?? 101) - (b.battery ?? 101));
    return { th, list, gone, todo };
  }

  async function printSheets(labelsToPrint) {
    const w = window.open('', '_blank');
    if (!w) { alert('瀏覽器擋住了新視窗，請允許彈出視窗後再試一次。'); return; }
    w.document.write('<p style="font:16px sans-serif;padding:20px">巡車單產生中…</p>');
    const box = '<span class="bx">□</span>';
    const today = (() => { const t = new Date(Date.now() + TZ_MS); return `${t.getUTCFullYear() - 1911}/${t.getUTCMonth() + 1}/${t.getUTCDate()}`; })();
    const school = data?.school?.shortName || '';
    try {
      const pages = [];
      for (const label of labelsToPrint) {
        const { th, list, gone, todo } = parts(label);
        const qr = await qrDataUrl(cartUrl(label), 256).catch(() => '');
        const rows = [...todo, ...gone].map((d) => {
          let why;
          if (isAC2(d)) why = '<b>AC2</b>：管理描述檔過期，請帶回資訊組重置';
          else if (gone.includes(d)) why = hrs(d.contactAt) <= th.staleHours ? '有連線，電量沒更新' : `${esc(ago(d.reportedAt))}，請開機連上 Wi-Fi`;
          else why = [...(d.flags || []).filter((f) => FLAG[f]).map((f) => FLAG[f].t), ...(ac2Soon(d) ? [`描述檔 ${ymd(d.mdmExpiresAt)} 到期`] : [])].join('、');
          return `<tr><td class="no">${esc(slotText(d))}</td><td class="pc">${isAC2(d) ? 'AC2' : gone.includes(d) ? '—' : `${d.battery ?? '?'}%`}</td><td>${why}</td>
            <td class="ck">${box}換線後會充<br>${box}換一格會充<br>${box}充電孔有問題</td><td class="ck">${box}已開機連網<br>${box}iPad 帶回資訊組</td></tr>`;
        }).join('');
        const grid = list.map((d) => {
          const s = status(d, th);
          const v = s.key === 'ac2' ? 'AC2' : s.key === 'conn' ? '連線' : s.key === 'gone' ? `離線${Math.floor(hrs(d.reportedAt) / 24) || '?'}天` : `${d.battery ?? '?'}%`;
          const mark = todo.includes(d) || gone.includes(d);
          return `<div class="g ${mark ? 'mk' : ''} ${s.key}"><span>${esc(slotText(d))}</span><b>${v}</b></div>`;
        }).join('');
        pages.push(`<section class="page">
          <header><div><h1>${esc(label)}・iPad 巡車單</h1><p>${esc(school)} 資訊組・${today} 列印・共 ${list.length} 台</p></div>${qr ? `<div class="qr"><img src="${qr}" alt=""><small>掃描看最新狀況</small></div>` : ''}</header>
          <div class="note"><b>給保管老師：</b>這台車有 <b>${todo.length + gone.length}</b> 台平板需要看一下。請照下表檢查、打勾，這張單子留在車上；勾「iPad 帶回資訊組」的平板，請貼上便利貼送到資訊組。謝謝您 🙏</div>
          ${rows ? `<table><thead><tr><th>號碼</th><th>電量</th><th>狀況</th><th colspan="2">檢查結果（打勾）</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="ok">這台車目前沒有要處理的平板 👍</p>'}
          <h2>每一格（粗框＝要看）</h2><div class="grid">${grid}</div>
          <footer>檢查人：＿＿＿＿＿＿　檢查日期：＿＿＿＿＿＿　備註：＿＿＿＿＿＿＿＿＿＿＿＿＿＿</footer>
        </section>`);
      }
      w.document.open();
      w.document.write(`<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><title>巡車單</title><style>
        @page{size:A4;margin:12mm}
        body{font-family:system-ui,"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#1f2a2e;margin:0;font-size:11pt}
        .page{page-break-after:always;break-after:page}
        .page:last-child{page-break-after:auto;break-after:auto}
        header{display:flex;justify-content:space-between;align-items:flex-start;gap:10mm;border-bottom:2px solid #1f2a2e;padding-bottom:3mm}
        h1{font-size:20pt;margin:0} header p{margin:1mm 0 0;color:#5d6a70}
        .qr{text-align:center} .qr img{width:26mm;height:26mm;display:block} .qr small{font-size:8pt;color:#5d6a70}
        .note{border:1.5px solid #1f2a2e;border-radius:3mm;padding:3mm 4mm;margin:4mm 0;line-height:1.6}
        table{width:100%;border-collapse:collapse;margin-top:2mm}
        th,td{border:1px solid #9aa1a8;padding:2mm;vertical-align:top;text-align:left}
        th{background:#eee;font-size:10pt}
        td.no{font-size:16pt;font-weight:800;width:14mm;text-align:center}
        td.pc{width:14mm;text-align:center;font-weight:700}
        td.ck{font-size:9.5pt;line-height:1.8;white-space:nowrap;width:30mm}
        .bx{font-size:12pt;margin-right:1mm}
        h2{font-size:12pt;margin:5mm 0 2mm}
        .grid{display:grid;grid-template-columns:repeat(10,1fr);gap:1.5mm}
        .g{border:1px solid #9aa1a8;border-radius:1.5mm;text-align:center;padding:1mm 0;font-size:9pt}
        .g span{display:block;color:#5d6a70;font-size:8pt} .g b{font-size:11pt}
        .g.mk{border:2.5px solid #1f2a2e}
        .g.gone{border-style:dashed} .g.conn{border-style:dashed}
        .ok{font-size:13pt;margin:6mm 0}
        footer{margin-top:6mm;font-size:10pt}
      </style></head><body>${pages.join('')}<script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
      w.document.close();
    } catch (e) {
      w.document.body.innerHTML = '<p style="font:16px sans-serif;padding:20px">產生巡車單失敗，請重新整理後再試。</p>';
    }
  }

  // ---- 按鈕 ----
  page.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const label = currentCart();
    if (b.dataset.act === 'home') { e.preventDefault(); leave(''); }
    if (b.dataset.act === 'usage') { e.preventDefault(); try { localStorage.setItem('hpes-view', 'usage'); } catch (err) { /* 沒關係 */ } leave('#usage'); }
    if (b.dataset.act === 'qr' && label) showQR(label);
    if (b.dataset.act === 'copy' && label) copyTodo(label);
    if (b.dataset.act === 'sheet' && label) printSheets([label]);
  });
  nav.addEventListener('change', (e) => {
    if (e.target.id !== 'cartSel') return;
    if (e.target.value) location.hash = '#cart=' + encodeURIComponent(e.target.value);
    else leave('');
  });
  nav.addEventListener('click', (e) => {
    if (e.target.id === 'qrAll' && data) printQR(labels());
    if (e.target.id === 'sheetAll' && data) {
      const need = labels().filter((l) => { const p = parts(l); return p.todo.length || p.gone.length; });
      if (!need.length) { toast('每台車都沒有要處理的平板 👍'); return; }
      printSheets(need);
    }
  });

  async function copyTodo(label) {
    const th = data.thresholds || { staleHours: 72 };
    const list = data.devices.filter((d) => d.cartLabel === label);
    const gone = list.filter((d) => isAC2(d) || hrs(d.reportedAt) > th.staleHours);
    const todo = list.filter((d) => !gone.includes(d) && (d.flags || []).some((f) => FLAG[f]));
    const lines = [`🔋 ${label} 要處理的平板：`];
    if (todo.length) todo.forEach((d) => lines.push(`• ${slotText(d)} 號 ${d.battery ?? '?'}%｜${(d.flags || []).filter((f) => FLAG[f]).map((f) => FLAG[f].t).join('、')}`));
    else lines.push('• 沒有 👍');
    const ac2 = gone.filter(isAC2);
    if (ac2.length) lines.push(`🟣 要用 AC2 重置：${ac2.map((d) => slotText(d)).join('、')}（請帶回資訊組）`);
    if (gone.length > ac2.length) lines.push(`📴 3 天以上沒回報：${gone.filter((d) => !isAC2(d)).map((d) => slotText(d)).join('、')}（請開機連上 Wi-Fi）`);
    lines.push(`👉 ${cartUrl(label)}`);
    const text = lines.join('\n');
    try { await navigator.clipboard.writeText(text); toast('已複製，可以貼到 LINE'); }
    catch (e) { prompt('複製下面的文字：', text); }
  }

  function toast(msg) {
    const t = document.getElementById('toast');
    if (!t) { alert(msg); return; }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 2500);
  }

  // ---- 首頁：要用 AC2 重置的平板 ----
  let homeBox = null;
  function renderHomeAC2() {
    const list = (data.devices || []).filter(isAC2);
    if (!homeBox) {
      homeBox = document.createElement('section');
      homeBox.className = 'panel ac2-home';
      const anchor = document.getElementById('staleList')?.closest('section');
      if (anchor) anchor.before(homeBox); else main.appendChild(homeBox);
      const up = document.getElementById('usage');
      homeBox.hidden = document.body.classList.contains('cart-mode') || !!(up && !up.hidden);
    }
    homeBox.style.display = list.length ? '' : 'none';
    homeBox.innerHTML = `<div class="panel-head"><div><h2>🟣 要用 AC2 重置的平板（${list.length} 台）</h2>
      <p class="hint">管理描述檔已過期，遠端救不回來。請把平板帶回資訊組，用 Mac 的 Apple Configurator 2 重置後重新註冊，才會再被 Jamf 管理、算進使用率。</p></div></div>
      <ul>${list.map((d) => `<li><b>${esc(d.kind === 'other' || d.slot == null ? d.name : `${d.cartLabel} ${slotText(d)} 號`)}</b>・描述檔 ${ymd(d.mdmExpiresAt)} 過期・${esc(ago(d.contactAt, '連線'))}</li>`).join('')}</ul>`;
  }

  // ---- 讀資料 ----
  async function load() {
    try {
      const r = await fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      data = await r.json();
    } catch (e) {
      if (!data && currentCart()) page.innerHTML = '<p class="hint">讀不到資料，請稍後重新整理。</p>';
      return;
    }
    renderNav();
    renderHomeAC2();
    const label = currentCart();
    if (label) renderCart(label);
  }

  // 給首頁清單（home.js）用：展開區直接複製清單、印巡車單、看 QR 碼
  window.hpesCart = { copyTodo, printSheets, showQR };
  window.addEventListener('hashchange', route);
  document.getElementById('reload')?.addEventListener('click', () => setTimeout(load, 300));
  setInterval(load, 5 * 60 * 1000);
  route();
  load();
})();
