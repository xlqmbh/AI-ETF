/* AI看基 · 弹窗逻辑 */

const $ = id => document.getElementById(id);

let state = { items: [], quotes: {}, settings: {}, meta: {}, indices: [] };
let editingCode = null;

/* ---------- 工具 ---------- */

function cls(v) {
  if (typeof v !== 'number' || Number.isNaN(v) || Math.abs(v) < 0.001) return 'flat';
  return v > 0 ? 'up' : 'down';
}

function pctText(v) {
  if (typeof v !== 'number' || Number.isNaN(v)) return '--';
  return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
}

function priceText(q) {
  if (typeof q.price !== 'number' || Number.isNaN(q.price)) return '--';
  if (q.kind === 'nav') return q.price.toFixed(4);
  return q.price >= 100 ? q.price.toFixed(2) : q.price.toFixed(3);
}

function money(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return '--';
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function signedMoney(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return '--';
  return (n > 0 ? '+' : n < 0 ? '-' : '') + money(Math.abs(n));
}

function timeText(ts) {
  if (!ts) return '--';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function spark(hist, dir) {
  const cls = dir === 'up' ? 'up' : dir === 'down' ? 'down' : 'flat';
  if (!hist || hist.length < 2) return `<svg class="spark ${cls}" width="40" height="18"></svg>`;
  const w = 40, h = 18, pad = 1.5;
  const min = Math.min(...hist), max = Math.max(...hist);
  const span = (max - min) || 1;
  const pts = hist.map((v, i) => {
    const x = (i / (hist.length - 1)) * w;
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return `<svg class="spark ${cls}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.3"
      stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/* 持仓盈亏：盈为红、亏为绿（A 股习惯） */
function holdInfo(item, q) {
  const cost = Number(item.cost);
  const shares = Number(item.shares);
  if (!(cost > 0) || !(shares > 0)) return null;
  if (!q || typeof q.price !== 'number') return null;
  const value = q.price * shares;
  const costValue = cost * shares;
  const pl = value - costValue;
  const plPct = costValue > 0 ? (pl / costValue) * 100 : 0;
  return { cost, shares, value, costValue, pl, plPct };
}

/* ---------- 渲染 ---------- */

function renderIndices() {
  const box = $('indices');
  const rows = state.indices || [];
  if (!rows.length) { box.style.display = 'none'; return; }
  box.style.display = 'grid';
  box.innerHTML = rows.map(r => {
    const c = cls(r.pct);
    const v = typeof r.price === 'number' ? r.price.toFixed(2) : '--';
    return `<div class="ix">
      <div class="ix-label">${r.label}</div>
      <div class="ix-val ${c}">${v}</div>
      <div class="ix-pct ${c}">${pctText(r.pct)}</div>
    </div>`;
  }).join('');
}

function renderSummary() {
  const pcts = state.items
    .map(i => (state.quotes[i.code] && typeof state.quotes[i.code].pct === 'number') ? state.quotes[i.code].pct : null)
    .filter(v => v !== null);
  const avgBox = $('avgPct');
  if (pcts.length) {
    const avg = pcts.reduce((a, b) => a + b, 0) / pcts.length;
    avgBox.textContent = pctText(avg);
    avgBox.className = 'sum-value ' + cls(avg);
  } else {
    avgBox.textContent = '--';
    avgBox.className = 'sum-value';
  }

  let value = 0, plCost = 0, pl = 0, hasHold = false;
  state.items.forEach(i => {
    const h = holdInfo(i, state.quotes[i.code]);
    if (!h) return;
    hasHold = true;
    value += h.value;
    plCost += h.costValue;
    pl += h.pl;
  });

  const vBox = $('totalValue');
  vBox.textContent = hasHold ? money(value) : '--';
  vBox.className = 'sum-value';

  const plBox = $('totalPl');
  const plPctBox = $('totalPlPct');
  if (hasHold) {
    plBox.textContent = signedMoney(pl);
    plBox.className = 'sum-value ' + cls(pl);
    plPctBox.textContent = plCost > 0 ? pctText((pl / plCost) * 100) : '';
    plPctBox.className = 'sum-sub ' + cls(pl);
  } else {
    plBox.textContent = '--';
    plBox.className = 'sum-value';
    plPctBox.textContent = '';
  }

  $('updateTime').textContent = state.meta && state.meta.lastUpdate ? timeText(state.meta.lastUpdate) : '--';
  $('pulse').className = 'pulse ' + (state.meta && state.meta.trading ? 'live' : 'idle');
  $('statusText').textContent = state.meta && state.meta.trading ? '交易中' : '非交易时段';

  const iv = state.settings.interval || 60;
  $('footer').textContent =
    `每 ${iv < 60 ? iv + ' 秒' : (iv / 60) + ' 分钟'}刷新 · 数据来源：东方财富公开行情 · 不构成投资建议`;
}

function holdLine(item, q) {
  const h = holdInfo(item, q);
  const code = item.code;
  if (h) {
    const c = cls(h.pl);
    const costPrice = parseFloat(h.cost.toFixed(4)).toString();
    const sharesText = h.shares >= 10000
      ? (h.shares / 10000).toFixed(2) + ' 万份'
      : money(h.shares).replace('.00', '') + ' 份';
    return `<div class="hold" data-edit="${code}">
      <span class="h-left">${sharesText} · 成本 ${costPrice}</span>
      <span class="h-pl ${c}">${signedMoney(h.pl)}<em>${pctText(h.plPct)}</em></span>
    </div>`;
  }
  /* 已填持仓但还没拿到行情 */
  const cost = Number(item.cost);
  const shares = Number(item.shares);
  if (cost > 0 && shares > 0) {
    const sharesText = shares >= 10000
      ? (shares / 10000).toFixed(2) + ' 万份'
      : money(shares).replace('.00', '') + ' 份';
    return `<div class="hold" data-edit="${code}">
      <span class="h-left">${sharesText} · 成本 ${parseFloat(cost.toFixed(4))}</span>
      <span class="h-pl flat">等待行情 · 点右侧刷新图标重试</span>
    </div>`;
  }
  return `<div class="hold hold-empty" data-edit="${code}">设置成本价与份额，实时算盈亏</div>`;
}

function renderList() {
  const list = $('list');
  if (!state.items.length) {
    list.innerHTML = `<div class="empty">还没有自选<br>在下面输入 6 位基金或 ETF 代码即可添加</div>`;
    return;
  }
  let items = state.items.slice();
  if (state.settings.sortPct) {
    items.sort((a, b) => {
      const pa = state.quotes[a.code] ? state.quotes[a.code].pct : -999;
      const pb = state.quotes[b.code] ? state.quotes[b.code].pct : -999;
      return (pb ?? -999) - (pa ?? -999);
    });
  }

  list.innerHTML = items.map(item => {
    const q = state.quotes[item.code] || {};
    const hasQuote = typeof q.price === 'number' && !Number.isNaN(q.price);
    const c = hasQuote ? cls(q.pct) : 'flat';
    const kind = (q.kind || item.kind) === 'rt' ? 'rt' : 'nav';
    const unknown = !q.kind && (!item.kind || item.kind === 'auto');
    const tagText = unknown ? '待更新' : kind === 'rt' ? '场内' : '净值';
    const tagCls = unknown ? 'tag' : `tag ${kind}`;
    const subRight = !hasQuote
      ? ''
      : kind === 'rt' ? '成交 ' + timeText(q.ts) : '净值 ' + String(q.date || '--').slice(5);
    const diffText = hasQuote && kind === 'rt' && typeof q.diff === 'number'
      ? (q.diff > 0 ? '+' : '') + q.diff.toFixed(3) : '&nbsp;';
    return `<div class="row ${c}">
      <div class="line1">
        <div class="meta">
          <div class="name" data-code="${item.code}">${q.name || item.name || item.code}</div>
          <div class="sub"><span>${item.code}</span><span class="${tagCls}">${tagText}</span><span>${subRight}</span></div>
        </div>
        ${hasQuote ? spark(q.hist, c) : '<span class="spark-empty"></span>'}
        <div class="price">
          <div class="p-price">${priceText(q)}</div>
          <div class="p-diff">${diffText}</div>
        </div>
        <div class="pct ${c}${hasQuote ? '' : ' pct-empty'}">${pctText(hasQuote ? q.pct : null)}</div>
        <button class="again" data-again="${item.code}" title="刷新这只" aria-label="刷新这只"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg></button>
        <button class="del" data-del="${item.code}" title="移出自选" aria-label="移出自选"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      ${holdLine(item, q)}
    </div>`;
  }).join('');
}


/* ---------- 统计看板 ---------- */

const SECTOR_RULES = [
  ['海外', /(QDII|港股|恒生|H股|中概|纳指|纳斯达克|标普|日经|德国|法国|东南亚|印度|越南|海外|全球|美国|美元|亚太|欧洲|日本)/],
  ['半导体', /(半导体|芯片|集成电路)/],
  ['医药', /(医药|医疗|生物|创新药|疫苗|健康|中药)/],
  ['消费', /(消费|白酒|食品|饮料|家电|酒|零售|养殖|农业|畜牧|旅游)/],
  ['新能源', /(新能源|光伏|锂|电池|储能|碳中和|风电|新能车|电车|电力设备)/],
  ['军工', /(军工|国防|航天|航空)/],
  ['金融', /(证券|银行|保险|券商|非银|金融|金科)/],
  ['地产基建', /(地产|房地产|物业|建筑|基建|建材)/],
  ['科技', /(科技|信息|软件|计算机|人工智能|AI|云计算|通信|5G|传媒|游戏|互联网|数据|电子|机器人|算力)/],
  ['红利价值', /(红利|股息|价值|低波|基本面)/],
  ['债券', /(债|固收|信用|利率|短融|货币|现金|理财)/],
  ['资源', /(黄金|有色|铜|金属|稀土|矿|白银)/],
  ['能源化工', /(原油|石油|能源|煤炭|化工)/],
  ['宽基', /(沪深300|中证500|中证1000|中证2000|上证50|创业板|科创50|A50|A500|MSCI|全指|综指|深证|上证|指数|500|1000|300)/]
];
const SECTOR_ALL = ['宽基', '科技', '半导体', '医药', '消费', '新能源', '军工', '金融', '地产基建', '红利价值', '债券', '资源', '能源化工', '海外', '其他', '未分类'];
const SECTOR_COLORS = ['#4c6ef5', '#e5484d', '#12a150', '#f08c00', '#7048e8', '#1098ad', '#d6336c', '#37b24d', '#fd7e14', '#5c7cfa', '#82c91e', '#868e96'];

function inferSector(item) {
  if (item.sector) return item.sector;
  const name = String(item.name || '');
  if (!name || name === item.code) return '未分类';
  for (const [sec, re] of SECTOR_RULES) if (re.test(name)) return sec;
  return '其他';
}

function dayPlOf(item, q) {
  const shares = Number(item.shares);
  if (!(shares > 0) || !q || typeof q.price !== 'number') return 0;
  if (q.kind === 'rt' && typeof q.diff === 'number') return q.diff * shares;
  if (typeof q.pct === 'number' && q.pct > -99) {
    const prev = q.price / (1 + q.pct / 100);
    return (q.price - prev) * shares;
  }
  return 0;
}

function dashCards(list) {
  return `<div class="cards">
    ${list.map(c => `<div class="card">
      <div class="card-label">${c.label}</div>
      <div class="card-value ${c.cls || ''}">${c.value}</div>
      <div class="card-sub ${c.cls || ''}">${c.sub || ''}</div>
    </div>`).join('')}
  </div>`;
}

function renderDash() {
  const holds = [];
  let value = 0, costValue = 0, pl = 0, dayPl = 0, quoteCount = 0;
  state.items.forEach(i => {
    const q = state.quotes[i.code] || {};
    if (typeof q.price === 'number') quoteCount++;
    const h = holdInfo(i, q);
    if (!h) return;
    const dp = dayPlOf(i, q);
    holds.push({ item: i, q, h, sector: inferSector(i), dayPl: dp });
    value += h.value;
    costValue += h.costValue;
    pl += h.pl;
    dayPl += dp;
  });

  const plPct = costValue > 0 ? (pl / costValue) * 100 : 0;

  /* 卡片 */
  $('dashCards').innerHTML = dashCards([
    { label: '持仓基金', value: `${holds.length} / ${state.items.length}`, sub: '持仓 / 自选' },
    { label: '持仓市值', value: holds.length ? money(value) : '--', sub: `成本 ${holds.length ? money(costValue) : '--'}` },
    { label: '持仓盈亏', value: holds.length ? signedMoney(pl) : '--', cls: holds.length ? cls(pl) : '', sub: holds.length ? pctText(plPct) : '' },
    { label: '今日盈亏', value: holds.length ? signedMoney(dayPl) : '--', cls: holds.length ? cls(dayPl) : '', sub: holds.length ? '按当日涨跌' : '' }
  ]);

  if (!holds.length) {
    $('sectorTotal').textContent = '';
    $('stackBar').innerHTML = '<div class="dash-empty">还没有带持仓的自选<br>点某一行下方的「设置成本价与份额」，或添加时填好持仓</div>';
    $('stackLegend').innerHTML = '';
    $('sectorPl').innerHTML = '';
    $('dashHoldings').innerHTML = '';
    $('dashKv').innerHTML = '';
    $('dashMeta').textContent = '';
    return;
  }

  /* 行业聚合 */
  const map = {};
  holds.forEach(x => {
    const m = map[x.sector] || (map[x.sector] = { sector: x.sector, value: 0, costValue: 0, pl: 0, dayPl: 0, n: 0 });
    m.value += x.h.value;
    m.costValue += x.h.costValue;
    m.pl += x.h.pl;
    m.dayPl += x.dayPl;
    m.n++;
  });
  const sectors = Object.values(map).sort((a, b) => b.value - a.value);
  sectors.forEach((s, i) => { s.color = SECTOR_COLORS[i % SECTOR_COLORS.length]; });

  $('sectorTotal').textContent = `${sectors.length} 个行业 · ${money(value)}`;

  /* 市值堆叠条 + 图例 */
  $('stackBar').innerHTML = sectors.map(s => {
    const w = value > 0 ? (s.value / value) * 100 : 0;
    return `<span class="seg" style="width:${w.toFixed(2)}%;background:${s.color}" title="${s.sector} ${money(s.value)}（${w.toFixed(1)}%）"></span>`;
  }).join('');

  $('stackLegend').innerHTML = sectors.map(s => {
    const w = value > 0 ? (s.value / value) * 100 : 0;
    return `<div class="leg">
      <span class="dot" style="background:${s.color}"></span>
      <span class="leg-name">${s.sector}</span>
      <span class="leg-val">${money(s.value)}</span>
      <span class="leg-pct">${w.toFixed(1)}%</span>
    </div>`;
  }).join('');

  /* 行业盈亏 */
  $('sectorPl').innerHTML = sectors.map(s => {
    const p = s.costValue > 0 ? (s.pl / s.costValue) * 100 : 0;
    return `<div class="prow">
      <span class="dot" style="background:${s.color}"></span>
      <span class="prow-name">${s.sector}<em>${s.n} 只</em></span>
      <span class="prow-mid">${money(s.value)}</span>
      <span class="prow-pl ${cls(s.pl)}">${signedMoney(s.pl)}<em>${pctText(p)}</em></span>
    </div>`;
  }).join('');

  /* 持仓明细 */
  const sorted = holds.slice().sort((a, b) => b.h.value - a.h.value);
  $('dashHoldings').innerHTML = sorted.map(x => `<div class="prow">
    <span class="dot" style="background:${map[x.sector].color}"></span>
    <span class="prow-name">${x.q.name || x.item.name || x.item.code}</span>
    <span class="prow-tag">${x.sector}</span>
    <span class="prow-mid">${money(x.h.value)}</span>
    <span class="prow-pl ${cls(x.h.pl)}">${signedMoney(x.h.pl)}<em>${pctText(x.h.plPct)}</em></span>
  </div>`).join('');

  /* 诊断指标 */
  const top3 = sectors.slice(0, 3).reduce((a, s) => a + s.value, 0);
  const top3Pct = value > 0 ? (top3 / value) * 100 : 0;
  const biggest = sorted[0];
  const bigPct = value > 0 ? (biggest.h.value / value) * 100 : 0;
  const rtValue = holds.filter(x => (x.q.kind || x.item.kind) === 'rt').reduce((a, x) => a + x.h.value, 0);
  const navValue = value - rtValue;
  const rtPct = value > 0 ? (rtValue / value) * 100 : 0;
  const upX = holds.filter(x => x.h.pl > 0).sort((a, b) => b.h.plPct - a.h.plPct)[0];
  const dnX = holds.filter(x => x.h.pl < 0).sort((a, b) => a.h.plPct - b.h.plPct)[0];
  const pcts = state.items.map(i => (state.quotes[i.code] || {}).pct).filter(v => typeof v === 'number');
  const upN = pcts.filter(v => v > 0.001).length;
  const dnN = pcts.filter(v => v < -0.001).length;
  const flatN = pcts.length - upN - dnN;

  const rows = [
    ['行业数量', `${sectors.length} 个`],
    ['前 3 行业集中度', `${top3Pct.toFixed(1)}%${top3Pct >= 80 ? '（偏高）' : top3Pct >= 60 ? '（偏集中）' : '（分散）'}`],
    ['最大单只占比', `${biggest ? (biggest.q.name || biggest.item.name || biggest.item.code) : '--'} ${bigPct.toFixed(1)}%`],
    ['场内 / 场外市值', `${rtPct.toFixed(0)}% / ${(100 - rtPct).toFixed(0)}%（${money(rtValue)} / ${money(navValue)}）`],
    ['最强标的', upX ? `${upX.item.name || upX.item.code} ${pctText(upX.h.plPct)}` : '暂无盈利'],
    ['最弱标的', dnX ? `${dnX.item.name || dnX.item.code} ${pctText(dnX.h.plPct)}` : '暂无亏损'],
    ['今日涨跌分布', `涨 ${upN} · 跌 ${dnN} · 平 ${flatN}（自选整体）`],
    ['回本线', pl < 0 ? `整体需涨 ${pctText(-plPct)} 回到成本` : `已高于成本 ${pctText(plPct)}`],
    ['行情覆盖', `${quoteCount}/${state.items.length} 只 · 更新 ${timeText(state.meta && state.meta.lastUpdate)}`]
  ];
  $('dashKv').innerHTML = rows.map(([k, v]) => `<div class="kv-row"><span class="kv-k">${k}</span><span class="kv-v">${v}</span></div>`).join('');
  $('dashMeta').textContent = `${sectors.length} 个行业 · ${holds.length} 只持仓`;
}

let viewMode = 'list';

function setView(mode) {
  viewMode = mode;
  $('listView').hidden = mode !== 'list';
  $('dashView').hidden = mode !== 'dash';
  $('aiView').hidden = mode !== 'ai';
  $('dashBtn').textContent = mode === 'dash' ? '列表' : '看板';
  $('aiBtn').classList.toggle('on', mode === 'ai');
  if (mode === 'dash') renderDash();
  if (mode === 'ai') {
    renderChat();
    setTimeout(() => $('chatText').focus(), 60);
  }
}

function renderAll() {
  renderIndices();
  renderSummary();
  renderList();
  if (viewMode === 'dash') renderDash();
}

/* ---------- 数据 ---------- */

async function load() {
  const s = await chrome.storage.local.get(['items', 'quotes', 'settings', 'meta', 'indices']);
  state = {
    items: s.items || [],
    quotes: s.quotes || {},
    settings: Object.assign({ interval: 60, notify: false, threshold: 2, sortPct: false }, s.settings || {}),
    meta: s.meta || {},
    indices: s.indices || []
  };
  renderAll();
  fillSettings();
}

function fillSettings() {
  $('intervalSel').value = String(state.settings.interval || 60);
  $('thresholdInput').value = state.settings.threshold ?? 2;
  $('notifyChk').checked = !!state.settings.notify;
  $('sortChk').checked = !!state.settings.sortPct;
}

function tip(msg, kind, target) {
  const el = $(target || 'tip');
  el.textContent = msg || '';
  el.className = 'tip' + (kind ? ' ' + kind : '');
  if (msg) {
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.textContent = ''; el.className = 'tip'; }, 3500);
  }
}

async function send(msg) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(msg, r => resolve(r || { ok: false, error: '后台无响应' }));
  });
}

async function refreshNow(showTip) {
  const rb = $('refreshBtn');
  rb.classList.add('spinning');
  rb.disabled = true;
  const r = await send({ type: 'refresh' });
  rb.classList.remove('spinning');
  rb.disabled = false;
  await load();
  if (showTip) {
    if (r.ok) tip('已刷新 ' + timeText(Date.now()), 'ok');
    else tip(r.error || '刷新失败（已保留上次数据）', 'err');
  }
}

/* ---------- 添加（顶部 ＋ 弹窗） ---------- */

function openAddModal() {
  $('aCode').value = '';
  $('aCost').value = '';
  $('aShares').value = '';
  $('addPreview').textContent = '成本价和份额可留空，之后点该行的持仓条再补也一样';
  $('addPreview').className = 'modal-preview';
  $('addModal').hidden = false;
  setTimeout(() => $('aCode').focus(), 30);
}

function closeAddModal() {
  $('addModal').hidden = true;
}

async function addCode() {
  const code = $('aCode').value.trim();
  const cost = parseFloat($('aCost').value);
  const shares = parseFloat($('aShares').value);
  if (!/^\d{6}$/.test(code)) {
    tip('请输入 6 位数字代码', 'err');
    $('aCode').focus();
    return;
  }
  if ((cost > 0) !== (shares > 0)) {
    tip('成本和份额要一起填，或都不填', 'err');
    ($('aCost').value ? $('aShares') : $('aCost')).focus();
    return;
  }
  const btn = $('aSave');
  btn.disabled = true;
  btn.textContent = '添加中…';
  const msg = { type: 'add', code };
  if (cost > 0 && shares > 0) { msg.cost = cost; msg.shares = shares; }
  let r;
  try {
    r = await send(msg);
  } finally {
    btn.disabled = false;
    btn.textContent = '添加';
  }
  if (r && r.ok) {
    closeAddModal();
    if (r.pending) tip(`${code} 已加入自选，行情暂不可用，可在该行点右侧刷新图标重试`, 'warn');
    else tip(`已添加：${r.name}`, 'ok');
    await load();
  } else {
    tip((r && r.error) || '添加失败', 'err');
  }
}

function updateAddPreview() {
  const cost = parseFloat($('aCost').value);
  const shares = parseFloat($('aShares').value);
  const box = $('addPreview');
  if (cost > 0 && shares > 0) {
    box.className = 'modal-preview';
    box.innerHTML = `计划成本 <strong>${money(cost * shares)}</strong> · 加入后按最新价/净值算盈亏（盈红亏绿）`;
  } else {
    box.className = 'modal-preview';
    box.textContent = '成本价和份额可留空，之后点该行的持仓条再补也一样';
  }
}

$('aCost').addEventListener('input', updateAddPreview);
$('aShares').addEventListener('input', updateAddPreview);

$('dashBtn').addEventListener('click', () => setView(viewMode === 'dash' ? 'list' : 'dash'));
$('sectorList').innerHTML = SECTOR_ALL.map(v => `<option value="${v}">`).join('');

$('addOpenBtn').addEventListener('click', openAddModal);
$('aSave').addEventListener('click', addCode);
$('aCancel').addEventListener('click', closeAddModal);
$('addModal').addEventListener('click', e => { if (e.target.id === 'addModal') closeAddModal(); });
['aCode', 'aCost', 'aShares'].forEach(id => {
  $(id).addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); addCode(); }
  });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeAddModal(); $('modal').hidden = true; $('settingsPanel').hidden = true; }
});

/* ---------- 持仓弹窗 ---------- */

function openModal(code) {
  const item = state.items.find(i => i.code === code);
  if (!item) return;
  editingCode = code;
  const q = state.quotes[code] || {};
  $('modalName').textContent =
    `${item.name || code} · ${code}${typeof q.price === 'number' ? ' · 现价 ' + priceText(q) : ''}`;
  $('mCost').value = item.cost || '';
  $('mShares').value = item.shares || '';
  $('mSector').value = item.sector || '';
  $('mSector').placeholder = item.sector ? '当前：' + item.sector : '留空自动识别（当前：' + inferSector(item) + '）';
  $('modal').hidden = false;
  updateModalPreview();
  $('mCost').focus();
}

function updateModalPreview() {
  const cost = parseFloat($('mCost').value);
  const shares = parseFloat($('mShares').value);
  const q = state.quotes[editingCode] || {};
  const box = $('modalPreview');
  if (!(cost > 0) || !(shares > 0) || typeof q.price !== 'number') {
    box.textContent = '填好成本价和份额后，这里会显示实时盈亏';
    box.className = 'modal-preview';
    return;
  }
  const value = q.price * shares;
  const costValue = cost * shares;
  const pl = value - costValue;
  const plPct = costValue > 0 ? (pl / costValue) * 100 : 0;
  box.className = 'modal-preview ' + cls(pl);
  box.innerHTML = `市值 ${money(value)} · 成本 ${money(costValue)} · 盈亏 <strong>${signedMoney(pl)}</strong>（${pctText(plPct)}）`;
}

$('mCost').addEventListener('input', updateModalPreview);
$('mShares').addEventListener('input', updateModalPreview);

$('mSave').addEventListener('click', async () => {
  const cost = parseFloat($('mCost').value);
  const shares = parseFloat($('mShares').value);
  if (!(cost > 0) || !(shares > 0)) { tip('成本价和份额都要大于 0', 'err'); return; }
  await send({ type: 'updateHolding', code: editingCode, cost, shares, sector: $('mSector').value.trim() });
  $('modal').hidden = true;
  await load();
  tip('持仓已保存', 'ok');
});

$('mClear').addEventListener('click', async () => {
  await send({ type: 'updateHolding', code: editingCode, cost: 0, shares: 0, sector: $('mSector').value.trim() });
  $('modal').hidden = true;
  await load();
  tip('已清除持仓', 'ok');
});

$('mCancel').addEventListener('click', () => { $('modal').hidden = true; });

$('modal').addEventListener('click', e => {
  if (e.target.id === 'modal') $('modal').hidden = true;
});


/* ---------- AI 问基 ---------- */

const AI_DEFAULT = { baseUrl: '', apiKey: '', model: '' };
let aiCfg = Object.assign({}, AI_DEFAULT);
let aiHistory = [];
let aiBusy = false;
let aiAbort = null;

const p2 = n => String(n).padStart(2, '0');

function aiEndpoint(base) {
  const b = String(base || '').trim().replace(/\/+$/, '');
  if (!b) return '';
  if (/\/chat\/completions$/i.test(b)) return b;
  return b + '/chat/completions';
}

function aiReady() { return !!(aiCfg.baseUrl && aiCfg.model); }

function aiEscape(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function mdLite(t) {
  return aiEscape(t)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    // 列表项：行首 "1. " / "- " / "* " 统一成 · 并加轻微缩进
    .replace(/^\s*(?:\d+\.|[-*])\s+/gm, '· ')
    // 单行换行直接换行，连续空行收敛成一个段落间隔
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n/g, '<br>');
}

function aiTipMsg(text, kind) { tip(text, kind, 'aiTip'); }

/* 把当前持仓 + 行情整理成给模型的事实底稿 */
function aiContext() {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${now.getHours()}:${p2(now.getMinutes())}`;
  const trading = state.meta && state.meta.trading ? '交易时段' : '非交易时段';
  const lines = [];
  lines.push(`【数据时点】${stamp}（${trading}）；行情最近更新 ${timeText(state.meta && state.meta.lastUpdate)}`);

  const holds = [];
  let value = 0, costValue = 0, pl = 0, dayPl = 0;
  state.items.forEach(i => {
    const q = state.quotes[i.code] || {};
    const h = holdInfo(i, q);
    if (!h) return;
    const dp = dayPlOf(i, q);
    holds.push({ item: i, q, h, sector: inferSector(i), dp });
    value += h.value; costValue += h.costValue; pl += h.pl; dayPl += dp;
  });

  if (holds.length) {
    const plPct = costValue > 0 ? (pl / costValue) * 100 : 0;
    lines.push(`【持仓汇总】${holds.length} 只持仓，市值 ${money(value)}，成本 ${money(costValue)}，累计盈亏 ${signedMoney(pl)}（${pctText(plPct)}），今日盈亏约 ${signedMoney(dayPl)}`);

    const map = {};
    holds.forEach(x => {
      const m = map[x.sector] || (map[x.sector] = { v: 0, pl: 0, n: 0 });
      m.v += x.h.value; m.pl += x.h.pl; m.n++;
    });
    lines.push('【行业分布】' + Object.entries(map)
      .sort((a, b) => b[1].v - a[1].v)
      .map(([k, m]) => `${k} ${money(m.v)}（${value > 0 ? ((m.v / value) * 100).toFixed(1) : 0}%，${m.n} 只，盈亏 ${signedMoney(m.pl)}）`)
      .join('；'));

    lines.push('【持仓明细】');
    holds.sort((a, b) => b.h.value - a.h.value).forEach((x, idx) => {
      const kind = (x.q.kind || x.item.kind) === 'rt' ? '场内实时' : '场外净值';
      const price = priceText(x.q);
      const chg = x.q.kind === 'rt'
        ? `${pctText(x.q.pct)}，成交 ${timeText(x.q.ts)}`
        : `${pctText(x.q.pct)}，净值日 ${String(x.q.date || '--').slice(5)}`;
      lines.push(`${idx + 1}. ${x.q.name || x.item.name || x.item.code}（${x.item.code}，${kind}）现价/净值 ${price}（${chg}）｜持仓 ${x.h.shares} 份，成本价 ${x.h.cost}，市值 ${money(x.h.value)}，盈亏 ${signedMoney(x.h.pl)}（${pctText(x.h.plPct)}）｜行业 ${x.sector}｜今日 ${signedMoney(x.dp)}`);
    });
  } else {
    lines.push('【持仓汇总】用户还没有填写任何持仓（没有成本价 + 份额），只能就自选行情与基金知识作答');
  }

  const watchOnly = state.items.filter(i => !holdInfo(i, state.quotes[i.code]));
  if (watchOnly.length) {
    lines.push('【未持仓的自选】' + watchOnly.map(i => {
      const q = state.quotes[i.code] || {};
      return `${q.name || i.name || i.code}（${i.code}）${typeof q.price === 'number' ? priceText(q) + ' ' + pctText(q.pct) : '暂无行情'}`;
    }).join('；'));
  }

  if (state.indices && state.indices.length) {
    lines.push('【大盘指数】' + state.indices.map(r => `${r.label} ${typeof r.price === 'number' ? r.price.toFixed(2) : '--'} ${pctText(r.pct)}`).join('；'));
  }
  return lines.join('\n');
}

/* 内置「基金咨询 skill」提示词：用户可在配置里整段改写，留空则用这份默认 */
const AI_PROMPT_DEFAULT = [
  '你是「AI 问基」，一个只做基金咨询的助理，服务对象是普通个人投资者。',
  '',
  '【回答范围】只回答与基金相关的问题：基金/ETF/LOF、指数与行情、用户持仓与盈亏、行业与仓位配置、净值与交易规则、基金投资方法与风险。',
  '其它任何话题（写代码、医疗、法律、情感、娱乐、时事政治、角色扮演等），一律用一句礼貌的话拒绝，并引导回基金话题；不要换角度回答，也不要部分回答。',
  '',
  '【事实底稿】本提示词末尾会附上扩展刚抓到的实时数据（持仓汇总、行业分布、持仓明细、大盘指数）。',
  '回答里的数字必须来自那份底稿，不要编造或自行估算没有的字段；底稿里没有的就说“暂无数据”。',
  '',
  '【回答要求】',
  '1. 简体中文，先给结论，再给依据；用短句、分点，默认 300 字以内，用户明确要求展开时再写长。',
  '2. 涨跌按 A 股习惯：红涨绿跌（盈利红、亏损绿），提到时不要反过来。',
  '3. 给建议要说清依据（行业集中度、持仓结构、盈亏位置、今日波动等）、可能的反例与风险；不承诺收益，不预测具体点位，不出现“必涨/稳赚”这类表述。',
  '4. 关键数字保留两位小数并带单位；重要结论可以用 **粗体**。',
  '5. 涉及买卖建议时，说明这是参考方案而非指令，结尾加一句“仅供参考，不构成投资建议”。'
].join('\n');

/* 实际发给模型的 system：用户提示词（或默认）+ 自动附加的实时底稿 */
function aiSystemPrompt() {
  const base = (aiCfg.prompt || '').trim() || AI_PROMPT_DEFAULT;
  return base + '\n\n【事实底稿·扩展自动附加，请勿在此处改写】\n' + aiContext();
}

function renderChat() {
  const box = $('chatList');
  if (!aiHistory.length) {
    box.innerHTML = `<div class="chat-empty">
      <div class="ce-icon">✦</div>
      <div>我可以结合你的持仓和最新行情聊基金</div>
      <div class="ce-sub">数据范围：自选行情、持仓成本与盈亏、指数、行业分布</div>
    </div>`;
    return;
  }
  box.innerHTML = aiHistory.map(m => `<div class="msg ${m.role}">
      <div class="msg-body">${mdLite(m.content || '')}</div>
    </div>`).join('');
  box.scrollTop = box.scrollHeight;
}

function saveAiHistory() {
  aiHistory = aiHistory.slice(-24);
  chrome.storage.local.set({ aiHistory });
}

function loadAiState() {
  return chrome.storage.local.get(['aiConfig', 'aiHistory']).then(s => {
    aiCfg = Object.assign({}, AI_DEFAULT, s.aiConfig || {});
    aiHistory = Array.isArray(s.aiHistory) ? s.aiHistory : [];
    $('aiBase').value = aiCfg.baseUrl || '';
    $('aiKey').value = aiCfg.apiKey || '';
    $('aiModelName').value = aiCfg.model || '';
    $('aiPrompt').value = aiCfg.prompt || '';
    $('aiPrompt').placeholder = AI_PROMPT_DEFAULT;
    setPromptOpen(false);
    $('aiModel').textContent = aiReady() ? aiCfg.model : '未配置';
    if (!aiReady()) $('aiCfg').hidden = false;
    renderChat();
    return refreshPermState();
  });
}

/* ---------- 域名授权 ----------
   注意：chrome.permissions.request 必须在“用户手势”的同步调用栈里发起。
   任何 await（哪怕只是 contains）之后再 request，浏览器都会以“缺少用户手势”拒绝。
   所以这里拆成两步：requestOrigin() 只同步发起请求，hasOrigin() 只做查询。 */

function originOf(baseUrl) {
  try {
    const u = new URL(baseUrl);
    if (!/^https?:$/.test(u.protocol)) return '';
    return `${u.protocol}//${u.host}/*`;
  } catch (e) { return ''; }
}

function hasOrigin(origin) {
  if (!origin || !chrome.permissions || !chrome.permissions.contains) return Promise.resolve(true);
  try {
    return chrome.permissions.contains({ origins: [origin] }).catch(() => false);
  } catch (e) { return Promise.resolve(false); }
}

/* 可选权限范围：与 manifest.optional_host_permissions 保持一致。
   上商店时这里是审核重点，所以只声明 https + 本地回环，不写 *://*//* */
const DECLARED_ORIGINS = ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'];

/* 请求的 pattern 必须落在 DECLARED_ORIGINS 之内：
   https 接口按域名精确申请，本地回环按回环地址申请，其余退回全局范围 */
function askOriginsFor(origin) {
  const o = String(origin || '');
  if (o.startsWith('https://')) return [o];
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/\*$/.test(o)) return [o];
  return DECLARED_ORIGINS;
}

/* 同步发起授权请求（保留用户手势），返回 Promise<boolean> */
function requestOrigin(origin) {
  if (!origin) return Promise.resolve(false);
  if (!chrome.permissions || !chrome.permissions.request) return Promise.resolve(true);
  try {
    const p = chrome.permissions.request({ origins: askOriginsFor(origin) });
    return p && typeof p.then === 'function' ? p.catch(() => false) : Promise.resolve(true);
  } catch (e) { return Promise.resolve(false); }
}

/* 授权框弹出时 Edge 可能先关掉 popup，结果回调会丢；这里轮询兜底 */
async function waitGranted(origin, timeoutMs) {
  const end = Date.now() + (timeoutMs || 7000);
  while (Date.now() < end) {
    if (await hasOrigin(origin)) return true;
    await new Promise(r => setTimeout(r, 600));
  }
  return hasOrigin(origin);
}

function renderPermRow(granted) {
  const row = $('aiPermRow');
  if (!row) return;
  const need = !granted && !!aiCfg.baseUrl;
  row.hidden = !need;
  if (need) $('aiPermText').textContent = `还没拿到接口域名权限（${originOf(aiCfg.baseUrl)}）。发送若被拦，点右侧授权；不弹框就去扩展详情页把「站点访问权限」设为在所有网站上允许。`;
}

/* 授权状态的完整刷新（可以在任何时机异步调用） */
async function refreshPermState() {
  if (!aiReady()) { renderPermRow(false); return false; }
  const granted = await hasOrigin(originOf(aiCfg.baseUrl));
  renderPermRow(granted);
  return granted;
}

/* 流式读取 OpenAI 兼容 SSE */
async function aiStream(messages, onDelta) {
  const url = aiEndpoint(aiCfg.baseUrl);
  aiAbort = new AbortController();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + (aiCfg.apiKey || '')
    },
    body: JSON.stringify({ model: aiCfg.model, messages, stream: true, temperature: 0.4 }),
    signal: aiAbort.signal
  });
  if (!res.ok) {
    let detail = '';
    try {
      const t = await res.text();
      try {
        const j = JSON.parse(t);
        detail = (j.error && (j.error.message || j.message)) || j.message || '';
      } catch (e) { detail = t.slice(0, 120); }
    } catch (e) { /* ignore */ }
    throw new Error(`接口返回 HTTP ${res.status}${detail ? '：' + detail : ''}`);
  }

  const ctype = (res.headers.get('content-type') || '').toLowerCase();
  if (ctype.includes('application/json')) {
    const j = await res.json();
    const c = j.choices && j.choices[0] && ((j.choices[0].message || {}).content || j.choices[0].text);
    if (c) onDelta(c);
    return;
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder('utf-8');
  let buf = '', acc = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parts = buf.split('\n\n');
    buf = parts.pop();
    for (const part of parts) {
      for (const raw of part.split('\n')) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const j = JSON.parse(payload);
          const d = j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message);
          if (d && typeof d.content === 'string' && d.content) {
            acc += d.content;
            onDelta(acc);
          }
        } catch (e) { /* 跳过不完整片段 */ }
      }
    }
  }
  if (!acc) onDelta('（没有收到内容，可能是模型或接口不支持流式，试试「测试连通」）');
}

async function aiSend(text) {
  if (aiBusy) return;
  if (!aiReady()) {
    $('aiCfg').hidden = false;
    aiTipMsg('先填接口地址、模型名和 API Key，保存后再聊', 'err');
    return;
  }
  // 不硬拦授权：不少 API 允许跨域（ACAO:*），没 host 权限也能直接请求；
  // 真正被拦时再在错误提示里引导授权。
  const origin = originOf(aiCfg.baseUrl);
  aiBusy = true;
  $('chatSend').disabled = true;
  $('chatSend').textContent = '…';
  aiTipMsg('', 'ok');

  aiHistory.push({ role: 'user', content: text });
  aiHistory.push({ role: 'assistant', content: '' });
  renderChat();

  const live = $('chatList').lastElementChild.querySelector('.msg-body');
  const ctxMessages = [{ role: 'system', content: aiSystemPrompt() }]
    .concat(aiHistory.slice(0, -1).slice(-11).map(m => ({ role: m.role, content: m.content }))
      .filter(m => m.content));

  try {
    await aiStream(ctxMessages, acc => {
      aiHistory[aiHistory.length - 1].content = acc;
      live.innerHTML = mdLite(acc);
      $('chatList').scrollTop = $('chatList').scrollHeight;
    });
  } catch (e) {
    let msg = e && e.name === 'AbortError' ? '已停止生成' : (e && e.message) || '请求失败';
    if (/Failed to fetch|Load failed|NetworkError/i.test(msg)) {
      const g = await hasOrigin(originOf(aiCfg.baseUrl));
      msg = g
        ? `接口不可达（${originOf(aiCfg.baseUrl)}）：地址、网络或服务端 CORS 有问题`
        : `请求被浏览器拦截：点「授权域名」给 ${originOf(aiCfg.baseUrl)} 放行，或确认该接口允许跨域`;
      renderPermRow(g);
    }
    aiHistory[aiHistory.length - 1].content = aiHistory[aiHistory.length - 1].content ||
      `（${msg}）`;
    renderChat();
    aiTipMsg(msg, 'err');
  } finally {
    aiBusy = false;
    aiAbort = null;
    $('chatSend').disabled = false;
    $('chatSend').textContent = '发送';
    saveAiHistory();
    if (aiHistory[aiHistory.length - 1] && aiHistory[aiHistory.length - 1].content) renderPermRow(true);
  }
}

$('aiBtn').addEventListener('click', () => {
  setView(viewMode === 'ai' ? 'list' : 'ai');
});

$('aiCfgBtn').addEventListener('click', () => {
  $('aiCfg').hidden = !$('aiCfg').hidden;
});

$('aiSaveCfg').addEventListener('click', async () => {
  const baseUrl = $('aiBase').value.trim();
  const apiKey = $('aiKey').value.trim();
  const model = $('aiModelName').value.trim();
  if (!baseUrl) { aiTipMsg('接口地址不能为空', 'err'); return; }
  if (!originOf(baseUrl)) { aiTipMsg('接口地址要以 http:// 或 https:// 开头', 'err'); return; }

  const origin = originOf(baseUrl);
  // 关键一步：必须在点击的同步调用栈里发起授权，前面不能有任何 await
  const permP = requestOrigin(origin);

  // 配置无条件先存，保证“接口不可用/没授权”也不丢配置
  const prompt = $('aiPrompt').value.trim();
  aiCfg = { baseUrl, apiKey, model, prompt: prompt === AI_PROMPT_DEFAULT.trim() ? '' : prompt };
  chrome.storage.local.set({ aiConfig: aiCfg });
  $('aiModel').textContent = model || '未配置';
  renderChat();

  const granted = (await permP) || (await waitGranted(origin, 5000));
  renderPermRow(granted);
  if (granted) {
    $('aiCfg').hidden = true;
    aiTipMsg('已保存，可以开始提问', 'ok');
  } else {
    // 授权框可能因为弹窗关闭而没走完，再查一次真实状态
    const real = await hasOrigin(origin);
    renderPermRow(real);
    if (real) {
      $('aiCfg').hidden = true;
      aiTipMsg('已保存，可以开始提问', 'ok');
    } else {
      aiTipMsg('配置已保存，但还没授权该域名，点「授权域名」再放行一次', 'err');
    }
  }
});

window.addEventListener('focus', () => { if (viewMode === 'ai') refreshPermState(); });

/* 提示词编辑区的展开/收起、恢复默认 */
let promptOpen = false;
function setPromptOpen(open) {
  promptOpen = open;
  $('aiPrompt').hidden = !open;
  $('aiPromptToggle').textContent = open ? '收起' : '展开';
}
setPromptOpen(false);

$('aiPromptToggle').addEventListener('click', () => setPromptOpen(!promptOpen));
$('aiPromptReset').addEventListener('click', () => {
  $('aiPrompt').value = '';
  $('aiPrompt').placeholder = AI_PROMPT_DEFAULT;
  setPromptOpen(true);
  aiTipMsg('已恢复内置提示词，点「保存」后生效', 'ok');
});

$('aiPermBtn').addEventListener('click', async () => {
  const origin = originOf($('aiBase').value.trim() || aiCfg.baseUrl);
  if (!origin) { aiTipMsg('先把接口地址填对', 'err'); return; }
  const p = requestOrigin(origin);   // 同步发起，保留手势
  aiTipMsg('已发起授权，请在浏览器弹框里点「允许」', 'ok');
  const granted = await p;
  const real = granted ? true : await waitGranted(origin, 7000);
  renderPermRow(real);
  if (real) aiTipMsg('已拿到域名权限，可以开始提问', 'ok');
  else aiTipMsg('没拿到权限。可到 edge://extensions → 本扩展「详情」→ 站点访问权限，改为「在所有网站上允许」后重新打开', 'err');
});

$('aiTest').addEventListener('click', async () => {
  const baseUrl = $('aiBase').value.trim();
  const model = $('aiModelName').value.trim();
  if (!baseUrl || !model) { aiTipMsg('先填接口地址和模型名', 'err'); return; }
  const btn = $('aiTest');
  const origin = originOf(baseUrl);
  const permP = requestOrigin(origin);   // 同步发起，保留手势
  btn.disabled = true;
  btn.textContent = '测试中…';
  const saved = aiCfg;
  aiCfg = { baseUrl, apiKey: $('aiKey').value.trim(), model };
  try {
    await permP;
    const res = await fetch(aiEndpoint(baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (aiCfg.apiKey || '') },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: '回复 ok 两个字母' }], stream: false, max_tokens: 16 })
    });
    const txt = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}：${txt.slice(0, 120)}`);
    renderPermRow(true);
    aiTipMsg('连通正常，点「保存」生效', 'ok');
  } catch (e) {
    aiTipMsg((e && e.message) || '连不上，检查地址 / Key / 模型名', 'err');
    aiCfg = saved;
  } finally {
    btn.disabled = false;
    btn.textContent = '测试连通';
  }
});

$('chatSend').addEventListener('click', () => {
  const t = $('chatText').value.trim();
  if (!t) return;
  $('chatText').value = '';
  $('chatText').style.height = 'auto';
  aiSend(t);
});

$('chatText').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('chatSend').click(); }
});

$('chatText').addEventListener('input', () => {
  const el = $('chatText');
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 96) + 'px';
});

$('hotQ').addEventListener('click', e => {
  const btn = e.target.closest('.hot-btn');
  if (!btn) return;
  if (aiBusy) { aiTipMsg('等这条回答结束再说', 'err'); return; }
  aiSend(btn.getAttribute('data-q'));
});


/* ---------- 其他按钮 ---------- */

$('refreshBtn').addEventListener('click', () => refreshNow(true));

function openSettings(open) {
  $('settingsPanel').hidden = !open;
  if (open) setTimeout(() => $('intervalSel').focus(), 60);
}

$('settingsBtn').addEventListener('click', () => openSettings($('settingsPanel').hidden));
$('settingsClose').addEventListener('click', () => openSettings(false));
$('settingsPanel').addEventListener('click', e => {
  if (e.target.id === 'settingsPanel') openSettings(false);
});

$('list').addEventListener('click', async e => {
  const again = e.target.closest('[data-again]');
  if (again) {
    const code = again.getAttribute('data-again');
    again.classList.add('spinning');
    again.disabled = true;
    const r = await send({ type: 'refreshItem', code });
    await load();
    if (r.ok) tip(`已更新：${r.name || code}`, 'ok');
    else tip(r.error || '更新失败，稍后再点一次', 'err');
    return;
  }

  const edit = e.target.closest('[data-edit]');
  if (edit) { openModal(edit.getAttribute('data-edit')); return; }

  const del = e.target.closest('[data-del]');
  if (del) {
    await send({ type: 'remove', code: del.getAttribute('data-del') });
    await load();
    tip('已移出自选', 'ok');
    return;
  }

  const nameEl = e.target.closest('.name');
  if (nameEl) {
    const code = nameEl.getAttribute('data-code');
    const isRt = (state.quotes[code] || {}).kind === 'rt';
    const url = isRt
      ? `https://quote.eastmoney.com/${code.startsWith('5') || code.startsWith('6') ? 'sh' : 'sz'}${code}.html`
      : `https://fund.eastmoney.com/${code}.html`;
    chrome.tabs.create({ url });
  }
});


/* ---------- 主题与强调色 ---------- */

const UI_THEME_KEY = 'uiTheme';
let uiTheme = { theme: 'auto', accent: 'blue' };

function applyUiTheme(ui) {
  const el = document.documentElement;
  ui = ui || {};
  const theme = ui.theme === 'light' || ui.theme === 'dark' ? ui.theme : 'auto';
  const accent = ui.accent === 'teal' || ui.accent === 'violet' ? ui.accent : 'blue';
  if (theme === 'auto') delete el.dataset.theme; else el.dataset.theme = theme;
  if (accent === 'blue') delete el.dataset.accent; else el.dataset.accent = accent;
  document.querySelectorAll('#themeSeg button').forEach(b => {
    b.classList.toggle('on', b.getAttribute('data-theme-val') === theme);
  });
  document.querySelectorAll('#accentSeg button').forEach(b => {
    b.classList.toggle('on', b.getAttribute('data-accent-val') === accent);
  });
  uiTheme = { theme, accent };
}

function setUiTheme(patch) {
  const next = Object.assign({}, uiTheme, patch);
  applyUiTheme(next);
  try { chrome.storage.local.set({ [UI_THEME_KEY]: next }); } catch (e) {}
}

async function loadUiTheme() {
  try {
    const o = await chrome.storage.local.get(UI_THEME_KEY);
    applyUiTheme(o[UI_THEME_KEY]);
  } catch (e) { applyUiTheme(null); }
}

/* 底部高亮卡片：点邮箱一键复制 */
$('promoMail').addEventListener('click', async e => {
  e.preventDefault();
  const el = $('promoMail');
  const mail = '82998276@qq.com';
  let ok = false;
  try {
    await navigator.clipboard.writeText(mail);
    ok = true;
  } catch (err) {
    try {
      const ta = document.createElement('textarea');
      ta.value = mail; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (e2) { ok = false; }
  }
  const back = el.textContent;
  el.textContent = ok ? '✓ 已复制' : mail;
  el.classList.toggle('done', ok);
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.textContent = back; el.classList.remove('done'); }, 1800);
});

$('themeSeg').addEventListener('click', e => {
  const b = e.target.closest('button[data-theme-val]');
  if (b) setUiTheme({ theme: b.getAttribute('data-theme-val') });
});
$('accentSeg').addEventListener('click', e => {
  const b = e.target.closest('button[data-accent-val]');
  if (b) setUiTheme({ accent: b.getAttribute('data-accent-val') });
});

$('saveSettings').addEventListener('click', async () => {
  const settings = {
    interval: parseInt($('intervalSel').value, 10) || 60,
    threshold: parseFloat($('thresholdInput').value) || 0,
    notify: $('notifyChk').checked,
    sortPct: $('sortChk').checked
  };
  await send({ type: 'saveSettings', settings });
  await load();
  openSettings(false);
  tip('设置已保存', 'ok');
});

$('clearBtn').addEventListener('click', async () => {
  await send({ type: 'clear' });
  await load();
  openSettings(false);
  tip('自选已清空', 'ok');
});

/* ---------- 导出 / 导入 ---------- */

function exportPayload() {
  const items = state.items.map(i => {
    const o = { code: i.code, name: i.name || '', kind: i.kind || 'auto' };
    if (i.secid) o.secid = i.secid;
    const cost = Number(i.cost), shares = Number(i.shares);
    if (cost > 0 && shares > 0) { o.cost = cost; o.shares = shares; }
    return o;
  });
  const ai = { baseUrl: aiCfg.baseUrl || '', model: aiCfg.model || '', prompt: aiCfg.prompt || '' };
  return {
    app: 'AI看基-edge插件',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    ai,
    items
  };
}

$('exportBtn').addEventListener('click', () => {
  const data = exportPayload();
  const text = JSON.stringify(data, null, 2);
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  a.href = url;
  a.download = `基金自选_${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  tip(`已导出 ${data.items.length} 只自选（含持仓与设置）`, 'ok');
});

$('importBtn').addEventListener('click', () => {
  $('importFile').value = '';
  $('importFile').click();
});

$('importFile').addEventListener('change', async () => {
  const file = $('importFile').files && $('importFile').files[0];
  if (!file) return;
  let raw;
  try {
    raw = await file.text();
  } catch (e) {
    tip('读不了这个文件', 'err');
    return;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    tip('不是合法的 JSON 文件', 'err');
    return;
  }
  const list = Array.isArray(data) ? data : (Array.isArray(data.items) ? data.items : null);
  if (!list || !list.length) {
    tip('文件里没有自选数据', 'err');
    return;
  }
  const replace = $('importReplace').checked;
  const r = await send({
    type: 'importData',
    items: list,
    settings: (!Array.isArray(data) && data.settings) ? data.settings : null,
    replace
  });
  if (!Array.isArray(data) && data.ai && (data.ai.baseUrl || data.ai.model || data.ai.prompt)) {
    aiCfg = Object.assign({}, aiCfg, {
      baseUrl: data.ai.baseUrl || aiCfg.baseUrl,
      model: data.ai.model || aiCfg.model,
      prompt: data.ai.prompt || ''
    });
    chrome.storage.local.set({ aiConfig: aiCfg });
  }
  await load();
  if (r.ok) {
    tip(`导入完成：新增 ${r.added} 只，更新 ${r.updated} 只，现有 ${r.total} 只（AI 配置已一并恢复，Key 需重填）`, 'ok');
  } else {
    tip(r.error || '导入失败', 'err');
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (!$('modal').hidden) return;
  if (changes.items || changes.quotes || changes.meta || changes.indices || changes.settings) {
    load();
  }
});

/* 打开面板时先刷一次 */
loadUiTheme().then(() => load()).then(() => { loadAiState(); return refreshNow(false); });
