/* 後埔：所有程式共用一次 data.json 下載＋第二組平板顯示成「本01」
 *
 * 1) 共用下載（2026-12-11 瘦身）：app.js、usage.js、cart.js、home.js、retired.js 各自都會讀 data.json，
 *    原本一打開網頁就下載 5 次（每次約 425 KB）。這裡把 60 秒內的讀取合併成一次網路下載，
 *    每支程式仍各拿一份自己的資料（互不干擾）。只處理一般讀取（GET）；「更新資料」按鈕用的 HEAD 不經過這裡。
 *
 * 2) 同一台車裡的第二組平板（例：教務處裡的本土語01～05），格子上顯示成「本01」，並排在原本的平板後面。
 *    要加別的代號，在 TAGS 加一行即可（左邊是 config.json 的 prefix，右邊是格子上的字）。
 */
(function () {
  const TAGS = { '本土語': '本' };
  const SHARE_MS = 60 * 1000;
  const fix = (data) => {
    ((data && data.devices) || []).forEach((d) => {
      const t = TAGS[d.cart];
      if (t && typeof d.slot === 'number') {
        const n = d.slot;
        d.slot = { valueOf: () => 1000 + n, toString: () => t + String(n).padStart(2, '0'), toJSON: () => n };
      }
    });
    return data;
  };

  const orig = window.fetch;
  let shared = null; // { at, p: Promise<{status, text}> }
  const isData = (u) => /(^|\/)data\.json(\?|$)/.test(String((u && u.url) || u));
  const isGet = (u, opt) => ((opt && opt.method) || (u && u.method) || 'GET').toUpperCase() === 'GET';

  function sharedText(u, opt) {
    if (!shared || Date.now() - shared.at > SHARE_MS) {
      const p = orig.call(window, u, opt).then(async (res) => ({ status: res.status, text: await res.text() }));
      shared = { at: Date.now(), p };
      p.then((r) => { if (r.status !== 200) shared = null; }, () => { shared = null; });
    }
    return shared.p;
  }

  window.fetch = function (u, opt) {
    if (!isData(u) || !isGet(u, opt)) return orig.apply(this, arguments);
    return sharedText(u, opt).then(({ status, text }) => {
      const res = new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
      res.json = () => Promise.resolve(fix(JSON.parse(text)));
      return res;
    });
  };
})();
