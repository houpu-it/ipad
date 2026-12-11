/* 後埔國小：🔄 更新資料按鈕
 * 按下去請「iPad 電量監控站鬧鐘」（Apps Script）叫 GitHub 馬上從 Jamf 抓一次，並請平板回報電量。
 * 金鑰在 Apps Script 裡，網頁只知道下面這個網址；沒有通關碼它不會做任何事。
 * 通關碼第一次按時輸入，這台裝置會記住（localStorage hpes-run-pin）；通關碼錯了會清掉重問。
 * 冷卻 5 分鐘、錯 5 次鎖 15 分鐘都在 Apps Script 那邊控制。
 * 原本的「↻ 重新整理」按鈕（#reload，app.js 會用到所以不刪）在這裡藏起來。
 */
(() => {
  'use strict';
  const RUN_URL = 'https://script.google.com/macros/s/AKfycbwmvp3mRez3Ml0mWzZ5fcCevMnCfwepRZEqryL_FMPWu_ndAcTpDiQx_UJBI_RBTSe3YQ/exec';
  const PIN_KEY = 'hpes-run-pin';
  const WAIT_MAX_MS = 4 * 60 * 1000; // 最多等 4 分鐘看資料有沒有換新
  const POLL_MS = 15 * 1000;

  const get = () => { try { return localStorage.getItem(PIN_KEY); } catch (e) { return null; } };
  const set = (v) => { try { localStorage.setItem(PIN_KEY, v); } catch (e) { /* 存不了就每次問 */ } };
  const del = () => { try { localStorage.removeItem(PIN_KEY); } catch (e) { /* 略 */ } };

  const style = document.createElement('style');
  style.textContent = `
  .run-btn{white-space:nowrap}
  #reload{display:none!important} /* 使用者決定拿掉「↻ 重新整理」，只留「🔄 更新資料」（跑完會自動重讀） */
  .run-btn:disabled{opacity:.6;cursor:wait}
  .run-btn .ic{display:inline-block}
  .run-btn.busy .ic{animation:run-spin 1s linear infinite}
  @keyframes run-spin{to{transform:rotate(360deg)}}
  .run-msg{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);max-width:calc(100vw - 32px);background:#1f2a2e;color:#fff;padding:10px 16px;border-radius:12px;font-size:15px;line-height:1.4;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:9999;text-align:center}
  .run-msg[hidden]{display:none}
  html[data-theme="dark"] .run-msg{background:#e6ecee;color:#14191b}
  @media print{.run-btn,.run-msg{display:none!important}}
  `;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-ghost run-btn';
  btn.title = '馬上從 Jamf 抓最新資料，並請平板回報電量';
  btn.setAttribute('aria-label', '更新資料');
  btn.innerHTML = '<span class="ic" aria-hidden="true">🔄</span><span>更新資料</span>';

  const msg = document.createElement('div');
  msg.className = 'run-msg';
  msg.setAttribute('role', 'status');
  msg.setAttribute('aria-live', 'polite');
  msg.hidden = true;
  document.body.appendChild(msg);
  let msgTimer = null;
  const say = (text, ms = 5000) => {
    msg.textContent = text;
    msg.hidden = false;
    clearTimeout(msgTimer);
    if (ms) msgTimer = setTimeout(() => { msg.hidden = true; }, ms);
  };

  const busy = (on) => { btn.disabled = on; btn.classList.toggle('busy', on); };
  // 2026-12-11 瘦身：只問「資料檔換了沒」（HEAD，幾百位元組），不再每 15 秒下載整個 data.json（約 425 KB）
  const stamp = async () => {
    try {
      const r = await fetch('data.json?t=' + Date.now(), { method: 'HEAD', cache: 'no-store' });
      return r.ok ? (r.headers.get('last-modified') || r.headers.get('etag') || '') : '';
    } catch (e) { return ''; }
  };

  const waitForNewData = async (before) => {
    const end = Date.now() + WAIT_MAX_MS;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const now = await stamp();
      if (now && now !== before) {
        say('✅ 資料已更新，重新整理中…', 0);
        setTimeout(() => location.reload(), 800);
        return;
      }
    }
    busy(false);
    say('還在更新中，等一下再重新整理看看（平板回報有時要幾分鐘）', 8000);
  };

  btn.addEventListener('click', async () => {
    let pin = get();
    if (!pin) {
      pin = (window.prompt('請輸入「更新資料」的通關碼\n（只要輸入一次，這台裝置會記住）') || '').trim();
      if (!pin) return;
    }
    busy(true);
    say('正在請系統更新…', 0);
    const before = await stamp();
    let res;
    try {
      res = await fetch(RUN_URL, { method: 'POST', body: JSON.stringify({ pin }) }).then((r) => r.json());
    } catch (e) {
      busy(false);
      say('連不上更新服務，請稍後再試', 6000);
      return;
    }
    if (res && res.ok) {
      set(pin);
      say('🔄 已請系統更新，也請平板回報電量。約 1 分鐘後自動重新整理', 0);
      waitForNewData(before);
      return;
    }
    busy(false);
    if (res && res.badPin) {
      del();
      say('通關碼不對，請再按一次重新輸入', 6000);
    } else {
      say((res && res.msg) || '更新請求失敗，請稍後再試', 6000);
    }
  });

  // 放在「↻ 重新整理」旁邊
  const reload = document.getElementById('reload');
  if (reload) reload.after(btn);
  else (document.getElementById('status') || document.querySelector('header.top') || document.body).appendChild(btn);
})();
