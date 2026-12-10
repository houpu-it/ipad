/* 後埔國小：使用率趨勢（哪個月、星期幾用得比較多）
 * 讀 usage-history.json（fetch_jamf.py 每次執行時累積），畫兩張長條圖放在使用率分頁裡。
 * 兩種「有用」：
 *   連上管理系統：當天有開機連上學校 Wi-Fi（教育部算法）
 *   真的拿出來用：當天電量從高點掉了 10% 以上（放在充電車裡不會掉）
 * 今天還沒過完，不算進平均。
 */
(() => {
  'use strict';
  const panel = document.getElementById('usage');
  if (!panel) return;
  const TZ_MS = 8 * 3600e3;
  const WD = ['一', '二', '三', '四', '五', '六', '日'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const css = `
  .tr{margin-top:26px;--tr-c:#1a8a6e;--tr-u:#c96f10}
  html[data-theme="dark"] .tr{--tr-c:#3aa486;--tr-u:#d98722}
  .tr h2{margin:0}
  .tr h3{font-size:var(--fs-md);margin:20px 0 4px}
  .tr .tr-key{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:var(--fs-sm);color:var(--ink);margin:10px 0 0}
  .tr .tr-key i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
  .tr .tr-top{font-size:var(--fs-sm);color:var(--ink);margin:0 0 6px;line-height:1.6}
  .tr .tr-chart{position:relative}
  .tr svg{width:100%;height:auto;display:block;overflow:visible}
  .tr svg text{font-family:inherit}
  .tr .tr-hit{fill:transparent;cursor:pointer}
  .tr .tr-hit:hover,.tr .tr-hit.on{fill:var(--line);fill-opacity:.55}
  .tr .tr-tip{position:absolute;pointer-events:none;background:var(--card);color:var(--ink);border:1px solid var(--line);box-shadow:var(--shadow);border-radius:10px;padding:8px 10px;font-size:13px;line-height:1.5;white-space:nowrap;transform:translateX(-50%);z-index:2}
  .tr .tr-tip i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px}
  .tr .tr-tip b{font-variant-numeric:tabular-nums}
  .tr details{margin-top:14px;font-size:var(--fs-sm)}
  .tr summary{cursor:pointer;color:var(--brand)}
  .tr table{border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums;width:100%;max-width:520px}
  .tr th,.tr td{border-bottom:1px solid var(--line);padding:4px 8px;text-align:right}
  .tr th:first-child,.tr td:first-child{text-align:left}
  .tr .tr-how{color:var(--muted);font-size:var(--fs-sm);line-height:1.7;margin-top:12px}
  `;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  const box = document.createElement('div');
  box.className = 'tr';
  box.innerHTML = '<p class="hint">讀取使用率紀錄中…</p>';

  // usage.js 每次重畫都會換掉整個分頁內容，所以畫完就把這一塊放回「目標」提示的下面
  const place = () => {
    if (box.parentNode === panel) return;
    const anchor = panel.querySelector('.u-note');
    if (anchor) anchor.after(box);
  };
  new MutationObserver(place).observe(panel, { childList: true });
  place();

  const todayStr = () => new Date(Date.now() + TZ_MS).toISOString().slice(0, 10);
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const wdOf = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // 週一 = 0
  const r1 = (v) => Math.round(v * 10) / 10;
  const f = (v) => (v == null ? '—' : `${Number.isInteger(r1(v)) ? r1(v) : r1(v).toFixed(1)}%`);

  function summarize(h) {
    const today = todayStr();
    const days = Object.entries(h.days || {})
      .filter(([d, x]) => d < today && x.t > 0 && x.c != null)
      .map(([d, x]) => ({ d, c: (x.c / x.t) * 100, u: ((x.u || 0) / x.t) * 100 }));
    const avg = (list, k) => (list.length ? list.reduce((s, x) => s + x[k], 0) / list.length : null);
    const week = WD.map((name, i) => {
      const l = days.filter((x) => wdOf(x.d) === i);
      return { label: `週${name}`, long: `星期${name}`, n: l.length, c: avg(l, 'c'), u: avg(l, 'u') };
    });
    const mm = new Map();
    for (const x of days) {
      const k = x.d.slice(0, 7);
      if (!mm.has(k)) mm.set(k, []);
      mm.get(k).push(x);
    }
    const thisMonth = today.slice(0, 7);
    const months = [...mm.entries()].sort().map(([k, l]) => ({
      label: `${+k.slice(5)}月`,
      long: `${k.slice(0, 4) - 1911} 年 ${+k.slice(5)} 月${k === thisMonth ? '（到昨天）' : ''}`,
      n: l.length, c: avg(l, 'c'), u: avg(l, 'u'),
    }));
    return { days, week, months, since: h.since, drop: h.usedDrop || 10 };
  }

  // 一組兩根長條（連上／真的用），y 軸 0–100%
  function chart(groups, id) {
    const W = 360; const H = 190; const L = 34; const R = 6; const T = 12; const B = 26;
    const pw = W - L - R; const ph = H - T - B;
    const gw = pw / Math.max(groups.length, 1);
    const bw = Math.max(6, Math.min(22, (gw - 10) / 2));
    const y = (v) => T + ph - (v / 100) * ph;
    const bar = (x, v, col) => {
      if (v == null) return '';
      const h = Math.max(0, (v / 100) * ph); const r = Math.min(4, h, bw / 2);
      const yb = T + ph; const yt = yb - h;
      return `<path d="M${x},${yb}V${yt + r}Q${x},${yt} ${x + r},${yt}H${x + bw - r}Q${x + bw},${yt} ${x + bw},${yt + r}V${yb}Z" fill="${col}"/>`;
    };
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t"><title id="${id}-t">每組左邊是連上管理系統、右邊是真的拿出來用的平均百分比</title>`;
    for (const v of [0, 50, 100]) {
      s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/>`;
      s += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v}%</text>`;
    }
    groups.forEach((g, i) => {
      const cx = L + gw * i + gw / 2;
      s += `<rect class="tr-hit" data-i="${i}" x="${L + gw * i}" y="${T}" width="${gw}" height="${ph + B}" rx="6"/>`;
      s += bar(cx - bw - 1, g.c, 'var(--tr-c)');
      s += bar(cx + 1, g.u, 'var(--tr-u)');
      s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="12" fill="${g.n ? 'var(--ink)' : 'var(--muted)'}" pointer-events="none">${esc(g.label)}</text>`;
    });
    return `<div class="tr-chart" data-chart="${id}">${s}</svg><div class="tr-tip" hidden></div></div>`;
  }

  const best = (list, k) => list.filter((g) => g[k] != null).sort((a, b) => b[k] - a[k])[0];
  const worst = (list, k) => list.filter((g) => g[k] != null).sort((a, b) => a[k] - b[k])[0];
  const topLine = (list) => {
    const bc = best(list, 'c'); const bu = best(list, 'u'); const wu = worst(list, 'u');
    if (!bc) return '';
    const parts = [`連上最多：<b>${esc(bc.long)}</b>（${f(bc.c)}）`, `真的用最多：<b>${esc(bu.long)}</b>（${f(bu.u)}）`];
    if (wu && wu !== bu) parts.push(`最少：${esc(wu.long)}（${f(wu.u)}）`);
    return `<p class="tr-top">${parts.join('・')}</p>`;
  };
  const table = (title, list) => `<details><summary>${title}看數字</summary><table>
    <tr><th></th><th>連上管理系統</th><th>真的拿出來用</th><th>天數</th></tr>
    ${list.map((g) => `<tr><td>${esc(g.long)}</td><td>${f(g.c)}</td><td>${f(g.u)}</td><td>${g.n}</td></tr>`).join('')}
  </table></details>`;

  let S = null;
  function render(h) {
    S = summarize(h);
    const n = S.days.length;
    const key = `<div class="tr-key"><span><i style="background:var(--tr-c)"></i>連上管理系統（教育部算法）</span><span><i style="background:var(--tr-u)"></i>真的拿出來用（電量掉 ${S.drop}% 以上）</span></div>`;
    const head = `<div class="panel-head"><div><h2>📈 哪個時候用得多</h2>
      <p class="hint">${S.since ? `從 ${md(S.since)} 開始記錄，已有 ${n} 天完整資料（今天還沒過完，不算）` : '還沒開始記錄'}</p></div></div>`;
    if (!n) {
      box.innerHTML = `${head}<p class="u-note ok">已經開始記錄了，明天就會看到第一天的數字；記滿一週就能比較星期幾。</p>`;
      return;
    }
    box.innerHTML = `${head}${key}
      <h3>📆 星期一到星期日（每天平均）</h3>
      ${topLine(S.week.filter((g) => g.n))}
      ${chart(S.week, 'trw')}
      ${table('星期', S.week)}
      <h3>📅 各月份（每天平均）</h3>
      ${topLine(S.months)}
      ${chart(S.months, 'trm')}
      ${table('月份', S.months)}
      <div class="tr-how">
        <b>連上管理系統</b>：那天平板有開機、連上學校 Wi-Fi 跟 Jamf 聯絡過，就算一台（教育部的算法）。放在充電車裡開著機也會算到。<br>
        <b>真的拿出來用</b>：那天電量從當天最高點掉了 ${S.drop}% 以上，代表平板離開充電車被拿去用。比較接近實際上課的情形。<br>
        百分比是「那一天的台數 ÷ 全部台數」，再把同一個星期幾（或同一個月）的每一天平均。放假、停課的日子也會算進去，會把平均拉低。
      </div>`;
  }

  box.addEventListener('click', onHit);
  box.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') onHit(e); });
  box.addEventListener('pointerleave', () => box.querySelectorAll('.tr-tip').forEach((t) => { t.hidden = true; }));
  function onHit(e) {
    const hit = e.target.closest('.tr-hit');
    if (!hit || !S) return;
    const wrap = hit.closest('.tr-chart');
    const list = wrap.dataset.chart === 'trw' ? S.week : S.months;
    const g = list[+hit.dataset.i];
    const tip = wrap.querySelector('.tr-tip');
    wrap.querySelectorAll('.tr-hit.on').forEach((x) => x.classList.remove('on'));
    hit.classList.add('on');
    tip.innerHTML = `<b>${esc(g.long)}</b>${g.n ? `（${g.n} 天）` : ''}<br>
      <i style="background:var(--tr-c)"></i>連上 <b>${f(g.c)}</b><br><i style="background:var(--tr-u)"></i>真的用 <b>${f(g.u)}</b>`;
    const rb = hit.getBoundingClientRect(); const wb = wrap.getBoundingClientRect();
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    const x = Math.min(Math.max(rb.left - wb.left + rb.width / 2, half), wb.width - half);
    tip.style.left = `${x}px`;
    tip.style.top = "0px";
  }

  async function load() {
    try {
      const r = await fetch(`usage-history.json?t=${Date.now()}`, { cache: 'no-store' });
      if (r.status === 404) { box.innerHTML = '<div class="panel-head"><div><h2>📈 哪個時候用得多</h2><p class="hint">下一次自動更新後就會開始記錄。</p></div></div>'; return; }
      if (!r.ok) throw new Error(r.status);
      render(await r.json());
    } catch (e) {
      if (!S) box.innerHTML = '<p class="hint">讀不到使用率紀錄，請稍後再重新整理。</p>';
    }
  }
  document.getElementById('reload')?.addEventListener('click', () => setTimeout(load, 300));
  setInterval(load, 15 * 60 * 1000);
  load();
})();
