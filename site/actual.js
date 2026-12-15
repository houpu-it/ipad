/* 後埔國小：「實際使用」分頁（管理員看的；保管老師掃 QR 進來的單頁不顯示）
 * 讀 usage-history.json（fetch_jamf.py 每次執行時累積）：
 *   實際使用（u）：當天電量從最高點掉了 10% 以上 → 這台當天真的有拿出來用（放在充電車裡不會掉）
 *   連上管理系統（c）：當天有開機連上學校 Wi-Fi（教育部 KPI 的算法）
 * 只有按下這個分頁才下載紀錄，不拖慢首頁。平均只算上課日（週一～五），今天還沒過完另外列。
 * 只讀資料、自己畫畫面，不改原本的程式；跟 usage.js 的分頁切換搭配（它先處理，這裡再補上自己的頁）。
 */
(() => {
  'use strict';
  const tabs = document.querySelector('.vtabs');
  const main = document.querySelector('main');
  if (!tabs || !main) return;
  // 2026-12-11：只給管理員看——這台裝置輸入過「🔄 更新資料」的通關碼（refresh.js 存在 hpes-run-pin）才顯示這個分頁
  let unlocked = false;
  try { unlocked = !!localStorage.getItem('hpes-run-pin'); } catch (e) { /* 存取不了就當作沒輸入過 */ }
  if (!unlocked) return;
  const TZ_MS = 8 * 3600e3;
  const WD = ['一', '二', '三', '四', '五', '六', '日'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 存不了沒關係 */ } },
  };
  const todayStr = () => new Date(Date.now() + TZ_MS).toISOString().slice(0, 10);
  const wdOf = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // 週一 = 0
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const f = (v) => (v == null ? '—' : `${Number.isInteger(v) ? v : v.toFixed(1)}%`);
  const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const isCart = (l) => /^[A-Za-z]{1,2}\s*車/.test(l);
  const shortName = (l) => l.replace(/（.*?）/, '');

  const css = `
  body.solo [data-view="actual"]{display:none!important}
  .vtabs .a-tab small{font-weight:600;font-size:12px;opacity:.8}
  #actual .a-hint{color:var(--muted);font-size:var(--fs-sm);line-height:1.7;margin:4px 0 14px}
  #actual .a-cards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:18px}
  @media (max-width:560px){#actual .a-cards{grid-template-columns:1fr 1fr}}
  #actual .a-card{border:1px solid var(--line);border-radius:14px;padding:10px 12px;background:var(--card)}
  #actual .a-card span{display:block;color:var(--muted);font-size:var(--fs-sm)}
  #actual .a-card b{display:block;font-size:var(--fs-lg);font-variant-numeric:tabular-nums;color:var(--a-u)}
  #actual .a-card small{color:var(--muted);font-size:12px}
  #actual{--a-u:#c96f10;--a-c:#1a8a6e}
  html[data-theme="dark"] #actual{--a-u:#e09a3e;--a-c:#3aa486}
  #actual h3{font-size:var(--fs-md);margin:20px 0 8px}
  #actual .a-key{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:var(--fs-sm);color:var(--muted);margin:0 0 8px}
  #actual .a-key i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:5px;vertical-align:-1px}
  #actual .a-bars{display:grid;gap:5px}
  #actual .a-bar{display:grid;grid-template-columns:minmax(84px,auto) 1fr 92px;gap:8px;align-items:center;font-size:var(--fs-sm)}
  #actual .a-bar.off{opacity:.45}
  #actual .a-track{position:relative;height:16px;background:var(--line);border-radius:6px;overflow:hidden}
  #actual .a-track .c{position:absolute;inset:0 auto 0 0;background:var(--a-c);opacity:.28}
  #actual .a-track .u{position:absolute;inset:0 auto 0 0;background:var(--a-u);border-radius:6px}
  #actual .a-bar .v{text-align:right;font-variant-numeric:tabular-nums}
  #actual .a-bar .v b{color:var(--a-u)}
  #actual .a-empty{color:var(--muted);font-size:var(--fs-sm);padding:6px 0}
  #actual{min-width:0}
  #actual .s-wrap{overflow-x:auto;padding-bottom:2px;max-width:100%}
  #actual .s-grid{display:grid;grid-template-columns:auto repeat(15,minmax(15px,1fr));gap:2px;align-items:center;min-width:320px}
  #actual .s-grid .h{color:var(--muted);text-align:center;font-size:12px;line-height:1.25;white-space:nowrap}
  #actual .s-grid .h.d{grid-column:span 3;border-bottom:1px solid var(--line);padding-bottom:2px}
  #actual .s-grid .l{font-size:13px;line-height:1.2;max-width:5em;word-break:keep-all;padding-right:4px}
  #actual .s-grid .x{height:26px;border-radius:6px;border:0;padding:0;background:var(--line);color:var(--ink);font:inherit;font-size:10.5px;letter-spacing:-.4px;font-variant-numeric:tabular-nums;cursor:pointer}
  #actual .s-grid .x.ev{margin-right:4px}
  #actual .s-grid .x.na{background:transparent;border:1px dashed var(--line);cursor:default}
  #actual .s-grid .x.sel{outline:2px solid var(--ink);outline-offset:-2px}
  #actual .s-grid .x.hi{color:#fff}
  #actual .s-grid .x.big{font-size:9px;letter-spacing:-.6px}
  #actual .s-grid .sep{grid-column:1/-1;height:4px}
  #actual .s-detail{font-size:var(--fs-sm);line-height:1.7;margin:10px 0 0;min-height:1.7em;color:var(--muted)}
  #actual .s-detail b{color:var(--ink)}
  #actual .s-grid.nolab{grid-template-columns:repeat(15,minmax(15px,1fr))}
  #actual .m-sort{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}
  #actual .m-sort.per button[aria-pressed="true"]{background:var(--ink);border-color:var(--ink);color:var(--card)}
  #actual .m-sort button{border:1px solid var(--line);background:var(--card);color:var(--muted);border-radius:999px;padding:4px 12px;font:inherit;font-size:var(--fs-sm);cursor:pointer}
  #actual .m-sort button[aria-pressed="true"]{background:var(--a-u);border-color:var(--a-u);color:#fff}
  #actual .m-list{display:grid;gap:4px}
  #actual .m-row{display:grid;grid-template-columns:4.6em minmax(40px,1fr) 3.3em repeat(3,30px);gap:6px;align-items:center;font-size:var(--fs-sm);cursor:pointer;border-radius:8px;padding:2px 4px}
  #actual .m-row.m-head{cursor:default;padding:0 4px}
  #actual .m-row.open{background:color-mix(in srgb,var(--a-u) 10%,transparent)}
  #actual .m-row.off{opacity:.5}
  #actual .m-l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #actual .m-p{text-align:right;font-variant-numeric:tabular-nums;color:var(--a-u);font-weight:600;font-size:13px}
  #actual .m-h{text-align:center;color:var(--muted);font-size:12px}
  #actual .m-x{height:24px;border-radius:6px;background:var(--line);display:flex;align-items:center;justify-content:center;font-size:12px;font-variant-numeric:tabular-nums}
  #actual .m-x.hi{color:#fff}
  #actual .m-sep{height:6px}
  #actual .m-more{padding:8px 4px 14px;border-bottom:1px solid var(--line);margin-bottom:6px}
  #actual .m-more > p{margin:0 0 8px;font-size:var(--fs-sm);color:var(--muted);line-height:1.6}
  #actual .m-day{cursor:default;font-size:12px;color:var(--muted)}
  #actual .m-day .m-l{font-size:12px}
  #actual .m-day .a-track{height:10px}
  #actual .m-day .m-p{font-size:12px;font-weight:500}
  #actual .m-day button.m-x{border:0;padding:0;font:inherit;font-size:12px;color:var(--ink);cursor:pointer}
  #actual .m-day .m-x.hi{color:#fff}
  #actual .m-day .m-x.sel{outline:2px solid var(--ink);outline-offset:-2px}
  #actual .m-day .m-x.na{background:transparent}
  #actual .m-more .s-detail{margin:2px 4px 8px;padding:6px 10px;border-radius:8px;background:var(--card);border:1px solid var(--line)}
  @media print{#actual{display:none!important}}
  `;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('role', 'tab');
  btn.dataset.view = 'actual';
  btn.className = 'a-tab';
  btn.innerHTML = '🧑‍🏫 實際使用';
  tabs.appendChild(btn);

  const panel = document.createElement('section');
  panel.id = 'actual';
  panel.className = 'panel';
  panel.hidden = true;
  (document.getElementById('usage') || tabs).after(panel);

  let hist = null; let data = null; let loading = null; let active = false;
  // 2026-12-16：各車使用情形（一車一列；點一列展開每天的上／下／晚）
  let slotMap = new Map(); // 「車|日期|am/pm/ev」→ 平板名稱
  const SLOTS = [['am', 8, 12, '上午', '上'], ['pm', 12, 17, '下午', '下'], ['ev', 17, 22, '晚上', '晚']];
  const nsort = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
  let openCart = null;
  let sortMode = store.get('hpes-actual-sort') === 'name' ? 'name' : 'rate';
  let period = ['sem', 'prev'].includes(store.get('hpes-actual-period')) ? store.get('hpes-actual-period') : 'recent'; // 2026-12-16 學期統計

  panel.addEventListener('click', (e) => {
    const sb = e.target.closest('.m-sort button[data-sort]');
    if (sb) { sortMode = sb.dataset.sort; store.set('hpes-actual-sort', sortMode); render(); return; }
    const pb = e.target.closest('.m-sort button[data-period]');
    if (pb) { period = pb.dataset.period; openCart = null; store.set('hpes-actual-period', period); render(); return; }
    const c = e.target.closest('.m-more [data-k]');
    if (c) { // 2026-12-16：名單出現在那一天的正下方；再點一次收起來
      const box = c.closest('.m-more');
      const out = c.closest('.m-day').nextElementSibling;
      const again = c.classList.contains('sel');
      box.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
      box.querySelectorAll('.s-detail').forEach((x) => { x.hidden = true; });
      if (again) return;
      c.classList.add('sel');
      const [lab, d, k] = c.dataset.k.split('|');
      const names = (slotMap.get(c.dataset.k) || []).slice().sort(nsort);
      const head = `<b>${md(d)}（${WD[wdOf(d)]}）${(SLOTS.find((x) => x[0] === k) || [])[3] || ''}：${names.length} 台</b>`;
      out.innerHTML = lab === '*' || !names.length ? head : `${head}<br>${names.map(esc).join('、')}`;
      out.hidden = false;
      return;
    }
    const row = e.target.closest('.m-row[data-cart]');
    if (row) { openCart = openCart === row.dataset.cart ? null : row.dataset.cart; render(); }
  });

  function show(on) {
    active = on;
    if (on) {
      [...main.children].forEach((el) => { if (el !== tabs && el !== panel) el.hidden = true; });
      tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      const pb = document.getElementById('printSheetBtn');
      if (pb) pb.hidden = true;
    }
    panel.hidden = !on;
    if (on) load();
  }

  // usage.js 先處理點擊（會把畫面切回電量或使用率），這裡再決定要不要換成「實際使用」
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-view]');
    if (!b) return;
    if (b === btn) {
      store.set('hpes-view', 'actual');
      history.replaceState(null, '', `${location.pathname}${location.search}#actual`);
      show(true);
    } else {
      show(false);
    }
  });

  async function load() {
    if (!loading) {
      panel.innerHTML = '<p class="hint">讀取實際使用紀錄中…</p>';
      loading = Promise.all([
        fetch(`usage-history.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
        fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      ]).then(([h, d]) => { hist = h; data = d; }).catch(() => {}).finally(() => { setTimeout(() => { loading = null; }, 5 * 60 * 1000); });
    }
    await loading;
    if (active) render();
  }

  function render() {
    if (!hist || !hist.days) {
      panel.innerHTML = `<h2>🧑‍🏫 實際使用</h2><p class="a-empty">還沒有實際使用紀錄。下一次自動更新（約 30 分鐘內）就會開始記，明天起看得到每天的變化。</p>`;
      return;
    }
    const today = todayStr();
    const days = Object.entries(hist.days).map(([d, x]) => ({ d, t: x.t || 0, u: x.u || 0, c: x.c || 0, ui: x.ui || null }))
      .filter((x) => x.t > 0).sort((a, b) => a.d.localeCompare(b.d));
    const school = days.filter((x) => x.d < today && wdOf(x.d) < 5); // 已過完的上課日
    const avg = (l) => (l.length ? pct(l.reduce((s, x) => s + x.u, 0), l.reduce((s, x) => s + x.t, 0)) : null);
    const avgC = (l) => (l.length ? pct(l.reduce((s, x) => s + x.c, 0), l.reduce((s, x) => s + x.t, 0)) : null);
    const weekStart = addDays(today, -wdOf(today));
    const monthStart = `${today.slice(0, 7)}-01`;
    const tday = days.find((x) => x.d === today);
    const inWeek = school.filter((x) => x.d >= weekStart);
    const inMonth = school.filter((x) => x.d >= monthStart);
    const card = (label, v, sub) => `<div class="a-card"><span>${label}</span><b>${f(v)}</b><small>${sub}</small></div>`;

    // 最近 14 天（含週末，週末淡色）
    const recent = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = addDays(today, -i);
      if (d < (hist.since || d)) continue;
      recent.push(days.find((x) => x.d === d) || { d, t: 0, u: 0, c: 0 });
    }
    const bar = (label, u, c, note, off) => `<div class="a-bar${off ? ' off' : ''}"><span>${label}</span>
      <span class="a-track"><span class="c" style="width:${c ?? 0}%"></span><span class="u" style="width:${u ?? 0}%"></span></span>
      <span class="v"><b>${f(u)}</b>${note ? ` <small>${note}</small>` : ''}</span></div>`;

    // 星期幾、月份（只算已過完的上課日）
    const byWd = WD.slice(0, 5).map((w, i) => { const l = school.filter((x) => wdOf(x.d) === i); return { w, n: l.length, u: avg(l), c: avgC(l) }; });
    const months = [...new Set(school.map((x) => x.d.slice(0, 7)))];

    // 2026-12-16：期間切換（最近 5 天／本學期／上學期）和排序按鈕
    const toggles = () => `<div class="m-sort per" role="group" aria-label="期間">${[['recent', '最近 5 天'], ['sem', '本學期'], ['prev', '上學期']].map(([k, t]) => `<button type="button" data-period="${k}" aria-pressed="${period === k}">${t}</button>`).join('')}</div>
        <div class="m-sort" role="group" aria-label="排序">
          <button type="button" data-sort="rate" aria-pressed="${sortMode === 'rate'}">使用率高→低</button>
          <button type="button" data-sort="name" aria-pressed="${sortMode === 'name'}">車號順序</button>
        </div>`;
    // 2026-12-16：各車使用情形——最近 5 個上課日。「有用」＝當天電量從高點掉 10% 以上；再看是哪個時段掉的（那段掉 5% 以上）
    const cartHtml = '';
    let slotHtml = '';
    if (data && data.devices) {
      const drop = hist.usedDrop || 10;
      const PART = 5;
      const sdays = [];
      for (let i = 0; sdays.length < 5 && i < 14; i += 1) { const d = addDays(today, -i); if (wdOf(d) < 5) sdays.unshift(d); }
      const cover = new Set(); const tot = new Map(); const usedBy = new Map(); const dayUsed = new Map();
      slotMap = new Map();
      const push = (key, name) => { if (!slotMap.has(key)) slotMap.set(key, []); slotMap.get(key).push(name); };
      data.devices.forEach((dv) => {
        const lab = dv.cartLabel;
        tot.set(lab, (tot.get(lab) || 0) + 1);
        const byDay = {};
        (dv.history || []).forEach(([t, b]) => {
          const ms = Date.parse(t);
          if (Number.isNaN(ms) || b == null) return;
          const d = new Date(ms + TZ_MS).toISOString().slice(0, 10);
          (byDay[d] = byDay[d] || []).push([ms + TZ_MS, b]);
        });
        let usedAny = false;
        sdays.forEach((d) => {
          const pts = byDay[d];
          if (!pts) return;
          cover.add(d);
          pts.sort((a, b) => a[0] - b[0]);
          let peak = -1; let used = false;
          pts.forEach(([, b]) => { if (b > peak) peak = b; else if (peak - b >= drop) used = true; });
          if (!used) return;
          usedAny = true;
          [`${lab}|${d}`, `*|${d}`].forEach((x) => dayUsed.set(x, (dayUsed.get(x) || 0) + 1));
          const base = Date.parse(`${d}T00:00:00Z`);
          const acc = { am: 0, pm: 0, ev: 0 };
          for (let i = 1; i < pts.length; i += 1) {
            const [t1, b1] = pts[i - 1]; const [t2, b2] = pts[i];
            if (b1 - b2 <= 0 || t2 <= t1) continue;
            SLOTS.forEach(([k, s, e]) => { // 兩次回報之間掉的電量，照時間比例分給各時段
              const ov = Math.min(t2, base + e * 3600e3) - Math.max(t1, base + s * 3600e3);
              if (ov > 0) acc[k] += ((b1 - b2) * ov) / (t2 - t1);
            });
          }
          SLOTS.forEach(([k]) => { if (acc[k] >= PART) { push(`${lab}|${d}|${k}`, dv.name); push(`*|${d}|${k}`, dv.name); } });
        });
        if (usedAny) usedBy.set(lab, (usedBy.get(lab) || 0) + 1);
      });
      const nowH = new Date(Date.now() + TZ_MS).getUTCHours();
      const n = (key) => (slotMap.get(key) || []).length;
      const sum = (lab, k) => sdays.reduce((s, d) => s + n(`${lab}|${d}|${k}`), 0);
      const shade = (v, ref) => (v ? `background:color-mix(in srgb,var(--a-u) ${Math.max(18, Math.min(100, Math.round((v / ref) * 100)))}%,var(--line))` : '');
      const schoolMax = Math.max(1, ...sdays.flatMap((d) => SLOTS.map(([k]) => n(`*|${d}|${k}`))));
      const sumMax = Math.max(1, ...SLOTS.map(([k]) => sum('*', k)));
      const dayCell = (lab, size, d, k, s) => {
        if (!cover.has(d) || (d === today && nowH < s)) return `<span class="x na ${k}"></span>`;
        const key = `${lab}|${d}|${k}`; const v = n(key);
        const p = Math.round((v / size) * 100);
        return `<button type="button" class="x ${k}${p > 55 ? ' hi' : ''}${v >= 100 ? ' big' : ''}" style="${shade(v, size)}" data-k="${esc(key)}" title="${v} 台">${v || ''}</button>`;
      };
      const label = (l) => (l === '*' ? '全校' : shortName(l).replace(/\s*Hpes IT$/i, ''));
      // 2026-12-16：點開後每天一列（最新在上），上／下／晚三格對齊上面的總表；還沒到的時段留空
      const dayRow = (l, size, d) => {
        const has = cover.has(d);
        const u = dayUsed.get(`${l}|${d}`) || 0;
        const ref = l === '*' ? schoolMax : size;
        const cells = SLOTS.map(([k, s]) => {
          if (!has || (d === today && nowH < s)) return '<span class="m-x na"></span>';
          const key = `${l}|${d}|${k}`; const v = n(key);
          return `<button type="button" class="m-x${v / ref > 0.55 ? ' hi' : ''}" style="${shade(v, ref)}" data-k="${esc(key)}" title="${v} 台">${v || ''}</button>`;
        }).join('');
        return `<div class="m-row m-day"><span class="m-l">${d === today ? '今天' : `${md(d)} ${WD[wdOf(d)]}`}</span>
          <span class="a-track"><span class="u" style="width:${has ? (pct(u, size) ?? 0) : 0}%"></span></span>
          <span class="m-p">${has ? `${u} 台` : '無資料'}</span>${cells}</div><p class="s-detail" hidden></p>`;
      };
      const row = (l, size, used) => {
        const p = pct(used, size); const open = openCart === l;
        const ref = l === '*' ? sumMax : size;
        const sums = SLOTS.map(([k]) => { const v = sum(l, k); return `<span class="m-x${v / ref > 0.55 ? ' hi' : ''}" style="${shade(v, ref)}">${v || ''}</span>`; }).join('');
        const more = !open ? '' : `<div class="m-more">
          <p><b>${esc(label(l))}</b>：最近 5 個上課日有 <b>${used}</b>/${size} 台拿出來用過。下面每天一列（長條＝那天用過的台數），點格子看是哪幾台。</p>
          ${[...sdays].reverse().map((d) => dayRow(l, size, d)).join('')}</div>`;
        return `<div class="m-row${open ? ' open' : ''}${used ? '' : ' off'}" data-cart="${esc(l)}" role="button" aria-expanded="${open}">
          <span class="m-l">${l === '*' ? '<b>全校</b>' : esc(label(l))}</span>
          <span class="a-track"><span class="u" style="width:${p ?? 0}%"></span></span>
          <span class="m-p">${f(p)}</span>${sums}</div>${more}`;
      };
      const rate = (l) => (usedBy.get(l) || 0) / tot.get(l);
      const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
      const sorter = sortMode === 'name' ? byName : (a, b) => (rate(b) - rate(a)) || byName(a, b);
      const carts = [...tot.keys()].filter(isCart).sort(sorter);
      const others = [...tot.keys()].filter((l) => !isCart(l))
        .sort(sortMode === 'name' ? (a, b) => (a.startsWith('其他') - b.startsWith('其他')) || a.localeCompare(b, 'zh-Hant') : sorter);
      const allUsed = [...usedBy.values()].reduce((a, b) => a + b, 0);
      slotHtml = `<h3>各車使用情形（最近 5 個上課日）</h3>
        <p class="a-hint">長條＝這 5 天至少拿出來用過一天的台數比例。右邊三格是<b>上午</b>（8–12 點）、<b>下午</b>（12–17 點）、<b>晚上</b>（17–22 點）5 天合計的台次，顏色越深＝用得越多。
        <b>點一列</b>可以展開看每天的情形。電量大約每小時回報一次，接近中午的使用可能算到上午或下午。</p>
        ${toggles()}
        <div class="m-list">
          <div class="m-row m-head"><span></span><span></span><span></span>${SLOTS.map((x) => `<span class="m-h">${x[4]}</span>`).join('')}</div>
          ${row('*', data.devices.length, allUsed)}
          <div class="m-sep"></div>
          ${carts.map((l) => row(l, tot.get(l), usedBy.get(l) || 0)).join('')}
          ${others.length ? `<div class="m-sep"></div>${others.map((l) => row(l, tot.get(l), usedBy.get(l) || 0)).join('')}` : ''}
        </div>`;
    }

    // 2026-12-16：學期統計——讀 usage-history.json 每天存的各車 [台數, 用過, 上午, 下午, 晚上]；只算已過完的上課日
    if (period !== 'recent' && data && data.devices) {
      const semOf = (d) => {
        const y = +d.slice(0, 4); const m = +d.slice(5, 7);
        if (m >= 8 || m === 1) { const sy = m >= 8 ? y : y - 1; return { from: `${sy}-08-01`, to: `${sy + 1}-01-31`, name: `${sy - 1911} 學年度上學期` }; }
        return { from: `${y}-02-01`, to: `${y}-07-31`, name: `${y - 1912} 學年度下學期` };
      };
      const curSem = semOf(today);
      const sem = period === 'prev' ? semOf(addDays(curSem.from, -1)) : curSem;
      const sd = Object.entries(hist.days).filter(([d, x]) => x.carts && d >= sem.from && d <= sem.to && d < today && wdOf(d) < 5)
        .sort((a, b) => a[0].localeCompare(b[0]));
      const head = `<h3>各車使用情形（${sem.name}）</h3>`;
      if (!sd.length) {
        slotHtml = `${head}${toggles()}<p class="a-empty">${period === 'prev' ? '上學期沒有各車紀錄（從 115 學年度上學期 12/11 才開始存）。' : '這學期還沒有過完的上課日紀錄，明天起就看得到。'}</p>`;
      } else {
        const labsAll = [...new Set(data.devices.map((dv) => dv.cartLabel))];
        const agg = (list, lab) => { // [台數合計, 用過合計, 上午, 下午, 晚上]
          const a = [0, 0, 0, 0, 0];
          list.forEach(([, x]) => {
            (lab === '*' ? Object.values(x.carts) : [x.carts[lab]]).forEach((c) => { if (c) c.forEach((v, i) => { a[i] += v; }); });
          });
          return a;
        };
        const label = (l) => (l === '*' ? '全校' : shortName(l).replace(/\s*Hpes IT$/i, ''));
        const shade = (v, ref) => (v ? `background:color-mix(in srgb,var(--a-u) ${Math.max(18, Math.min(100, Math.round((v / ref) * 100)))}%,var(--line))` : '');
        const cellsOf = (a, ref) => [2, 3, 4].map((i) => `<span class="m-x${a[i] / ref > 0.55 ? ' hi' : ''}" style="${shade(a[i], ref)}">${a[i] || ''}</span>`).join('');
        const A = new Map(labsAll.map((l) => [l, agg(sd, l)]));
        const all = agg(sd, '*');
        const refMain = Math.max(1, ...[...A.values()].flatMap((a) => [a[2], a[3], a[4]]));
        const refAll = Math.max(1, all[2], all[3], all[4]);
        const groupRows = (l) => {
          const months = [...new Set(sd.map(([d]) => d.slice(0, 7)))];
          const groups = [
            ...months.map((m) => [`${+m.slice(5)} 月`, sd.filter(([d]) => d.startsWith(m))]),
            ['', null],
            ...WD.slice(0, 5).map((w, i) => [`星期${w}`, sd.filter(([d]) => wdOf(d) === i)]),
          ];
          const ga = groups.map(([t, list]) => [t, list, list ? agg(list, l) : null]);
          const ref = Math.max(1, ...ga.filter((g) => g[2]).flatMap(([, , a]) => [a[2], a[3], a[4]]));
          return ga.map(([t, list, a]) => (!list ? '<div class="m-sep"></div>' : `<div class="m-row m-day"><span class="m-l">${t}</span>
            <span class="a-track"><span class="u" style="width:${pct(a[1], a[0]) ?? 0}%"></span></span>
            <span class="m-p">${list.length ? f(pct(a[1], a[0])) : '—'}</span>${cellsOf(a, ref)}</div>`)).join('');
        };
        const row = (l) => {
          const a = l === '*' ? all : A.get(l); const p = pct(a[1], a[0]); const open = openCart === l;
          const more = !open ? '' : `<div class="m-more">
            <p><b>${esc(label(l))}</b>：${sem.name}共 ${sd.length} 個上課日。下面先按月份、再按星期幾；長條＝平均每天有拿出來用的比例，三格是上午／下午／晚上的台次合計。</p>
            ${groupRows(l)}</div>`;
          return `<div class="m-row${open ? ' open' : ''}${a[1] ? '' : ' off'}" data-cart="${esc(l)}" role="button" aria-expanded="${open}">
            <span class="m-l">${l === '*' ? '<b>全校</b>' : esc(label(l))}</span>
            <span class="a-track"><span class="u" style="width:${p ?? 0}%"></span></span>
            <span class="m-p">${f(p)}</span>${cellsOf(a, l === '*' ? refAll : refMain)}</div>${more}`;
        };
        const rate = (l) => { const a = A.get(l); return a[0] ? a[1] / a[0] : 0; };
        const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
        const sorter = sortMode === 'name' ? byName : (a, b) => (rate(b) - rate(a)) || byName(a, b);
        const carts = labsAll.filter(isCart).sort(sorter);
        const others = labsAll.filter((l) => !isCart(l))
          .sort(sortMode === 'name' ? (a, b) => (a.startsWith('其他') - b.startsWith('其他')) || a.localeCompare(b, 'zh-Hant') : sorter);
        slotHtml = `${head}
          <p class="a-hint">長條＝<b>平均每天</b>有拿出來用的台數比例（只算已過完的上課日，共 ${sd.length} 天：${md(sd[0][0])}～${md(sd[sd.length - 1][0])}）。
          右邊三格是這學期上午、下午、晚上的<b>台次合計</b>。點一列看這台車每個月、星期一到五的情形。</p>
          ${toggles()}
          <div class="m-list">
            <div class="m-row m-head"><span></span><span></span><span></span>${SLOTS.map((x) => `<span class="m-h">${x[4]}</span>`).join('')}</div>
            ${row('*')}
            <div class="m-sep"></div>
            ${carts.map(row).join('')}
            ${others.length ? `<div class="m-sep"></div>${others.map(row).join('')}` : ''}
          </div>`;
      }
    }

    panel.innerHTML = `
      <h2>🧑‍🏫 實際使用</h2>
      <p class="a-hint">當天電量從最高點掉了 ${hist.usedDrop || 10}% 以上，就算這台當天<b>真的有拿出來用</b>（放在充電車裡電量不會掉）。
      旁邊淡綠色是同一天「有連上管理系統」的比例（教育部 KPI 的算法），兩者差距＝開了機卻沒真的用。
      平均只算上課日（週一～五）；從 ${md(hist.since || today)} 開始記錄。</p>
      <div class="a-cards">
        ${card('今天到目前', tday ? pct(tday.u, tday.t) : null, tday ? `${tday.u}/${tday.t} 台` : '還沒有紀錄')}
        ${card('本週平均', avg(inWeek), inWeek.length ? `${inWeek.length} 個上課日` : '本週還沒有過完的上課日')}
        ${card('本月平均', avg(inMonth), inMonth.length ? `${inMonth.length} 個上課日` : '本月還沒有過完的上課日')}
        ${card('開始記錄至今', avg(school), school.length ? `${school.length} 個上課日` : '明天起才有')}
      </div>
      <div class="a-key"><span><i style="background:var(--a-u)"></i>實際使用</span><span><i style="background:var(--a-c);opacity:.35"></i>有連上管理系統</span></div>
      <h3>最近每天</h3>
      <div class="a-bars">${recent.map((x) => bar(`${md(x.d)}（${WD[wdOf(x.d)]}）`, x.t ? pct(x.u, x.t) : null, x.t ? pct(x.c, x.t) : null, x.t ? `${x.u} 台` : '', wdOf(x.d) >= 5 || !x.t)).join('')}</div>
      ${school.length ? `<h3>星期幾用得多</h3><div class="a-bars">${byWd.map((x) => bar(`星期${x.w}`, x.u, x.c, x.n ? `${x.n} 天` : '', !x.n)).join('')}</div>` : ''}
      ${months.length >= 2 ? `<h3>各月份</h3><div class="a-bars">${months.map((m) => { const l = school.filter((x) => x.d.startsWith(m)); return bar(`${+m.slice(5)} 月`, avg(l), avgC(l), `${l.length} 天`); }).join('')}</div>` : ''}
      ${cartHtml}
      ${slotHtml}
      <p class="a-hint" style="margin-top:16px">這一頁只在輸入過「更新資料」通關碼的裝置上出現，其他人（包括保管老師）打開網站看不到這個分頁。</p>`;
  }

  // 一打開就是「實際使用」（上次停在這頁、或網址是 #actual）；保管老師單頁不切換
  const wantActual = location.hash === '#actual' || (store.get('hpes-view') === 'actual' && !location.hash);
  if (wantActual && !/[?&]solo=1(&|$)/.test(location.search)) show(true);
})();
