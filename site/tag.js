/* 後埔：同一台車裡的第二組平板（例：教務處裡的本土語01～05），
 * 格子上顯示成「本01」，並排在原本的平板後面，避免兩個 01 分不出來。
 * 做法：讀 data.json 時把這些平板的格號換成「排序時當 1000+號、顯示時寫 本01」。
 * 要加別的代號，在 TAGS 加一行即可（左邊是 config.json 的 prefix，右邊是格子上的字）。 */
(function () {
  const TAGS = { '本土語': '本' };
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
  window.fetch = function (u, ...rest) {
    return orig.call(this, u, ...rest).then((res) => {
      if (String((u && u.url) || u).includes('data.json')) {
        const j = res.json.bind(res);
        res.json = () => j().then(fix);
      }
      return res;
    });
  };
})();
