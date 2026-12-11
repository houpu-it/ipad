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

    // 本週各車：本週上課日（含今天）至少用過一天的台數 ÷ 車上台數；要有平板 id 清單（最近兩週才有）
    let cartHtml = '';
    const weekDays = days.filter((x) => x.d >= weekStart && wdOf(x.d) < 5 && x.ui);
    if (data && weekDays.length) {
      const usedIds = new Set(weekDays.flatMap((x) => x.ui));
      const groups = new Map();
      (data.devices || []).forEach((dv) => {
        const g = groups.get(dv.cartLabel) || { n: 0, u: 0 };
        g.n += 1; if (usedIds.has(String(dv.id))) g.u += 1;
        groups.set(dv.cartLabel, g);
      });
      const rows = [...groups.entries()].map(([l, g]) => ({ l, ...g, p: pct(g.u, g.n) }))
        .sort((a, b) => (isCart(b.l) - isCart(a.l)) || (b.p - a.p) || a.l.localeCompare(b.l, 'en'));
      cartHtml = `<h3>本週各車（至少拿出來用過一天的台數）</h3>
        <div class="a-bars">${rows.map((r) => bar(esc(shortName(r.l)), r.p, null, `${r.u}/${r.n}`, r.u === 0)).join('')}</div>`;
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
      <p class="a-hint" style="margin-top:16px">這一頁只在輸入過「更新資料」通關碼的裝置上出現，其他人（包括保管老師）打開網站看不到這個分頁。</p>`;
  }

  // 一打開就是「實際使用」（上次停在這頁、或網址是 #actual）；保管老師單頁不切換
  const wantActual = location.hash === '#actual' || (store.get('hpes-view') === 'actual' && !location.hash);
  if (wantActual && !/[?&]solo=1(&|$)/.test(location.search)) show(true);
})();
