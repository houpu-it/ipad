"""從 Jamf Pro 抓全校 iPad 電量，算出需要追蹤的平板，輸出成監控後台用的 data.json。

只用 Python 標準函式庫（GitHub Actions 不必安裝套件）。
帳密只從環境變數讀取：
  JAMF_URL               例：https://xxxx.jamfcloud.com
  JAMF_CLIENT_ID / JAMF_CLIENT_SECRET   （建議：Jamf「API 角色與用戶端」建立的唯讀用戶端）
  或 JAMF_USER / JAMF_PASSWORD           （沒有用戶端時退而使用帳號密碼）
  GCHAT_WEBHOOK          （選填）Google Chat 聊天室的 Webhook 網址，有新問題時推播
  JAMF_SEND_UPDATE_INVENTORY=1           （選填）請所有平板立刻回報最新電量
  JAMF_UPDATE_INTERVAL_MIN=30            （選填）上面的指令多久送一次，預設 30 分鐘

學校名稱、分車規則、判斷門檻都在專案根目錄的 config.json，其他學校只要改那個檔。

輸出的 data.json 只放「裝置名稱、電量、回報時間、機型」，不放序號、IP、UDID 等資訊。
"""
from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

UTC = dt.timezone.utc
HISTORY_MAX = 80
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_config(path=None):
    """讀 config.json（學校名稱、分車、門檻），並設定下面會用到的全域值。"""
    global CFG, TPE, LOW, CRITICAL, NIGHT_FULL, STALE_HOURS, HISTORY_DAYS, NIGHT_START, NIGHT_END, CARTS, NAMED, OTHER, OTHER_NAMES, RETIRED
    CFG = json.load(open(path or os.path.join(ROOT, "config.json"), encoding="utf-8"))
    th = CFG.get("thresholds", {})
    LOW = th.get("low", 50)                  # 低於這個百分比 → 需要追蹤
    CRITICAL = th.get("critical", 20)        # 低於這個百分比 → 危險
    NIGHT_FULL = th.get("nightFull", 80)     # 半夜還在充電車裡，電量應該要超過這個值
    STALE_HOURS = th.get("staleHours", 72)   # 超過這麼久沒回報 → 失聯
    HISTORY_DAYS = CFG.get("historyDays", 14)
    TPE = dt.timezone(dt.timedelta(hours=CFG.get("utcOffsetHours", 8)))  # 學校所在時區
    hm = lambda s: tuple(int(x) for x in s.split(":"))
    NIGHT_START = hm(CFG.get("night", {}).get("start", "00:00"))
    NIGHT_END = hm(CFG.get("night", {}).get("end", "07:30"))
    # 依 Jamf 使用者名稱（或裝置名稱）裡的代號分車
    CARTS = [(c["prefix"].upper(), c["label"], c.get("kind", "student")) for c in CFG.get("carts", [])]
    # 後埔：config 裡寫了 names 的車，名稱完全相同的平板優先分到這一車（例：ZT19～ZT22 屬特教組，不進 Z 車）
    NAMED = {n.strip().upper(): (c["prefix"].upper(), c["label"], c.get("kind", "student"))
             for c in CFG.get("carts", []) for n in c.get("names", [])}
    OTHER = CFG.get("otherLabel", "其他")
    # 後埔：otherNames 裡的平板一律放「其他」，不進任何車（例：ZT19～ZT22，原特教組）
    OTHER_NAMES = {n.strip().upper() for n in CFG.get("otherNames", [])}
    # 後埔：Jamf「部門」設成這個名稱的平板＝除帳留用：照常監控電量、使用率，只在 data.json 加上 "retired": true 供財產對帳
    RETIRED = (CFG.get("retiredDepartment") or "除帳留用").strip()
    return CFG


def log(*a):
    print(*a, file=sys.stderr, flush=True)


class Jamf:
    def __init__(self, base: str):
        self.base = base.rstrip("/")
        self.token = None
        self.kind = None

    def _req(self, method, path, headers=None, data=None, timeout=60, raw=False):
        r = urllib.request.Request(self.base + path, method=method, headers=headers or {}, data=data)
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            body = resp.read()
            if raw:
                return body
            return json.loads(body) if body else None

    def login(self, use_client=True):
        cid, secret = os.environ.get("JAMF_CLIENT_ID"), os.environ.get("JAMF_CLIENT_SECRET")
        if use_client and cid and secret:
            data = urllib.parse.urlencode({"client_id": cid, "client_secret": secret,
                                           "grant_type": "client_credentials"}).encode()
            res = self._req("POST", "/api/oauth/token",
                            {"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"}, data)
            self.token, self.kind = res["access_token"], "oauth"
            log("以 API 用戶端登入 Jamf")
        else:
            user, pw = os.environ["JAMF_USER"], os.environ["JAMF_PASSWORD"]
            basic = base64.b64encode(f"{user}:{pw}".encode()).decode()
            res = self._req("POST", "/api/v1/auth/token", {"Authorization": "Basic " + basic, "Accept": "application/json"})
            self.token, self.kind = res["token"], "basic"
            log("以帳號密碼登入 Jamf")

    def login_and_fetch(self):
        """先用 API 用戶端；登入或讀取失敗、而且還有帳號密碼時，自動改用帳號密碼（切換期間不中斷）。"""
        try:
            self.login()
            return self.mobile_devices()
        except urllib.error.HTTPError as e:
            tried_client = os.environ.get("JAMF_CLIENT_ID") and os.environ.get("JAMF_CLIENT_SECRET")
            if not tried_client or self.kind == "basic" or not (os.environ.get("JAMF_USER") and os.environ.get("JAMF_PASSWORD")):
                raise
            log("API 用戶端無法讀取平板資料：HTTP", e.code, "，改用帳號密碼")
            self.token = None
            self.login(use_client=False)
            return self.mobile_devices()

    def get(self, path):
        return self._req("GET", path, {"Authorization": "Bearer " + self.token, "Accept": "application/json"})

    def post(self, path, raw=False, timeout=60):
        return self._req("POST", path, {"Authorization": "Bearer " + self.token, "Accept": "application/json"}, b"",
                         timeout=timeout, raw=raw)

    def logout(self):
        try:
            if self.token and self.kind == "basic":  # OAuth 權杖會自己過期，不必登出
                self.post("/api/v1/auth/invalidate-token")
        except Exception:
            pass

    def mobile_devices(self):
        out, page = [], 0
        while True:
            d = self.get(f"/api/v2/mobile-devices/detail?section=GENERAL&section=HARDWARE"
                         f"&section=USER_AND_LOCATION&page={page}&page-size=200&sort=displayName%3Aasc")
            out += d["results"]
            if len(out) >= d["totalCount"] or not d["results"]:
                return out
            page += 1

    def departments(self):
        """部門 id → 名稱（後埔：用部門「除帳留用」標示已除帳的平板）；讀不到就回空的，不影響電量監控。"""
        try:
            d = self.get("/api/v1/departments?page-size=1000")
            return {str(x.get("id")): x.get("name") or "" for x in (d or {}).get("results", [])}
        except Exception as e:
            log("讀不到部門清單：", type(e).__name__)
            return {}


def parse_time(s):
    if not s:
        return None
    try:
        value = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except (ValueError, TypeError, AttributeError):
        return None
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def iso(t):
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ") if t else None


def classify(username: str, name: str):
    # 後埔：先看裝置名稱再看使用者名稱（Hpes IT 03 的使用者是 Teacher14，不能被分到老師機）
    if (name or "").strip().upper() in OTHER_NAMES:
        return "OTHER", OTHER, "other", None
    for key in (name, username):
        key = (key or "").upper()
        key = key.strip()
        if key in NAMED:
            prefix, label, kind = NAMED[key]
            m = re.search(r"(\d+)$", key)
            return prefix, label, kind, (int(m.group(1)) if m else None)
        for prefix, label, kind in CARTS:
            # 後埔：A01、Teacher 06、教務處01 這種「代號＋數字」的名稱，數字就是格號
            m = re.match(rf"^{re.escape(prefix)}[-_ ]?(\d+)$", key)
            if m:
                return prefix, label, kind, int(m.group(1))
            if re.search(rf"(^|[-_]){re.escape(prefix)}[-_]", key):
                m = re.search(r"-(\d+)\s*$", key)
                return prefix, label, kind, (int(m.group(1)) if m else None)
    return "OTHER", OTHER, "other", None


def is_night(t: dt.datetime):
    hm = t.astimezone(TPE).timetuple()[3:5]
    if NIGHT_START <= NIGHT_END:
        return NIGHT_START <= hm < NIGHT_END
    return hm >= NIGHT_START or hm < NIGHT_END  # 例如 22:00～06:00 跨過午夜


def night_date(t: dt.datetime):
    """這筆回報屬於哪一晚：跨午夜的時段（例如 22:00～06:00）算到隔天。"""
    local = t.astimezone(TPE)
    if NIGHT_START > NIGHT_END and local.timetuple()[3:5] >= NIGHT_START:
        local += dt.timedelta(days=1)
    return local.strftime("%Y-%m-%d")


def charged_since(hist, since_iso, rise=2):
    """從某次回報之後，電量有沒有比途中最低點高出 rise% 以上（代表有接上充電）。"""
    t0 = parse_time(since_iso)
    low = None
    for t, b in hist:
        if parse_time(t) < t0:
            continue
        if low is not None and b >= low + rise:
            return True
        low = b if low is None else min(low, b)
    return False


def build(devs, prev, now, depts=None):
    prev_by_id = {str(d["id"]): d for d in prev.get("devices", [])}
    cutoff = now - dt.timedelta(days=HISTORY_DAYS)
    out = []
    for x in devs:
        g, h, ul = x.get("general") or {}, x.get("hardware") or {}, x.get("userAndLocation") or {}
        did = str(x.get("mobileDeviceId"))
        name = g.get("displayName") or ""
        user = ul.get("username") or ""
        dept = ul.get("department")
        if isinstance(dept, dict):
            dept = dept.get("name")
        dept = (dept or (depts or {}).get(str(ul.get("departmentId") or ""), "") or "").strip()
        cart, cart_label, kind, slot = classify(user, name)
        bat = h.get("batteryLevel")
        rep = parse_time(g.get("lastInventoryUpdateDate"))
        contact = parse_time(g.get("lastContactDate"))
        # 後埔：管理描述檔到期日（過期就要用 Apple Configurator 2 重置）
        mdm_exp = parse_time(g.get("mdmProfileExpiration") or g.get("mdmProfileExpirationDate"))

        hist = [list(p) for p in prev_by_id.get(did, {}).get("history", [])]
        if rep and bat is not None and all(p[0] != iso(rep) for p in hist):
            hist.append([iso(rep), bat])
        # 依時間排好：Jamf 偶爾會把「回報時間」倒回比較舊的一筆，不排序的話最新一筆會算錯
        uniq = {p[0]: p for p in hist if parse_time(p[0]) and parse_time(p[0]) >= cutoff}  # 同一時間只留一筆
        hist = sorted(uniq.values(), key=lambda p: parse_time(p[0]))[-HISTORY_MAX:]

        flags = []
        night_of = None  # 「半夜沒充飽」是哪一晚（台灣日期），每晚各提醒一次
        age_h = (now - rep).total_seconds() / 3600 if rep else None
        if bat is not None:
            if bat < CRITICAL:
                flags.append("critical")
            elif bat < LOW:
                flags.append("low")
        if age_h is None or age_h > STALE_HOURS:
            flags.append("stale")
        if kind == "student":
            # 半夜（預設 00:00–07:30）回報時電量還不到 80% → 很可能整晚沒充到電
            recent_night = [p for p in hist if is_night(parse_time(p[0]))
                            and (now - parse_time(p[0])).total_seconds() < 20 * 3600]
            # 但之後若已回升到 80% 以上，或半夜之後電量開始往上升（線重新插好、有在充），就不必再追
            if recent_night and recent_night[-1][1] < NIGHT_FULL and hist[-1][1] < NIGHT_FULL \
                    and not charged_since(hist, recent_night[-1][0]):
                flags.append("night")
                night_of = night_date(parse_time(recent_night[-1][0]))
            # 跟「至少 2 小時前」的那次回報比：兩次都低於 50%，而且沒有回升
            # （回報間隔不固定，所以找「至少 2 小時前」的那一筆來比，不只比相鄰兩次）
            if len(hist) >= 2:
                t2, b2 = parse_time(hist[-1][0]), hist[-1][1]
                older = [p for p in hist[:-1] if (t2 - parse_time(p[0])).total_seconds() >= 2 * 3600]
                if older:
                    b1 = older[-1][1]
                    if b1 < LOW and b2 < LOW and b2 <= b1 + 2:
                        flags.append("persist")
        trend = None
        if len(hist) >= 2 and rep and hist[-1][0] == iso(rep):
            trend = hist[-1][1] - hist[-2][1]

        out.append({
            "id": did, "name": name, "user": user, "cart": cart, "cartLabel": cart_label,
            "kind": kind, "slot": slot, "model": h.get("model") or "", "battery": bat,
            "reportedAt": iso(rep), "contactAt": iso(contact), "mdmExpiresAt": iso(mdm_exp), "trend": trend,
            "flags": flags, "nightOf": night_of, "history": hist,
        })
        if dept == RETIRED:
            out[-1]["retired"] = True
    return out


# ---- 後埔：使用率每日紀錄（usage-history.json）----
# Jamf 只留「最後一次連線時間」，所以每次執行都把「這幾天有連線的平板」記下來，才看得出哪個月、星期幾比較高。
# 兩種「有用」：
#   c＝連上管理系統（教育部算法，開機連上 Wi-Fi 就算）
#   u＝真的有拿出來用（同一天內電量從高點掉了 USED_DROP% 以上）
# 最近 OPEN_DAYS 天保留平板 id 清單（之後的執行可能補到漏掉的連線），更早的只留台數。
USED_DROP = 10
OPEN_DAYS = 14


def local_date(t):
    return t.astimezone(TPE).strftime("%Y-%m-%d")


def used_days(hist):
    """電量紀錄裡，哪幾天（台灣日期）同一天內從高點掉了 USED_DROP% 以上。"""
    days, peak = set(), {}
    for t, b in hist:
        pt = parse_time(t)
        if pt is None or b is None:
            continue
        d = local_date(pt)
        if d not in peak or b > peak[d]:
            peak[d] = b
        elif peak[d] - b >= USED_DROP:
            days.add(d)
    return days


# 2026-12-16：時段（和網頁「實際使用」的上午／下午／晚上同一套算法）
SLOTS = (("am", 8, 12), ("pm", 12, 17), ("ev", 17, 22))
SLOT_PART = 5  # 那個時段掉 5% 以上才算


def slot_usage(hist):
    """電量紀錄裡，哪幾天（台灣日期）有用（同一天從高點掉 USED_DROP% 以上），以及電量是在哪些時段掉的。
    回傳 {日期: {"am", "pm", ...}}；有用但沒對到任何時段的是空集合。"""
    by = {}
    for t, b in hist:
        pt = parse_time(t)
        if pt is None or b is None:
            continue
        lt = pt.astimezone(TPE)
        by.setdefault(lt.strftime("%Y-%m-%d"), []).append((lt, b))
    out = {}
    for d, pts in by.items():
        pts.sort(key=lambda p: p[0])
        peak, used = -1, False
        for _, b in pts:
            if b > peak:
                peak = b
            elif peak - b >= USED_DROP:
                used = True
        if not used:
            continue
        day0 = pts[0][0].replace(hour=0, minute=0, second=0, microsecond=0)
        acc = {k: 0.0 for k, _, _ in SLOTS}
        for (t1, b1), (t2, b2) in zip(pts, pts[1:]):
            if b1 - b2 <= 0 or t2 <= t1:
                continue
            span = (t2 - t1).total_seconds()
            for k, s, e in SLOTS:  # 兩次回報之間掉的電量，照時間比例分給各時段
                ov = (min(t2, day0 + dt.timedelta(hours=e)) - max(t1, day0 + dt.timedelta(hours=s))).total_seconds()
                if ov > 0:
                    acc[k] += (b1 - b2) * ov / span
        out[d] = {k for k, v in acc.items() if v >= SLOT_PART}
    return out


def update_usage_history(devices, prev, now):
    days = {k: dict(v) for k, v in (prev.get("days") or {}).items()}
    today = local_date(now)
    since = prev.get("since") or today  # 第一次執行的那天開始記；更早的日子資料不完整，不記
    open_from = local_date(now - dt.timedelta(days=OPEN_DAYS - 1))

    def day(d):
        x = days.setdefault(d, {})
        x.setdefault("ci", [])
        x.setdefault("ui", [])
        return x

    sets = {}
    for d in devices:
        ct = parse_time(d.get("contactAt"))
        if ct and ct <= now + dt.timedelta(hours=1):
            cd = local_date(ct)
            if since <= cd and cd >= open_from:
                sets.setdefault(cd, [set(), set()])[0].add(d["id"])
        for ud in used_days(d.get("history") or []):
            if since <= ud <= today and ud >= open_from:
                sets.setdefault(ud, [set(), set()])[1].add(d["id"])
    for d, (cs, us) in sets.items():
        x = day(d)
        x["ci"] = sorted(set(x["ci"]) | cs, key=lambda v: (len(v), v))
        x["ui"] = sorted(set(x["ui"]) | us, key=lambda v: (len(v), v))
    # 2026-12-16：各車每天 [台數, 用過, 上午, 下午, 晚上]（學期統計用）
    # 最近 2 天每次重算；更早的日子算過一次就固定（電量紀錄只留約兩週，太舊的日子重算會變少）
    sizes, per = {}, {}
    for d in devices:
        lab = d.get("cartLabel") or "其他"
        sizes[lab] = sizes.get(lab, 0) + 1
        for ud, slots in slot_usage(d.get("history") or []).items():
            if since <= ud <= today:
                c = per.setdefault(ud, {}).setdefault(lab, [0, 0, 0, 0])
                c[0] += 1
                for i, (k, _, _) in enumerate(SLOTS):
                    if k in slots:
                        c[i + 1] += 1
    fresh_from = local_date(now - dt.timedelta(days=2))
    for ud, x in days.items():
        if not (since <= ud <= today) or (ud < fresh_from and "carts" in x):
            continue
        cs = per.get(ud, {})
        x["carts"] = {lab: [n] + cs.get(lab, [0, 0, 0, 0]) for lab, n in sorted(sizes.items())}
    if since <= today:
        day(today)["t"] = len(devices)  # 當天的總台數（以當天最後一次執行為準）

    out = {}
    for d in sorted(days):
        x = days[d]
        if "ci" in x:
            x["c"], x["u"] = len(x["ci"]), len(x["ui"])
        if not x.get("t"):
            x["t"] = len(devices)
        if d < open_from:  # 超過兩週就不會再補，只留台數
            x.pop("ci", None)
            x.pop("ui", None)
        out[d] = x
    return {"generatedAt": iso(now), "since": since, "usedDrop": USED_DROP, "days": out}


def load_usage_prev(path, prev_data):
    """讀上一輪使用率紀錄；不存在時只有「第一次」才允許從空白開始，避免整份紀錄被洗掉。"""
    if path and os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, encoding="utf-8") as f:
            u = json.load(f)
        if not isinstance(u, dict) or not isinstance(u.get("days"), dict):
            raise ValueError("使用率紀錄格式不正確")
        return u
    if prev_data.get("usageSince"):
        raise ValueError("之前已經開始記使用率，這次卻讀不到紀錄")
    return {}


def summarize(devices):
    s = {"total": len(devices)}
    for f in ("critical", "low", "night", "persist", "stale"):
        s[f] = sum(1 for d in devices if f in d["flags"])
    s["needCheck"] = sum(1 for d in devices if d["kind"] == "student" and "stale" not in d["flags"] and
                         any(f in d["flags"] for f in ("critical", "low", "night", "persist")))
    return s


ALERT_FLAGS = ("critical", "night", "persist")


def alert_tags(d):
    """這台現在要通知的標記；「半夜沒充飽」帶上是哪一晚，例如 night@2026-11-27。"""
    tags = {f for f in d["flags"] if f in ALERT_FLAGS and f != "night"}
    if "night" in d["flags"]:
        tags.add("night@" + (d.get("nightOf") or ""))
    return tags


def notify(devices, prev, now):
    """同一台平板出現「新的」問題標記才推播。

    alerted 記的是每台「已經通知過的標記」，例如 {"123": "critical,night@2026-11-27"}。
    平板每小時回報一次也不會重複通知；某個標記解除後又出現，才會再通知。
    「半夜沒充飽」每晚各算一次：前一晚通知過、隔天半夜還是沒充飽，會再提醒一次。
    """
    hook = os.environ.get("GCHAT_WEBHOOK")
    by_id = {d["id"]: d for d in devices}
    known = {}
    for k, v in prev.get("alerted", {}).items():
        d = by_id.get(k)
        if not d:
            continue
        cur = alert_tags(d)
        if re.match(r"\d{4}-", str(v)):
            # 舊格式（記回報時間）：當作現在的標記都通知過了，避免改版後一次重推；
            # 「連續低電量」是這版才修好的判斷，第一次出現仍要通知
            known[k] = cur - {"persist"}
        else:
            old = set(filter(None, str(v).split(",")))
            if "night" in old:  # 沒有日期的舊寫法：當作這一晚已經通知過
                old = (old - {"night"}) | {t for t in cur if t.startswith("night@")}
            known[k] = old & cur  # 已解除的標記拿掉，之後再出現會再通知
    fresh = []
    for d in devices:
        if (d["kind"] == "student" and d["reportedAt"] and "stale" not in d["flags"]
                and alert_tags(d) - known.get(d["id"], set())):
            fresh.append(d)
    if hook and fresh:
        reason = {"critical": "電量危險", "night": "半夜沒充飽", "persist": "連續低電量"}
        batch = sorted(fresh, key=lambda d: (d["cart"], d["slot"] or 0))[:30]
        lines = [f"🔋 *平板電量警示*（{now.astimezone(TPE):%m/%d %H:%M}）本次列出 {len(batch)} 台需要檢查的平板："]
        for d in batch:
            tags = "、".join(reason[f] for f in d["flags"] if f in reason)
            lines.append(f"• {d['cartLabel']} {d['slot'] or ''} 號（{d['name']}）{d['battery']}%｜{tags}")
        site = os.environ.get("SITE_URL")
        if site:
            lines.append(f"👉 監控後台：{site}")
        try:
            req = urllib.request.Request(hook, method="POST", data=json.dumps({"text": chr(10).join(lines)}).encode(),
                                         headers={"Content-Type": "application/json; charset=UTF-8"})
            urllib.request.urlopen(req, timeout=20).read()
            for d in batch:  # 只記實際列出的平板；其餘留待下一輪推播
                known[d["id"]] = known.get(d["id"], set()) | alert_tags(d)
            log(f"已推播 {len(batch)} 台，另有 {len(fresh) - len(batch)} 台待下次推播")
        except Exception as e:  # 推播失敗不影響後台更新
            log("推播失敗：", type(e).__name__)
    # 只保留還有問題標記的平板，避免紀錄無限長大
    return {k: ",".join(sorted(v)) for k, v in known.items() if v}


def load_previous(path):
    """讀取並檢查上一輪資料；損壞或缺失時停止，避免以空資料覆蓋歷史。"""
    with open(path, encoding="utf-8") as f:
        prev = json.load(f)
    if not isinstance(prev, dict) or not parse_time(prev.get("generatedAt")):
        raise ValueError("上一輪資料缺少有效的產生時間")
    devices, alerted = prev.get("devices"), prev.get("alerted")
    if not isinstance(devices, list) or not isinstance(alerted, dict):
        raise ValueError("上一輪資料缺少裝置清單或通知狀態")
    if any(not isinstance(d, dict) or "id" not in d or not isinstance(d.get("history"), list) for d in devices):
        raise ValueError("上一輪裝置紀錄格式不正確")
    return prev


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prev", default="prev.json")
    ap.add_argument("--out", default="site/data.json")
    ap.add_argument("--config", default=None, help="預設是專案根目錄的 config.json")
    ap.add_argument("--usage-prev", default=None, help="上一輪的 usage-history.json（後埔：使用率每日紀錄）")
    ap.add_argument("--usage-out", default=None, help="這一輪要寫出的 usage-history.json")
    a = ap.parse_args()
    load_config(a.config)
    try:
        prev = load_previous(a.prev)
    except (OSError, ValueError, TypeError) as e:
        raise SystemExit(f"無法使用上一輪資料，為保護紀錄已停止更新：{e}") from e
    usage_prev = None
    if a.usage_out:
        try:
            usage_prev = load_usage_prev(a.usage_prev, prev)
        except (OSError, ValueError, TypeError) as e:
            raise SystemExit(f"無法使用上一輪使用率紀錄，為保護紀錄已停止更新：{e}") from e
    now = dt.datetime.now(UTC)
    jamf = Jamf(os.environ["JAMF_URL"])
    depts = {}
    try:
        devs = jamf.login_and_fetch()
        depts = jamf.departments()
        last_cmd = parse_time(prev.get("inventoryCommandAt"))
        interval = float(os.environ.get("JAMF_UPDATE_INTERVAL_MIN") or 30)
        if os.environ.get("JAMF_SEND_UPDATE_INVENTORY") == "1":
            # 「請平板回報」照設定的間隔送（預設 30 分鐘；排程每 30 分鐘跑一次，所以每次都會送）；
            # 留 5 分鐘緩衝，避免排程時間些微提早造成整整跳過一輪
            if last_cmd is None or (now - last_cmd).total_seconds() >= (interval - 5) * 60:
                # 後埔：800 多台一次送，Jamf 常超過 60 秒才回應而逾時，所以每 200 台一批、每批最多等 90 秒（4 批最壞 6 分鐘，流程上限 10 分鐘）
                ids = [str(d["mobileDeviceId"]) for d in devs if (d.get("general") or {}).get("managed")]
                sent = 0
                for i in range(0, len(ids), 200):
                    batch = ids[i:i + 200]
                    try:
                        jamf.post("/JSSResource/mobiledevicecommands/command/UpdateInventory/id/" + ",".join(batch),
                                  raw=True, timeout=90)
                        sent += len(batch)
                    except urllib.error.HTTPError as e:
                        log("送出更新電量指令失敗：", e.code)
                    except TimeoutError:
                        # 逾時通常是 Jamf 還在處理，指令多半已經建立；算已送，避免 30 分鐘內重複送
                        sent += len(batch)
                        log(f"第 {i // 200 + 1} 批回應逾時（指令可能已送出）")
                    except Exception as e:
                        log("送出更新電量指令失敗：", type(e).__name__)
                if sent:
                    last_cmd = now
                    log(f"已請 {sent} 台平板回報最新電量")
            else:
                log(f"距上次請平板回報不到 {interval:.0f} 分鐘，這次略過")
    finally:
        jamf.logout()

    devices = build(devs, prev, now, depts)
    data = {
        "generatedAt": iso(now),
        "school": CFG.get("school", {}),
        "thresholds": {"low": LOW, "critical": CRITICAL, "nightFull": NIGHT_FULL, "staleHours": STALE_HOURS,
                       "nightStart": "%02d:%02d" % NIGHT_START, "nightEnd": "%02d:%02d" % NIGHT_END},
        "carts": [label for _, label, _ in CARTS] + [OTHER],
        # 後埔 2026-12-11：不再把 Jamf 主機網址放進公開的 data.json（詳情窗的「到 Jamf 排查」按鈕因此不顯示）；
        # 真的要按鈕，在 config.json 填 jamfConsoleUrl（等於公開這個網址）
        "jamfUrl": (CFG.get("jamfConsoleUrl") or "").rstrip("/"),
        "summary": summarize(devices),
        "devices": devices,
        "alerted": notify(devices, prev, now),
        "inventoryCommandAt": iso(last_cmd),
    }
    if a.usage_out:
        uh = update_usage_history(devices, usage_prev, now)
        data["usageSince"] = uh["since"]
        os.makedirs(os.path.dirname(a.usage_out) or ".", exist_ok=True)
        with open(a.usage_out, "w", encoding="utf-8") as f:
            json.dump(uh, f, ensure_ascii=False, separators=(",", ":"))
        log("使用率紀錄：從", uh["since"], "開始，共", len(uh["days"]), "天")
    elif prev.get("usageSince"):
        data["usageSince"] = prev["usageSince"]
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    log("完成：", json.dumps(data["summary"], ensure_ascii=False))
    # 2026-12-11：專案是公開的，執行紀錄人人看得到；只留台數，不再印出部門名稱與欄位清單
    log("除帳留用", sum(1 for d in devices if d.get("retired")), "台")


if __name__ == "__main__":
    main()
