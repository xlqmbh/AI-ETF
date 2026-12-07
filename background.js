/* AI看基 · 后台服务（MV3 Service Worker） */

/* 行情域名做多路回退，单个域名被限流时自动换下一个 */
const QUOTE_HOSTS = [
  'https://push2.eastmoney.com',
  'https://push2delay.eastmoney.com',
  'https://push2his.eastmoney.com'
];
const QUOTE_PATH = '/api/qt/ulist.np/get';
const FUND_API = 'https://fundmobapi.eastmoney.com/FundMNewApi/FundMNFInfo';
const QUOTE_FIELDS = 'f1,f2,f3,f4,f12,f13,f14,f124';

/* 顶部常驻宽基指数 */
const INDICES = [
  { secid: '1.000001', label: '上证' },
  { secid: '0.399001', label: '深成' },
  { secid: '0.399006', label: '创业板' },
  { secid: '1.000300', label: '沪深300' }
];

const DEFAULT_ITEMS = [
  { code: '510300', kind: 'auto', name: '' },
  { code: '161725', kind: 'auto', name: '' },
  { code: '110022', kind: 'auto', name: '' }
];

const DEFAULT_SETTINGS = { interval: 60, notify: false, threshold: 2, sortPct: false };
const HIST_MAX = 48;
const NAV_TTL = 5 * 60 * 1000;

class NetError extends Error {}

/* ---------------- 状态 ---------------- */

async function readState() {
  const s = await chrome.storage.local.get(['items', 'quotes', 'settings', 'meta']);
  return {
    /* 只有从没初始化过（undefined）才用默认自选；用户手动清空后应保持空列表 */
    items: Array.isArray(s.items) ? s.items : DEFAULT_ITEMS.map(i => ({ ...i })),
    quotes: s.quotes || {},
    settings: Object.assign({}, DEFAULT_SETTINGS, s.settings || {}),
    meta: s.meta || {}
  };
}

/* ---------------- 数据请求 ---------------- */

/* 东方财富接口对密集请求偶发空响应，这里带指数退避重试 */
async function fetchJson(url, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      if (!text) throw new Error('接口空响应');
      return JSON.parse(text);
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) {
        const wait = 400 * Math.pow(2, i) + Math.random() * 200;
        await new Promise(r => setTimeout(r, wait));
      }
    }
  }
  throw lastErr;
}

/* 腾讯行情作为备用源（场内品种覆盖全，稳定性更好） */
const TENCENT_API = 'https://qt.gtimg.cn/q=';

function tencentSymbol(secid) {
  const [m, code] = secid.split('.');
  return (m === '1' ? 'sh' : 'sz') + code;
}

async function fetchQuotesTencent(secids) {
  const symbols = secids.map(tencentSymbol);
  const res = await fetch(TENCENT_API + symbols.join(','), { cache: 'no-store' });
  if (!res.ok) throw new Error('腾讯行情 HTTP ' + res.status);
  const text = new TextDecoder('gbk').decode(await res.arrayBuffer());
  const rows = [];
  text.split(';').forEach(seg => {
    const m = seg.match(/v_([a-zA-Z]{2}\d+)="([^"]*)"/);
    if (!m) return;
    const f = m[2].split('~');
    if (f.length < 33) return;
    const price = parseFloat(f[3]);
    if (!(price > 0)) return;
    const market = m[1].slice(0, 2).toLowerCase() === 'sh' ? 1 : 0;
    let ts = Date.now();
    if (f[30] && /^\d{14}$/.test(f[30])) {
      ts = new Date(
        +f[30].slice(0, 4), +f[30].slice(4, 6) - 1, +f[30].slice(6, 8),
        +f[30].slice(8, 10), +f[30].slice(10, 12), +f[30].slice(12, 14)
      ).getTime();
    }
    rows.push({
      f12: m[1].slice(2),
      f13: market,
      f14: (f[1] || '').trim(),
      f2: price,
      f4: parseFloat(f[31]),
      f3: parseFloat(f[32]),
      f124: Math.floor(ts / 1000)
    });
  });
  return rows;
}

async function fetchQuotes(secids) {
  if (!secids.length) return [];
  const query = `?fltt=2&invt=2&fields=${QUOTE_FIELDS}` +
    `&secids=${encodeURIComponent(secids.join(','))}`;
  let lastErr;
  for (const host of QUOTE_HOSTS) {
    try {
      const j = await fetchJson(host + QUOTE_PATH + query, 2);
      const d = j && j.data ? j.data.diff : null;
      const rows = Array.isArray(d) ? d : d ? [d] : [];
      if (rows.length) return rows;
      throw new Error('空结果');
    } catch (e) {
      lastErr = e;
    }
  }
  /* 东财整体不可用时，切腾讯行情兜底 */
  try {
    const rows = await fetchQuotesTencent(secids);
    if (rows.length) return rows;
    throw new Error('腾讯行情空结果');
  } catch (e) {
    lastErr = e;
  }
  throw new Error('行情服务暂时不可达' + (lastErr && lastErr.message ? '（' + lastErr.message + '）' : ''));
}

async function fetchNavs(codes) {
  if (!codes.length) return [];
  const url = `${FUND_API}?pageIndex=1&pageSize=${Math.max(20, codes.length)}` +
    `&plat=Android&appType=ttjj&product=EFund&Version=1&deviceid=1` +
    `&Fcodes=${encodeURIComponent(codes.join(','))}`;
  const j = await fetchJson(url);
  const rows = j && Array.isArray(j.Datas) ? j.Datas : [];
  return rows.map(d => ({
    code: d.FCODE,
    name: d.SHORTNAME,
    nav: d.NAV,
    pct: d.NAVCHGRT,
    date: d.PDATE
  })).filter(r => r.name);
}

/* ---------------- 代码识别 ---------------- */

function secidCandidates(code) {
  return /^[569]/.test(code[0]) ? ['1.' + code, '0.' + code] : ['0.' + code, '1.' + code];
}

/* 5/6 开头基本是场内沪市，15/16/18/50/51/52 优先按场内（LOF/ETF）处理 */
function preferRealtime(code) {
  return /^[569]/.test(code[0]) || /^(15|16|18|50|51|52)/.test(code);
}

function pickRow(rows, code, secid) {
  const exact = rows.find(r => r.f13 !== undefined && `${r.f13}.${r.f12}` === secid);
  if (exact) return exact;
  return rows.find(r => r.f12 === code && typeof r.f2 === 'number');
}

/* 返回 null 表示确实没有场内行情；网络异常抛 NetError，不降级 */
async function tryRealtime(code) {
  let rows;
  try {
    rows = await fetchQuotes(secidCandidates(code));
  } catch (e) {
    throw new NetError('行情接口暂时不可用');
  }
  for (const sid of secidCandidates(code)) {
    const hit = pickRow(rows, code, sid);
    if (hit && typeof hit.f2 === 'number') return { secid: sid, row: hit };
  }
  return null;
}

async function tryNav(code) {
  let rows;
  try {
    rows = await fetchNavs([code]);
  } catch (e) {
    throw new NetError('基金接口暂时不可用');
  }
  return rows[0] || null;
}

async function detectItem(code) {
  const order = preferRealtime(code) ? ['rt', 'nav'] : ['nav', 'rt'];
  let netErr = '';
  for (const src of order) {
    try {
      if (src === 'rt') {
        const rt = await tryRealtime(code);
        if (rt) return { kind: 'rt', secid: rt.secid, name: rt.row.f14 || code };
      } else {
        const nav = await tryNav(code);
        if (nav) return { kind: 'nav', name: nav.name };
      }
    } catch (e) {
      netErr = e.message || '接口暂时不可用';
    }
  }
  if (netErr) throw new NetError(netErr);
  throw new Error('没找到这个代码，确认是 6 位基金 / ETF 代码吗？');
}

/* ---------------- 刷新主流程 ---------------- */

let refreshing = null;

async function refresh() {
  if (refreshing) return refreshing;
  refreshing = doRefresh().finally(() => { refreshing = null; });
  return refreshing;
}

function pushHist(prev, value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return prev.hist || [];
  return (prev.hist || []).concat([value]).slice(-HIST_MAX);
}

async function doRefresh() {
  const state = await readState();
  const meta = Object.assign({}, state.meta);

  /* 1. 识别还没识别过的代码（网络异常时保留 auto，下一轮再试） */
  for (const item of state.items) {
    if (!item.kind || item.kind === 'auto' || (!item.secid && item.kind === 'rt')) {
      try {
        const info = await detectItem(item.code);
        item.kind = info.kind;
        item.name = info.name;
        item.error = '';
        if (info.secid) item.secid = info.secid;
      } catch (e) {
        if (e instanceof NetError) {
          item.error = e.message;
        } else {
          item.error = e.message;
        }
      }
    }
  }

  const quotes = Object.assign({}, state.quotes);
  const okCount = { n: 0 };
  const detectErr = state.items.find(i => i.error && i.error.length);
  let lastError = detectErr ? detectErr.error : '';

  /* 2. 场内实时行情：自选 + 待升级标的，一次批量请求 */
  const rtItems = state.items.filter(i => i.kind === 'rt');
  const upgradeMap = {}; /* secid -> item，用于把误判成净值型的场内品种自动升级 */
  state.items.forEach(item => {
    if (item.kind !== 'nav' || !preferRealtime(item.code) || item.noUpgrade === true) return;
    if (quotes[item.code] && quotes[item.code].kind === 'rt') return;
    upgradeMap[secidCandidates(item.code)[0]] = item;
  });

  const secids = rtItems.map(i => i.secid || secidCandidates(i.code)[0])
    .concat(Object.keys(upgradeMap));
  if (secids.length) {
    try {
      const rows = await fetchQuotes(secids);
      const bySecid = {};
      rows.forEach(r => {
        if (r.f13 === undefined) return;
        bySecid[`${r.f13}.${r.f12}`] = r;
      });

      const applyRow = (item, sid) => {
        let row = bySecid[sid];
        if (!row) row = pickRow(rows, item.code, sid);
        if (!row || typeof row.f2 !== 'number') return false;
        const prev = quotes[item.code] || {};
        quotes[item.code] = {
          kind: 'rt',
          name: row.f14 || item.name || item.code,
          price: row.f2,
          pct: typeof row.f3 === 'number' ? row.f3 : null,
          diff: typeof row.f4 === 'number' ? row.f4 : null,
          ts: row.f124 ? row.f124 * 1000 : Date.now(),
          hist: pushHist(prev, row.f2),
          error: ''
        };
        item.name = quotes[item.code].name;
        item.kind = 'rt';
        item.secid = sid;
        item.error = '';
        okCount.n++;
        return true;
      };

      rtItems.forEach(item => applyRow(item, item.secid || secidCandidates(item.code)[0]));

      Object.entries(upgradeMap).forEach(([sid, item]) => {
        if (!applyRow(item, sid)) {
          /* 连续两轮都拿不到场内行情，就当它是纯场外基金，不再尝试 */
          item.upgradeMiss = (item.upgradeMiss || 0) + 1;
          if (item.upgradeMiss >= 2) item.noUpgrade = true;
        } else {
          delete item.upgradeMiss;
          delete item.noUpgrade;
        }
      });
    } catch (e) {
      lastError = e.message;
    }
  }

  /* 3. 场外：最新披露净值（净值一天一更，5 分钟内不重复请求） */
  const navItems = state.items.filter(i => i.kind === 'nav');
  const needNav = navItems.some(i => {
    const q = quotes[i.code];
    return !q || typeof q.price !== 'number';
  });
  const navStale = Date.now() - (meta.navFetchedAt || 0) > NAV_TTL;
  if (navItems.length && (needNav || navStale)) {
    try {
      const rows = await fetchNavs(navItems.map(i => i.code));
      const byCode = {};
      rows.forEach(r => { byCode[r.code] = r; });
      navItems.forEach(item => {
        const r = byCode[item.code];
        if (!r) return;
        const prev = quotes[item.code] || {};
        const navNum = parseFloat(r.nav);
        quotes[item.code] = {
          kind: 'nav',
          name: r.name || item.name || item.code,
          price: navNum,
          pct: parseFloat(r.pct),
          diff: null,
          date: r.date,
          ts: Date.now(),
          hist: pushHist(prev, navNum),
          error: ''
        };
        item.name = quotes[item.code].name;
        item.error = '';
        okCount.n++;
      });
      meta.navFetchedAt = Date.now();
    } catch (e) {
      lastError = e.message;
    }
  }

  /* 4. 指数条（失败时沿用上次的快照） */
  const cached = await chrome.storage.local.get('indices');
  let indices = Array.isArray(cached.indices) ? cached.indices : [];
  try {
    const rows = await fetchQuotes(INDICES.map(i => i.secid));
    indices = INDICES.map(ix => {
      const row = rows.find(r => `${r.f13}.${r.f12}` === ix.secid) ||
        rows.find(r => r.f12 === ix.secid.split('.')[1] && typeof r.f2 === 'number');
      if (!row || typeof row.f2 !== 'number') {
        const keep = indices.find(o => o.label === ix.label);
        return keep || { label: ix.label, price: null, pct: null };
      }
      return { label: ix.label, price: row.f2, pct: row.f3 };
    });
  } catch (e) { /* 指数失败沿用上次数据 */ }

  /* 5. 落地 + 角标 + 提醒 */
  const validCount = state.items.filter(i => {
    const q = quotes[i.code];
    return q && typeof q.price === 'number';
  }).length;

  const newMeta = {
    lastUpdate: Date.now(),
    okCount: validCount,
    total: state.items.length,
    error: lastError,
    trading: isTradingTime(),
    navFetchedAt: meta.navFetchedAt || 0
  };

  await chrome.storage.local.set({ items: state.items, quotes, meta: newMeta, indices });
  await updateBadge(quotes, state.items);
  await maybeNotify(state, quotes);
  return { quotes, items: state.items, meta: newMeta, indices };
}

/* 单只手动刷新（行内的 ↻ 按钮） */
async function refreshOne(code) {
  const state = await readState();
  const item = state.items.find(i => i.code === code);
  if (!item) throw new Error('自选里没有这个代码');

  /* 还没识别出类型的，现场识别一次；识别不出来也别阻断，下面按双源轮询 */
  if (!item.kind || item.kind === 'auto') {
    try {
      const info = await detectItem(code);
      item.kind = info.kind;
      item.name = info.name || code;
      if (info.secid) item.secid = info.secid;
      item.error = '';
      await chrome.storage.local.set({ items: state.items });
    } catch (e) { /* 留待下面兜 */ }
  }

  const quotes = Object.assign({}, state.quotes);
  const ts = Date.now();
  let quote = null;
  let lastErr = '';

  const tryRt = async () => {
    const sid = item.secid || secidCandidates(item.code)[0];
    const rows = await fetchQuotes([sid]);
    const row = pickRow(rows, item.code, sid);
    if (!row || typeof row.f2 !== 'number') throw new Error('这只暂时没有场内行情');
    const prev = quotes[item.code] || {};
    quote = {
      kind: 'rt',
      name: row.f14 || item.name || item.code,
      price: row.f2,
      pct: typeof row.f3 === 'number' ? row.f3 : null,
      diff: typeof row.f4 === 'number' ? row.f4 : null,
      ts: row.f124 ? row.f124 * 1000 : ts,
      hist: pushHist(prev, row.f2),
      error: ''
    };
    item.secid = sid;
  };

  const tryNavOne = async () => {
    const rows = await fetchNavs([item.code]);
    const r = rows[0];
    if (!r) throw new Error('这只暂时没有净值数据');
    const prev = quotes[item.code] || {};
    const navNum = parseFloat(r.nav);
    if (!(navNum > 0)) throw new Error('净值还没披露');
    quote = {
      kind: 'nav',
      name: r.name || item.name || item.code,
      price: navNum,
      pct: parseFloat(r.pct),
      diff: null,
      date: r.date,
      ts,
      hist: pushHist(prev, navNum),
      error: ''
    };
  };

  /* 先走原类型，不通再换另一路（场内被限流时还能退回净值） */
  const paths = item.kind === 'rt' ? [tryRt, tryNavOne] : [tryNavOne, tryRt];
  for (const fn of paths) {
    try {
      await fn();
      break;
    } catch (e) {
      lastErr = e.message || '接口暂时不可用';
    }
  }
  if (!quote) throw new Error(lastErr || '暂时拿不到行情，稍后再试');

  quotes[item.code] = quote;
  item.kind = quote.kind;
  item.name = quote.name;
  item.error = '';
  delete item.upgradeMiss;
  await chrome.storage.local.set({ items: state.items, quotes });
  await updateBadge(quotes, state.items);
  return { ok: true, quote, name: item.name };
}

function isTradingTime() {
  const d = new Date();
  const day = d.getDay();
  if (day === 0 || day === 6) return false;
  const m = d.getHours() * 60 + d.getMinutes();
  return (m >= 570 && m <= 690) || (m >= 780 && m <= 900);
}

async function updateBadge(quotes, items) {
  const pcts = items
    .map(i => (quotes[i.code] && typeof quotes[i.code].pct === 'number') ? quotes[i.code].pct : null)
    .filter(v => v !== null);
  if (!pcts.length) {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  const avg = pcts.reduce((a, b) => a + b, 0) / pcts.length;
  const text = (avg > 0 ? '+' : '') + avg.toFixed(2);
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({
    color: avg > 0.001 ? '#e5484d' : avg < -0.001 ? '#12a150' : '#8b8f98'
  });
}

async function maybeNotify(state, quotes) {
  const st = state.settings;
  if (!st.notify || !(st.threshold > 0)) return;
  const notified = (await chrome.storage.local.get('notified')).notified || {};
  let changed = false;
  for (const item of state.items) {
    const q = quotes[item.code];
    if (!q || typeof q.pct !== 'number' || q.pct === 0) continue;
    if (Math.abs(q.pct) < st.threshold) continue;
    if (Date.now() - (notified[item.code] || 0) < 30 * 60 * 1000) continue;
    const up = q.pct > 0;
    try {
      chrome.notifications.create('fund-' + item.code + '-' + Date.now(), {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: `${q.name} ${up ? '涨' : '跌'} ${Math.abs(q.pct).toFixed(2)}%`,
        message: `${q.kind === 'rt' ? '最新价 ' + q.price + ' · 场内实时' : '最新净值 ' + q.price + ' · 披露日 ' + (q.date || '-')}`,
        priority: 2
      });
    } catch (e) { /* 通知不可用时静默 */ }
    notified[item.code] = Date.now();
    changed = true;
  }
  if (changed) await chrome.storage.local.set({ notified });
}

/* ---------------- 定时器 ---------------- */

async function ensureAlarm(intervalSec) {
  await chrome.alarms.clear('tick');
  chrome.alarms.create('tick', {
    periodInMinutes: Math.max(0.5, Math.min(intervalSec || 60, 3600) / 60),
    delayInMinutes: 0.5
  });
}

/* ---------------- 生命周期 ---------------- */

async function bootstrap() {
  const s = await chrome.storage.local.get(['items', 'settings']);
  if (!Array.isArray(s.items)) {
    await chrome.storage.local.set({ items: DEFAULT_ITEMS.map(i => ({ ...i })) });
  }
  if (!s.settings) await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS } });
  const { settings } = await readState();
  await ensureAlarm(settings.interval);
  refresh();
}

chrome.runtime.onInstalled.addListener(bootstrap);

chrome.runtime.onStartup.addListener(bootstrap);

chrome.alarms.onAlarm.addListener(a => {
  if (a.name === 'tick') refresh();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (!msg || !msg.type) return sendResponse({ ok: false, error: '未知消息' });

      if (msg.type === 'refresh') {
        const r = await refresh();
        return sendResponse({ ok: true, ...r });
      }

      if (msg.type === 'add') {
        const code = String(msg.code || '').trim();
        if (!/^\d{6}$/.test(code)) {
          return sendResponse({ ok: false, error: '请输入 6 位数字代码' });
        }
        const state = await readState();
        if (state.items.some(i => i.code === code)) {
          return sendResponse({ ok: false, error: '这个代码已经在自选里了' });
        }
        /* 识别失败（接口限流/断网）也要先把自选存下来，行情等下次刷新再补 */
        let info = null;
        try {
          info = await detectItem(code);
        } catch (e) {
          info = null;
        }
        const item = {
          code,
          kind: info ? info.kind : 'auto',
          name: info && info.name ? info.name : code
        };
        if (info && info.secid) item.secid = info.secid;
        if (!info) item.error = '行情暂不可用，自动重试中';
        const cost = parseFloat(msg.cost);
        const shares = parseFloat(msg.shares);
        if (cost > 0 && shares > 0) {
          item.cost = cost;
          item.shares = shares;
        }
        state.items.push(item);
        await chrome.storage.local.set({ items: state.items });
        await refresh();
        return sendResponse({
          ok: true,
          name: item.name,
          kind: item.kind,
          pending: !info,
          error: item.error || ''
        });
      }

      if (msg.type === 'refreshItem') {
        const r = await refreshOne(msg.code);
        return sendResponse(r);
      }

      if (msg.type === 'updateHolding') {
        const state = await readState();
        const item = state.items.find(i => i.code === msg.code);
        if (!item) return sendResponse({ ok: false, error: '自选里没有这个代码' });
        const cost = parseFloat(msg.cost);
        const shares = parseFloat(msg.shares);
        if (cost > 0 && shares > 0) {
          item.cost = cost;
          item.shares = shares;
        } else {
          delete item.cost;
          delete item.shares;
        }
        /* 行业：用户手填的优先，留空则回到自动识别 */
        if (msg.sector !== undefined) {
          const sector = String(msg.sector || '').trim();
          if (sector) item.sector = sector;
          else delete item.sector;
        }
        await chrome.storage.local.set({ items: state.items });
        return sendResponse({ ok: true, cost: item.cost || 0, shares: item.shares || 0, sector: item.sector || '' });
      }

      if (msg.type === 'remove') {
        const state = await readState();
        state.items = state.items.filter(i => i.code !== msg.code);
        const quotes = state.quotes;
        delete quotes[msg.code];
        await chrome.storage.local.set({ items: state.items, quotes });
        await updateBadge(quotes, state.items);
        return sendResponse({ ok: true });
      }

      if (msg.type === 'clear') {
        await chrome.storage.local.set({ items: [], quotes: {} });
        await updateBadge({}, []);
        return sendResponse({ ok: true });
      }

      if (msg.type === 'importData') {
        const incoming = Array.isArray(msg.items) ? msg.items : [];
        const parsed = incoming.map(i => {
          const code = String((i && i.code) || '').trim();
          if (!/^\d{6}$/.test(code)) return null;
          const cost = parseFloat(i.cost);
          const shares = parseFloat(i.shares);
          return {
            code,
            name: String(i.name || '').trim(),
            kind: i.kind === 'rt' || i.kind === 'nav' ? i.kind : 'auto',
            sector: String(i.sector || '').trim().slice(0, 12),
            secid: typeof i.secid === 'string' ? i.secid : '',
            cost: cost > 0 ? cost : 0,
            shares: shares > 0 ? shares : 0
          };
        }).filter(Boolean);
        if (!parsed.length) {
          return sendResponse({ ok: false, error: '文件里没有可用的 6 位代码' });
        }

        const state = await readState();
        const replace = msg.replace === true;
        const quotes = Object.assign({}, state.quotes);
        if (replace) {
          state.items = [];
          Object.keys(quotes).forEach(k => { delete quotes[k]; });
        }

        let added = 0, updated = 0;
        for (const v of parsed) {
          const exists = state.items.find(i => i.code === v.code);
          if (exists) {
            let touched = false;
            if (v.cost > 0 && v.shares > 0) {
              exists.cost = v.cost;
              exists.shares = v.shares;
              touched = true;
            }
            if (v.sector && !exists.sector) {
              exists.sector = v.sector;
              touched = true;
            }
            if (v.name && (!exists.name || exists.name === exists.code)) {
              exists.name = v.name;
              touched = true;
            }
            if (v.kind !== 'auto' && (!exists.kind || exists.kind === 'auto')) {
              exists.kind = v.kind;
              if (v.kind === 'rt' && v.secid) exists.secid = v.secid;
              touched = true;
            }
            if (touched) updated++;
          } else {
            const item = { code: v.code, kind: v.kind, name: v.name || v.code };
            if (v.kind === 'rt' && v.secid) item.secid = v.secid;
            if (v.sector) item.sector = v.sector;
            if (v.cost > 0 && v.shares > 0) {
              item.cost = v.cost;
              item.shares = v.shares;
            }
            state.items.push(item);
            added++;
          }
        }

        const patch = { items: state.items, quotes };
        if (msg.settings && typeof msg.settings === 'object') {
          patch.settings = Object.assign({}, state.settings, msg.settings);
        }
        await chrome.storage.local.set(patch);
        if (patch.settings) await ensureAlarm(patch.settings.interval);
        await refresh();
        return sendResponse({ ok: true, added, updated, total: state.items.length });
      }

      if (msg.type === 'saveSettings') {
        const state = await readState();
        const next = Object.assign({}, state.settings, msg.settings || {});
        await chrome.storage.local.set({ settings: next });
        await ensureAlarm(next.interval);
        await refresh();
        return sendResponse({ ok: true, settings: next });
      }

      return sendResponse({ ok: false, error: '未知操作' });
    } catch (e) {
      sendResponse({ ok: false, error: e && e.message ? e.message : String(e) });
    }
  })();
  return true;
});
