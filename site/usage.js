/* 後埔國小：教育部使用率分頁
 * 算法照教育部 MDM 網站「載具使用情形」：一段期間內任何一天連上管理系統（開機、連上學校 Wi-Fi）就算有用；
 * 有用台數 ÷ 總台數。今天／本週／本月／本學期都是「從某天到現在」，
 * 所以只要看每台「最後一次連線時間」（data.json 的 contactAt）有沒有落在期間內就知道。
 * 這個檔案只讀 data.json、自己畫畫面，不改原本的電量程式。
 */
(() => {
  'use strict';
  const GOAL = 90;
  const TZ_MS = 8 * 3600e3; // 台灣時間
  const PERIODS = [
    { key: 'today', label: '今天' },
    { key: 'week', label: '本週' },
    { key: 'month', label: '本月' },
    { key: 'term', label: '本學期' },
  ];
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 無痕模式等情況存不了，沒關係 */ } },
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');

  let data = null;
  let view = store.get('hpes-view') === 'usage' || location.hash === '#usage' ? 'usage' : 'battery';
  let period = store.get('hpes-usage-period') || 'week';
  if (!PERIODS.some((p) => p.key === period)) period = 'week';

  // ---- 期間起點（台灣時間的 0:00） ----
  function starts(now = new Date()) {
    const t = new Date(now.getTime() + TZ_MS);
    const Y = t.getUTCFullYear(); const M = t.getUTCMonth(); const D = t.getUTCDate();
    const mk = (y, m, d) => new Date(Date.UTC(y, m, d) - TZ_MS);
    const dow = (t.getUTCDay() + 6) % 7; // 週一 = 0
    let term; let termName;
    if (M >= 7) { term = mk(Y, 7, 1); termName = `${Y - 1911} 學年第 1 學期`; }
    else if (M === 0) { term = mk(Y - 1, 7, 1); termName = `${Y - 1912} 學年第 1 學期`; }
    else { term = mk(Y, 1, 1); termName = `${Y - 1912} 學年第 2 學期`; }
    return { today: mk(Y, M, D), week: mk(Y, M, D - dow), month: mk(Y, M, 1), term, termName };
  }
  const md = (d) => { const t = new Date(d.getTime() + TZ_MS); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}`; };
  const used = (dev, since) => !!dev.contactAt && new Date(dev.contactAt) >= since;
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const fmtPct = (p) => `${Number.isInteger(p) ? p : p.toFixed(1)}%`;

  function agoText(iso) {
    if (!iso) return '從沒連線紀錄';
    const h = (Date.now() - new Date(iso).getTime()) / 3600e3;
    if (h < 1) return `${Math.max(1, Math.round(h * 60))} 分鐘前連線`;
    if (h < 24) return `${Math.round(h)} 小時前連線`;
    const d = Math.floor(h / 24);
    return d < 60 ? `${d} 天前連線` : `${Math.round(d / 30)} 個月前連線`;
  }

  // ---- 樣式（沿用原本的顏色變數） ----
  const css = `
  .vtabs{display:flex;gap:6px;background:var(--line);padding:6px;border-radius:999px;margin:0 0 clamp(12px,1.6vw,20px);max-width:520px}
  .vtabs button{flex:1;border:0;background:transparent;border-radius:999px;padding:10px 12px;font:inherit;font-size:var(--fs-md);font-weight:700;color:var(--muted);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;white-space:nowrap}
  @media (max-width:420px){.vtabs button{font-size:var(--fs-sm);padding:8px 6px;gap:5px}}
  .vtabs button[aria-selected="true"]{background:var(--brand);color:#fff;box-shadow:var(--shadow)}
  .vtabs .badge{background:#fff;color:var(--ok);border-radius:999px;padding:2px 10px;font-size:var(--fs-sm)}
  .vtabs .badge.bad{color:var(--crit)}
  .vtabs button:not([aria-selected="true"]) .badge{background:var(--card)}
  .u-periods{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;background:var(--line);padding:6px;border-radius:18px;margin-bottom:clamp(12px,1.6vw,20px)}
  .u-periods button{border:2px solid transparent;background:transparent;border-radius:14px;padding:8px 4px;font:inherit;cursor:pointer;color:var(--muted);min-height:60px}
  .u-periods button[aria-pressed="true"]{background:var(--card);border-color:var(--brand);color:var(--ink)}
  .u-periods b{display:block;font-size:var(--fs-lg);font-variant-numeric:tabular-nums}
  .u-good{color:var(--ok)} .u-bad{color:var(--crit)}
  .u-sum{display:grid;grid-template-columns:auto 1fr;gap:clamp(16px,3vw,32px);align-items:center}
  .u-ring{width:clamp(120px,28vw,160px);height:auto}
  .u-rows{display:grid;gap:10px;font-size:var(--fs-md)}
  .u-rows div{display:flex;justify-content:space-between;gap:12px;align-items:baseline}
  .u-rows b{font-size:var(--fs-lg);font-variant-numeric:tabular-nums}
  .u-note{background:#fff5e3;color:#7a4a00;border-radius:12px;padding:12px 14px;margin-top:16px;line-height:1.6}
  .u-note.ok{background:#e8f6ee;color:#1d6b3e}
  .u-carts{display:grid;gap:14px}
  .u-cart{border:1px solid var(--line);border-radius:14px;padding:12px 14px}
  .u-cart h3{margin:0 0 10px;font-size:var(--fs-md);display:flex;justify-content:space-between;gap:10px;align-items:baseline}
  .u-cart h3 small{color:var(--muted);font-weight:400;font-size:var(--fs-sm)}
  .u-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(58px,1fr));gap:6px}
  .u-slot{border:2px solid #9fd8b4;background:#e8f6ee;border-radius:10px;padding:4px 2px;text-align:center;font:inherit;font-size:var(--fs-sm);cursor:pointer;color:var(--ink);min-height:52px}
  .u-slot .n{display:block;color:var(--muted);font-size:13px}
  .u-slot .s{display:block;font-weight:800;color:var(--ok);font-size:18px;line-height:1.2}
  .u-slot.miss{border-color:var(--crit);background:#fff}
  .u-slot.miss .s{color:var(--crit)}
  .u-slot.ac2{border-color:#9b3fb5;background:#f6eefa}
  .u-slot.ac2 .s{color:#9b3fb5;font-size:15px}
  .u-legend{display:flex;flex-wrap:wrap;gap:14px;color:var(--muted);font-size:var(--fs-sm);margin:12px 0 0}
  .u-filter{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
  .u-how{color:var(--muted);line-height:1.7;font-size:var(--fs-sm)}
  main > [hidden]{display:none!important}
  @media (max-width:560px){.u-sum{grid-template-columns:1fr;justify-items:center}.u-rows{width:100%}}
  @media print{.vtabs,#usage{display:none!important}}
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // ---- 版面：分頁按鈕＋使用率區塊 ----
  const main = document.querySelector('main');
  const tabs = document.createElement('div');
  tabs.className = 'vtabs';
  tabs.setAttribute('role', 'tablist');
  tabs.innerHTML = `
    <button type="button" role="tab" data-view="battery">🔋 電量</button>
    <button type="button" role="tab" data-view="usage">📊 使用率 <span class="badge" id="uBadge">…</span></button>`;
  main.prepend(tabs);

  const panel = document.createElement('section');
  panel.id = 'usage';
  panel.className = 'panel';
  panel.hidden = true;
  tabs.after(panel);

  const batterySections = () => [...main.children].filter((el) => el !== tabs && el !== panel && !el.classList.contains('how'));

  function applyView() {
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
    const isUsage = view === 'usage';
    batterySections().forEach((el) => { el.hidden = isUsage; });
    panel.hidden = !isUsage;
    const printBtn = document.getElementById('printSheetBtn');
    if (printBtn) printBtn.hidden = isUsage;
  }

  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-view]');
    if (!b) return;
    view = b.dataset.view;
    store.set('hpes-view', view);
    history.replaceState(null, '', view === 'usage' ? '#usage' : location.pathname + location.search);
    applyView();
    if (view === 'usage') render();
  });

  // ---- 計算 ----
  function stats() {
    const s = starts();
    const devs = data.devices || [];
    const out = {};
    for (const p of PERIODS) {
      const u = devs.filter((d) => used(d, s[p.key])).length;
      out[p.key] = { used: u, total: devs.length, pct: pct(u, devs.length) };
    }
    return { s, out };
  }

  function groups(since) {
    const order = new Map((data.carts || []).map((c, i) => [c.label, i]));
    const m = new Map();
    for (const d of data.devices || []) {
      const k = d.cartLabel || '其他';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(d);
    }
    return [...m.entries()]
      .map(([label, list]) => {
        list.sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name));
        const u = list.filter((d) => used(d, since)).length;
        return { label, list, used: u, pct: pct(u, list.length), idx: order.has(label) ? order.get(label) : 999 };
      })
      .sort((a, b) => a.idx - b.idx || a.label.localeCompare(b.label));
  }

  function ring(p) {
    const r = 52; const c = 2 * Math.PI * r;
    const on = Math.min(100, p) / 100 * c;
    const goalAng = (GOAL / 100) * 2 * Math.PI - Math.PI / 2;
    const gx = 60 + Math.cos(goalAng) * 52; const gy = 60 + Math.sin(goalAng) * 52;
    const col = p >= GOAL ? 'var(--ok)' : 'var(--crit)';
    return `<svg class="u-ring" viewBox="0 0 120 120" role="img" aria-label="使用率 ${fmtPct(p)}">
      <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--line)" stroke-width="12"/>
      <circle cx="60" cy="60" r="${r}" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round"
        stroke-dasharray="${on} ${c}" transform="rotate(-90 60 60)"/>
      <circle cx="${gx}" cy="${gy}" r="4" fill="var(--ink)"><title>目標 ${GOAL}%</title></circle>
      <text x="60" y="62" text-anchor="middle" font-size="24" font-weight="800" fill="${col}">${fmtPct(p)}</text>
      <text x="60" y="82" text-anchor="middle" font-size="11" fill="var(--muted)">${PERIODS.find((x) => x.key === period).label}</text>
    </svg>`;
  }

  let onlyBad = store.get('hpes-usage-onlybad') === '1';

  function render() {
    if (!data) { panel.innerHTML = '<p class="hint">讀取中…</p>'; return; }
    const { s, out } = stats();
    const cur = out[period];
    const pLabel = PERIODS.find((x) => x.key === period).label;
    const since = s[period];
    const miss = cur.total - cur.used;
    const need = Math.max(0, Math.ceil((GOAL / 100) * cur.total) - cur.used);

    const badge = document.getElementById('uBadge');
    if (badge) { badge.textContent = fmtPct(out.week.pct); badge.classList.toggle('bad', out.week.pct < GOAL); }

    const gs = groups(since);
    const shown = onlyBad ? gs.filter((g) => g.used < g.list.length) : gs;

    const note = need > 0
      ? `還差 <b>${need}</b> 台才到 ${GOAL}%。請把格子寫「未」的平板開機、連上學校 Wi-Fi，連上一次就會算進去。`
      : (miss > 0
        ? `已經達到 ${GOAL}% 👍 還有 ${miss} 台這段期間沒連上過，有空再請老師開機連網。`
        : '全部平板都有連上，太棒了 🎉');

    panel.innerHTML = `
      <div class="panel-head"><div>
        <h2>📊 教育部使用率</h2>
        <p class="hint">${esc(s.termName)}・${pLabel}從 ${md(since)} 起算・上班日 8–18 點每小時更新</p>
      </div></div>

      <div class="u-periods" role="group" aria-label="選擇期間">
        ${PERIODS.map((p) => `<button type="button" data-p="${p.key}" aria-pressed="${p.key === period}">
          ${p.label}<b class="${out[p.key].pct >= GOAL ? 'u-good' : 'u-bad'}">${fmtPct(out[p.key].pct)}</b></button>`).join('')}
      </div>

      <div class="u-sum">
        ${ring(cur.pct)}
        <div class="u-rows">
          <div><span>🟢 ${pLabel}有用</span><b>${cur.used}</b></div>
          <div><span>⚪ 還沒算到</span><b>${miss}</b></div>
          <div><span>🎯 目標 ${GOAL}%</span><b class="${need > 0 ? 'u-bad' : 'u-good'}">${need > 0 ? `差 ${need} 台` : '已達到'}</b></div>
        </div>
      </div>
      <p class="u-note ${need > 0 ? '' : 'ok'}">${note}</p>

      <div class="panel-head" style="margin-top:22px"><div>
        <h2>🛒 每一台</h2>
        <p class="hint">點格子看那一台最後什麼時候連線。</p>
      </div>
      <div class="u-filter">
        <label class="chk"><input type="checkbox" id="uOnlyBad" ${onlyBad ? 'checked' : ''}> 只看有「未」的車</label>
        <button class="btn" type="button" id="uCopy">📋 複製「未」清單</button>
      </div></div>

      <div class="u-carts">
        ${shown.length ? shown.map((g) => `
          <div class="u-cart">
            <h3><span>${esc(g.label)}</span><small><b class="${g.pct >= GOAL ? 'u-good' : 'u-bad'}">${fmtPct(g.pct)}</b>・${g.used}/${g.list.length} 台</small></h3>
            <div class="u-grid">
              ${g.list.map((d) => {
                const ok = used(d, since);
                const ac2 = !ok && !!d.mdmExpiresAt && new Date(d.mdmExpiresAt) < new Date();
                const n = d.kind === 'other' || d.slot == null ? d.name : pad(d.slot);
                return `<button type="button" class="u-slot ${ok ? '' : ac2 ? 'ac2' : 'miss'}" title="${esc(d.name)}・${esc(agoText(d.contactAt))}" data-name="${esc(d.name)}" data-ago="${esc(agoText(d.contactAt))}"><span class="n">${esc(n)}</span><span class="s">${ok ? '✓' : ac2 ? 'AC2' : '未'}</span></button>`;
              }).join('')}
            </div>
          </div>`).join('') : '<p class="hint">每台車都有用到 🎉</p>'}
      </div>
      <div class="u-legend"><span>✓ ${pLabel}有連上</span><span style="color:var(--crit)">未：${pLabel}還沒連上過</span><span style="color:#9b3fb5">AC2：要返廠重置 AC2 才算得到</span></div>

      <div class="u-how" style="margin-top:22px">
        <h3 style="color:var(--ink);font-size:var(--fs-md);margin:0 0 6px">怎麼算</h3>
        照教育部 MDM 網站「載具使用情形」的算法：平板在一段期間裡有任何一天連上學校的管理系統（開機、連上 Wi-Fi 就會），就算這台有用；有用的台數 ÷ 總台數（共 ${cur.total} 台，含 Jamf 裡所有平板）就是使用率。
        教育部看的是一整個學期（8/1–1/31 或 2/1–7/31），目標 ${GOAL}%；今天、本週、本月是讓你追進度用的。
        教育部每週日更新一次，這裡上班日 8–18 點每小時更新（週六日暫停），兩邊可能差幾台。
      </div>`;
  }

  panel.addEventListener('click', (e) => {
    const pb = e.target.closest('button[data-p]');
    if (pb) { period = pb.dataset.p; store.set('hpes-usage-period', period); render(); return; }
    const slot = e.target.closest('.u-slot');
    if (slot) { toast(`${slot.dataset.name}：${slot.dataset.ago}`); return; }
    if (e.target.id === 'uCopy') copyList();
  });
  panel.addEventListener('change', (e) => {
    if (e.target.id === 'uOnlyBad') { onlyBad = e.target.checked; store.set('hpes-usage-onlybad', onlyBad ? '1' : '0'); render(); }
  });

  function toast(msg) {
    const t = document.getElementById('toast');
    if (!t) { alert(msg); return; }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 2500);
  }

  async function copyList() {
    const { s } = stats();
    const since = s[period];
    const pLabel = PERIODS.find((x) => x.key === period).label;
    const lines = groups(since)
      .map((g) => ({ g, miss: g.list.filter((d) => !used(d, since)) }))
      .filter((x) => x.miss.length)
      .map(({ g, miss }) => `• ${g.label}：${miss.map((d) => (d.kind === 'other' || d.slot == null ? d.name : pad(d.slot))).join('、')}`);
    const text = lines.length
      ? `📊 ${pLabel}還沒連上管理系統的平板（請開機、連上學校 Wi-Fi）：\n${lines.join('\n')}`
      : `📊 ${pLabel}全部平板都有連上 🎉`;
    try { await navigator.clipboard.writeText(text); toast('已複製，可以貼到 LINE'); }
    catch (e) { prompt('複製下面的文字：', text); }
  }

  // ---- 讀資料 ----
  async function load() {
    try {
      const r = await fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      data = await r.json();
    } catch (e) {
      if (!data) panel.innerHTML = '<p class="hint">讀不到資料，請稍後按「重新整理」。</p>';
      return;
    }
    render();
  }

  document.getElementById('reload')?.addEventListener('click', () => setTimeout(load, 300));
  setInterval(load, 5 * 60 * 1000);
  applyView();
  load();
})();
