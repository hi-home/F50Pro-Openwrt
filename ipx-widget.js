// ipx.al IP 健康小组件 · Egern 通用脚本 (generic) v22
// 数据来源:
//   报告: https://ipx.al/api/report/self (当前出口) 或 /api/report/<IP>
//   AI 检测: 与 ipx.al/ai 网页版同款做法 — 直接请求每家 AI 服务的
//           /cdn-cgi/trace, 读出它们看到的出口 IP 与国家, 再对照不服务地区名单
//           (Gemini 没有 trace 接口, 用 ipinfo.io 按地区推断, 标“推断”)
//   流媒体: 与 ipx.al/stream 网页版同款做法 — 直接请求各家 favicon 测连通
//           (6 秒超时), 地区按国际出口推断, Crunchyroll / 巴哈姆特动画疯
//           有出口回显接口, 读到的地区标“实测”
// 注意: 网页版检测只能确认连通与出口地区, Netflix 完整解锁还是仅自制剧,
//       需要在服务器上跑 bash <(curl -sL ipx.al/stream.sh) 实测, 小组件也一样。
//
// 环境变量 (在小组件 / 模块的 Env 里改, 全部可选):
//   POLICY          - 走哪个策略组, 如 "美国节点" / "自动选择"; 留空 = 按 Egern 分流走
//                   (留空时每家服务按你自己的分流规则走, 不同服务可能走不同出口,
//                    和 ipx.al 网页版在浏览器里测的结果一样)
//   IP              - 指定查某个 IP, 如 149.7.2.120; 留空 = 查当前出口 IP
//   MASK_IP         - "true" (默认) 遮住 IP 中间段, "false" 显示完整 IP
//   REFRESH_MINUTES - 刷新间隔(分钟), 默认 10
//   LABEL           - 右下角显示的名称, 默认 "IPX"

export default async function (ctx) {
  const env = (ctx && ctx.env) || {};
  const policy = (env.POLICY || '').trim();
  const fixedIp = (env.IP || '').trim();
  const maskIp = (env.MASK_IP || 'true') !== 'false';
  const refreshMin = Math.min(120, Math.max(5, parseInt(env.REFRESH_MINUTES || '10', 10) || 10));
  const label = (env.LABEL || 'IPX').trim() || 'IPX';
  const family = ctx.widgetFamily || 'systemMedium';

  const now = new Date();
  const refreshAfter = new Date(now.getTime() + refreshMin * 60 * 1000).toISOString();
  const httpOpts = (timeout) => {
    const o = { timeout };
    if (policy) o.policy = policy;
    return o;
  };

  const COUNTRY = {
    US: '美国', CN: '中国', HK: '香港', TW: '台湾', JP: '日本', KR: '韩国',
    SG: '新加坡', GB: '英国', DE: '德国', FR: '法国', NL: '荷兰', AU: '澳大利亚',
    CA: '加拿大', RU: '俄罗斯', IN: '印度', BR: '巴西', ID: '印度尼西亚',
    MY: '马来西亚', TH: '泰国', VN: '越南', PH: '菲律宾', IT: '意大利',
    ES: '西班牙', SE: '瑞典', CH: '瑞士', NO: '挪威', FI: '芬兰', DK: '丹麦',
    PL: '波兰', TR: '土耳其', AE: '阿联酋', IL: '以色列', NZ: '新西兰',
    MX: '墨西哥', AR: '阿根廷', CL: '智利', ZA: '南非', EG: '埃及',
    UA: '乌克兰', IE: '爱尔兰', AT: '奥地利', BE: '比利时', CZ: '捷克',
    PT: '葡萄牙', GR: '希腊',
  };
  const TYPE_LABEL = { hosting: '机房/云', residential: '家宽', mobile: '移动', corporate: '企业', unknown: '未知类型' };
  const NATIVE_LABEL = { native: '原生', broadcast: '广播', unknown: '未知' };
  const GREEN = '#34C759', YELLOW = '#FF9500', RED = '#FF3B30', GRAY = { light: '#666666', dark: '#AAAAAA' };

  function flag(cc) {
    if (!cc || cc.length !== 2) return '';
    return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  }
  function scoreColor(s) {
    if (s >= 85) return '#34C759';
    if (s >= 70) return '#30D158';
    if (s >= 55) return '#FF9500';
    if (s >= 40) return '#FF6B00';
    return '#FF3B30';
  }
  function mask(ip) {
    if (!maskIp || !ip) return ip || '—';
    if (ip.includes(':')) {
      const p = ip.split(':').filter(Boolean);
      return p.length > 1 ? p[0] + '::' + p[p.length - 1] : ip;
    }
    const p = ip.split('.');
    return p.length === 4 ? p[0] + '.***.***.' + p[3] : ip;
  }
  function txt(text, size, weight, color, extra) {
    return Object.assign({ type: 'text', text: String(text), font: { size, weight: weight || 'regular' }, textColor: color || { light: '#000000', dark: '#FFFFFF' } }, extra || {});
  }
  function row(children, gap) {
    return { type: 'stack', direction: 'row', alignItems: 'center', gap: gap == null ? 6 : gap, children };
  }
  function col(children, gap) {
    return { type: 'stack', direction: 'column', alignItems: 'start', gap: gap == null ? 3 : gap, children };
  }
  function spacer(len) { return len ? { type: 'spacer', length: len } : { type: 'spacer' }; }
  function dot(color, size) {
    return { type: 'text', text: '●', font: { size: size || 9, weight: 'bold' }, textColor: color };
  }
  // 上次更新时间 "12-09 19:14" (本地时间, 静态文字, 只在小组件刷新时变, 不每秒跳)
  function fmtUpdate(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  // 一个带点的检测项: ●名字 (点 = 绿/黄/红)
  function checkItem(name, color, size) {
    return {
      type: 'stack', direction: 'row', alignItems: 'center', gap: 3,
      children: [dot(color, size || 9), txt(name, size || 11, 'regular', undefined, { maxLines: 1, minScale: 0.7 })],
    };
  }
  // 更新时间用 date 元素 (format:'relative'), iOS 会每秒刷新一次 ("16秒" 会一直跳); v10 曾换成算好的静态文字, 结果不跳了, v12 换回来 (已证实 date 元素不是顶部空档的原因)
  // ---- 健康分条 (ipx.al 网页版 .band 的原色: D #ff6961 / C #ff9f45 / B #ffcc33 / A #7ad67a 浅绿 / A+ #2fb565; A 是浅绿, 不是饱和绿)
  // D 0-30 / C 30-50 / B 50-70 / A 70-85 / A+ 85-100 (分数越高越绿, 和风险条方向反过来)
  const SCORE_SEGS = [[0, 30, '#ff6961'], [30, 50, '#ff9f45'], [50, 70, '#ffcc33'], [70, 85, '#7ad67a'], [85, 100, '#2fb565']];
  const SCORE_SEG_LABELS = ['D', 'C30', 'B50', 'A70', 'A+85'];
  function barPiece(color, w) {
    return { type: 'stack', direction: 'column', alignItems: 'center', flex: w, height: 6, backgroundColor: color, borderRadius: 3, children: [txt(' ', 1, 'regular', color)] };
  }
  function scoreBarRow() {
    return { type: 'stack', direction: 'row', alignItems: 'center', gap: 2, children: SCORE_SEGS.map(([a, b, c]) => barPiece(c, b - a)) };
  }
  function scoreBarLabels(size) {
    return {
      type: 'stack', direction: 'row', alignItems: 'center', gap: 2,
      children: SCORE_SEGS.map(([a, b], i) => ({
        type: 'stack', direction: 'column', alignItems: 'start', flex: b - a,
        children: [txt(SCORE_SEG_LABELS[i], size || 10, 'regular', '#888888', { maxLines: 1, minScale: 0.7 })],
      })),
    };
  }
  // 分数徽章: 彩色小牌 "42分 较差", 放在条上方, 左右用空白按分数比例顶开, 让它落在分数对应的位置
  // halfPct = 徽章半宽占容器宽度的百分比 (中号右栏约 17, 大号整宽约 9)
  // withPointer = 徽章下面再加一个 ▼ 小三角, 指着条上分数对应的位置 (参考那张 Ai合集图的样式)
  function scoreBadgeRow(halfPct, withPointer, textSize) {
    const left = Math.min(100 - halfPct * 2, Math.max(0, score - halfPct));
    const right = Math.max(0, 100 - left - halfPct * 2);
    const badgeRow = {
      type: 'stack', direction: 'row', alignItems: 'center', gap: 0,
      children: [
        { type: 'spacer', flex: left },
        { type: 'stack', direction: 'row', alignItems: 'center', backgroundColor: scoreColor(score), borderRadius: 'auto', padding: [1, 5], children: [txt(score + '分 ' + grade, textSize || 10, 'bold', '#FFFFFF')] },
        { type: 'spacer', flex: right },
      ],
    };
    if (!withPointer) return badgeRow;
    const pointerRow = {
      type: 'stack', direction: 'row', alignItems: 'center', gap: 0,
      children: [
        { type: 'spacer', flex: left },
        txt('▼', 9, 'bold', scoreColor(score)),
        { type: 'spacer', flex: right },
      ],
    };
    return { type: 'stack', direction: 'column', alignItems: 'center', gap: 0, children: [badgeRow, pointerRow] };
  }
  function labelFooter() {
    return row([spacer(), txt(label + (fromCache ? ' · 缓存' : ''), 11, 'regular', '#888888')]);
  }
  function footerRow(fetchedAt, cached) {
    return row([
      { type: 'date', date: fetchedAt, format: 'relative', font: { size: 11 }, textColor: '#888888' },
      txt(label + (cached ? ' · 缓存' : ''), 11, 'regular', '#888888'),
    ]);
  }

  // ---- 检测: AI (ipx.al/ai 同款) ----
  // 每项: {name, short, status: ok|blocked|unreachable|inferred-ok|inferred-blocked|unknown, ip, loc}
  const AI_SERVICES = [
    { name: 'ChatGPT', short: 'GPT', url: 'https://chatgpt.com/cdn-cgi/trace', provider: 'openai' },
    { name: 'OpenAI API', short: 'OpenAI', url: 'https://api.openai.com/cdn-cgi/trace', provider: 'openai' },
    { name: 'Claude', short: 'Claude', url: 'https://claude.ai/cdn-cgi/trace', provider: 'anthropic' },
    { name: 'Anthropic API', short: 'Anthropic', url: 'https://api.anthropic.com/cdn-cgi/trace', provider: 'anthropic' },
    { name: 'Grok', short: 'Grok', url: 'https://grok.com/cdn-cgi/trace', provider: 'xai' },
    { name: 'Perplexity', short: 'Pplx', url: 'https://www.perplexity.ai/cdn-cgi/trace', provider: 'perplexity' },
    { name: 'Poe', short: 'Poe', url: 'https://poe.com/cdn-cgi/trace', provider: 'poe' },
    { name: 'Gemini', short: 'Gemini', url: 'ipinfo', provider: 'google' },
  ];
  const AI_BLOCKED = {
    openai: ['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU'],
    anthropic: ['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU'],
    xai: ['CN', 'RU', 'IR', 'KP', 'SY', 'CU'],
    perplexity: ['CN', 'RU', 'IR', 'KP', 'SY', 'CU'],
    poe: ['CN', 'RU', 'IR', 'KP', 'SY', 'CU'],
    google: ['CN', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU'],
  };
  function parseTrace(text) {
    const o = {};
    String(text || '').split('\n').forEach((l) => {
      const i = l.indexOf('=');
      if (i > 0) o[l.slice(0, i)] = l.slice(i + 1);
    });
    return o.ip ? o : null;
  }
  async function traceOne(url) {
    try {
      const r = await ctx.http.get(url, httpOpts(4000));
      if (!r || r.status < 200 || r.status >= 400) return null;
      return parseTrace(await r.text());
    } catch (e) { return null; }
  }
  async function checkAI() {
    const jobs = AI_SERVICES.map(async (s) => {
      if (s.url === 'ipinfo') {
        try {
          const r = await ctx.http.get('https://ipinfo.io/json', httpOpts(4000));
          const j = r ? await r.json() : null;
          if (!j || !j.ip || !j.country) return { ...s, status: 'unknown' };
          const blocked = (AI_BLOCKED[s.provider] || []).includes(j.country);
          return { ...s, status: blocked ? 'inferred-blocked' : 'inferred-ok', ip: j.ip, loc: j.country };
        } catch (e) { return { ...s, status: 'unknown' }; }
      }
      const o = await traceOne(s.url);
      if (!o) return { ...s, status: 'unreachable' };
      const blocked = (AI_BLOCKED[s.provider] || []).includes(o.loc);
      return { ...s, status: blocked ? 'blocked' : 'ok', ip: o.ip, loc: o.loc };
    });
    return Promise.all(jobs);
  }
  const aiColor = (st) => (st === 'ok' ? GREEN : st === 'inferred-ok' ? YELLOW : st === 'unknown' ? YELLOW : RED);
  const aiVerdict = (st) => (st === 'ok' ? '可' : st === 'blocked' ? '不服务地区' : st === 'unreachable' ? '连不上' : st === 'inferred-ok' ? '推断可' : st === 'inferred-blocked' ? '推断不可' : '未知');

  // ---- 检测: 流媒体 (ipx.al/stream 同款) ----
  // 每项: {name, short, status: ok|unreachable|unknown|blocked, ms, loc, how: 实测|推断}
  // mode 'b' = 黑名单(名单内不可看), 'w' = 白名单(只有名单内可看)
  const STREAM_SERVICES = [
    { name: 'Netflix', short: 'Netflix', fav: 'https://www.netflix.com/favicon.ico', mode: 'b', list: ['CN', 'RU', 'KP', 'SY'] },
    { name: 'YouTube', short: 'YouTube', fav: 'https://www.youtube.com/favicon.ico', mode: 'b', list: ['CN', 'KP', 'IR', 'TM'] },
    { name: 'Disney+', short: 'Disney+', fav: 'https://www.disneyplus.com/favicon.ico', mode: 'w', list: ['US', 'CA', 'AU', 'NZ', 'JP', 'KR', 'TW', 'HK', 'SG', 'MY', 'TH', 'ID', 'PH', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE', 'EC', 'UY', 'PY', 'BO', 'VE', 'CR', 'PA', 'GT', 'HN', 'SV', 'NI', 'DO', 'JM', 'TT', 'GB', 'IE', 'FR', 'DE', 'IT', 'ES', 'PT', 'NL', 'BE', 'LU', 'AT', 'CH', 'NO', 'SE', 'DK', 'FI', 'IS', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'HR', 'SI', 'GR', 'TR', 'IL', 'ZA'] },
    { name: 'Prime Video', short: 'Prime', fav: 'https://www.primevideo.com/favicon.ico', mode: 'b', list: ['CN', 'RU', 'BY', 'KP', 'IR', 'SY', 'CU'] },
    { name: 'HBO Max', short: 'Max', fav: 'https://www.hbomax.com/favicon.ico', mode: 'w', list: ['US', 'GB', 'DE', 'FR', 'IT', 'ES', 'NL', 'SE', 'NO', 'DK', 'FI', 'PL', 'PT', 'TR', 'JP', 'KR', 'TW', 'HK', 'SG', 'AU', 'NZ', 'CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'IN', 'ID', 'MY', 'PH', 'TH', 'VN'] },
    { name: 'Hulu', short: 'Hulu', fav: 'https://www.hulu.com/favicon.ico', mode: 'w', list: ['US'] },
    { name: 'Spotify', short: 'Spotify', fav: 'https://open.spotify.com/favicon.ico', mode: 'b', list: ['CN', 'RU', 'BY', 'KP', 'IR', 'SY', 'CU'] },
    { name: 'TikTok', short: 'TikTok', fav: 'https://www.tiktok.com/favicon.ico', mode: 'b', list: ['CN', 'HK', 'IN', 'AF', 'KP'] },
    { name: 'Crunchyroll', short: 'Crunchy', fav: 'https://www.crunchyroll.com/favicon.ico', mode: 'b', list: ['CN', 'RU', 'BY', 'KP'], trace: 'https://www.crunchyroll.com/cdn-cgi/trace' },
    { name: '巴哈姆特动画疯', short: '巴哈', fav: 'https://ani.gamer.com.tw/favicon.ico', mode: 'w', list: ['TW'], trace: 'https://ani.gamer.com.tw/cdn-cgi/trace' },
    { name: 'Abema', short: 'Abema', fav: 'https://abema.tv/favicon.ico', mode: 'w', list: ['JP'] },
    { name: 'BBC iPlayer', short: 'BBC', fav: 'https://www.bbc.co.uk/favicon.ico', mode: 'w', list: ['GB'] },
  ];
  async function reachMs(url) {
    const t0 = Date.now();
    try {
      const r = await ctx.http.get(url + '?_=' + Math.random(), httpOpts(6000));
      if (!r) return null;
      return Date.now() - t0;
    } catch (e) { return null; }
  }
  async function checkStream(exitLoc) {
    const jobs = STREAM_SERVICES.map(async (s) => {
      const [ms, own] = await Promise.all([
        reachMs(s.fav),
        s.trace ? traceOne(s.trace) : Promise.resolve(null),
      ]);
      const loc = own ? own.loc : exitLoc;
      const how = own ? '实测' : '推断';
      if (ms == null) return { ...s, status: 'unreachable', ms: null, loc, how };
      if (!loc) return { ...s, status: 'unknown', ms, loc, how };
      const inArea = s.mode === 'b' ? !s.list.includes(loc) : s.list.includes(loc);
      return { ...s, status: inArea ? 'ok' : 'blocked', ms, loc, how };
    });
    return Promise.all(jobs);
  }
  const streamColor = (st) => (st === 'ok' ? GREEN : st === 'unknown' ? YELLOW : RED);
  const streamVerdict = (st) => (st === 'ok' ? '可看' : st === 'unreachable' ? '连不上' : st === 'unknown' ? '地区未知' : '不在服务地区');

  // ---- 取数 ----
  let report = null, ai = null, stream = null, fromCache = false;
  try {
    const url = fixedIp
      ? 'https://ipx.al/api/report/' + encodeURIComponent(fixedIp)
      : 'https://ipx.al/api/report/self';
    const [rep, aiRes, ex] = await Promise.all([
      (async () => {
        const r = await ctx.http.get(url, httpOpts(15000));
        if (!r || r.status < 200 || r.status >= 300) throw new Error('HTTP ' + (r && r.status));
        const d = await r.json();
        if (!d || !d.ip || !d.health) throw new Error('报告为空');
        return d;
      })(),
      checkAI(),
      traceOne('https://www.cloudflare.com/cdn-cgi/trace'),
    ]);
    report = rep;
    ai = aiRes;
    // Gemini 是按地区推断的: ipinfo 没取到时, 用报告里的出口国家推断 (和网页版一个意思)
    const gem = (ai || []).find((x) => x.name === 'Gemini');
    if (gem && gem.status === 'unknown') {
      const cc2 = (rep.location && rep.location.country) || null;
      if (cc2) { gem.status = (AI_BLOCKED.google || []).includes(cc2) ? 'inferred-blocked' : 'inferred-ok'; gem.loc = cc2; }
    }
    const exitLoc = (ex && ex.loc) || (rep.location && rep.location.country) || null;
    stream = await checkStream(exitLoc);
    try { ctx.storage.setJSON('ipx-full', { at: now.toISOString(), report, ai, stream }); } catch (e) {}
  } catch (e) {
    try {
      const last = ctx.storage.getJSON('ipx-full');
      if (last && last.report) { report = last.report; ai = last.ai || []; stream = last.stream || []; fromCache = true; }
    } catch (e2) {}
    if (!report) {
      return {
        type: 'widget', url: 'https://ipx.al', padding: 16, gap: 6, refreshAfter,
        children: [
          row([{ type: 'image', src: 'sf-symbol:exclamationmark.triangle.fill', width: 16, height: 16, color: '#FF9500' },
            txt('ipx.al 加载失败', 15, 'semibold')]),
          txt(String((e && e.message) || e).slice(0, 60), 12, 'regular', GRAY),
        ],
      };
    }
  }

  const h = report.health || {};
  const score = typeof h.score === 'number' ? h.score : 0;
  const grade = h.grade || '';
  const loc = report.location || {};
  const cc = loc.country || '';
  const city = loc.city || '';
  const place = (COUNTRY[cc] || cc || '未知地区') + (city ? ' · ' + city : '');
  const ipShown = mask(report.ip);
  const reportUrl = 'https://ipx.al/' + report.ip;
  const asn = report.asn ? 'AS' + report.asn : '';
  const org = (report.org || '').split(' - ')[0];
  const typeLabel = TYPE_LABEL[(report.type && report.type.verdict) || 'unknown'] || '未知类型';
  const nativeLabel = NATIVE_LABEL[(report.native && report.native.verdict) || 'unknown'] || '';
  const humanPct = report.network && typeof report.network.humanPct === 'number' ? report.network.humanPct + '%' : null;
  // 风险行 (和 ipx.al 网页版底部的 "风险: 匿名 1 · 黑名单 1 · 网络 3" 同款, 取自报告 categories 里的 anon / bl / net 三项 hits)
  const cats = Array.isArray(report.categories) ? report.categories : [];
  const catHits = (k) => { const c = cats.find((x) => x && x.key === k); return c && typeof c.hits === 'number' ? c.hits : null; };
  const riskAnon = catHits('anon'), riskBl = catHits('bl'), riskNet = catHits('net');
  const riskLine = (riskAnon !== null && riskBl !== null && riskNet !== null)
    ? '风险：匿名 ' + riskAnon + ' · 黑名单 ' + riskBl + ' · 网络 ' + riskNet : null;
  const fetchedAt = report.generatedAt || now.toISOString();
  const aiOk = (ai || []).filter((x) => x.status === 'ok' || x.status === 'inferred-ok').length;
  const streamOk = (stream || []).filter((x) => x.status === 'ok').length;

  const placeRow = row([
    txt(flag(cc) + ' ' + place, 15, 'semibold', undefined, { flex: 1, maxLines: 1, minScale: 0.8 }),
    { type: 'date', date: fetchedAt, format: 'relative', font: { size: 11 }, textColor: '#888888' },
  ]);

  // ---- 锁屏 ----
  if (family === 'accessoryCircular') {
    return { type: 'widget', url: reportUrl, children: [txt(String(score), 22, 'bold', scoreColor(score))] };
  }
  if (family === 'accessoryInline') {
    return { type: 'widget', url: reportUrl, children: [txt(label + ' ' + score + '分 ' + flag(cc) + ' ' + (COUNTRY[cc] || cc), 13, 'semibold')] };
  }
  if (family === 'accessoryRectangular') {
    return {
      type: 'widget', url: reportUrl, padding: 12, gap: 2, refreshAfter,
      children: [
        row([txt(flag(cc) + ' ' + place, 14, 'semibold', undefined, { flex: 1, maxLines: 1 }), txt(score + '分', 14, 'bold', scoreColor(score))]),
        row([txt(ipShown, 12, 'regular', GRAY, { flex: 1, maxLines: 1 }), txt(label, 11, 'regular', '#888888')]),
        row([txt('AI ' + aiOk + '/' + AI_SERVICES.length, 11, 'semibold', aiOk >= 7 ? GREEN : aiOk >= 4 ? YELLOW : RED),
          txt('流媒体 ' + streamOk + '/' + STREAM_SERVICES.length, 11, 'semibold', streamOk >= 6 ? GREEN : streamOk >= 3 ? YELLOW : RED),
          spacer(),
          checkItem('可', GREEN, 10), checkItem('未知', YELLOW, 10), checkItem('不可', RED, 10)]),
      ],
    };
  }

  // ---- 主屏幕小: 分数 + IP + 两项计数 ----
  if (family === 'systemSmall') {
    return {
      type: 'widget', url: reportUrl, padding: 14, gap: 4, refreshAfter,
      children: [
        txt(flag(cc) + ' ' + (COUNTRY[cc] || cc), 13, 'semibold', undefined, { maxLines: 1 }),
        txt(String(score), 34, 'bold', scoreColor(score)),
        txt(grade + ' · ' + typeLabel, 12, 'medium'),
        txt(ipShown, 12, 'regular', GRAY, { maxLines: 1, minScale: 0.7 }),
        txt('AI ' + aiOk + '/' + AI_SERVICES.length + '  ·  流媒体 ' + streamOk + '/' + STREAM_SERVICES.length, 12, 'semibold', undefined, { maxLines: 1, minScale: 0.8 }),
        spacer(),
        footerRow(fetchedAt, fromCache),
      ],
    };
  }

  // ---- 主屏幕中: 地点行 + 左右两栏(左: IP/ASN/类型, 右: 分数徽章+条+刻度) + AI/流媒体点点 + 底部 ----
  const mediumKids = [
    placeRow,
    {
      type: 'stack', direction: 'row', alignItems: 'start', gap: 12,
      children: [
        Object.assign(col([
          txt(ipShown, 18, 'bold', undefined, { maxLines: 1, minScale: 0.7 }),
          txt((asn ? asn + ' ' : '') + org, 11, 'regular', GRAY, { maxLines: 1, minScale: 0.7 }),
          txt(nativeLabel + ' · ' + typeLabel + (humanPct ? ' · 人类 ' + humanPct : ''), 11, 'medium', undefined, { maxLines: 1, minScale: 0.7 }),
        ], 2), { flex: 1 }),
        Object.assign(col([
          scoreBadgeRow(17),
          scoreBarRow(),
          scoreBarLabels(9),
        ], 2), { flex: 1 }),
      ],
    },
    row([txt('AI', 10, 'semibold', GRAY)].concat(ai.map((x) => checkItem(x.short === 'Anthropic' ? 'Anth.' : x.short, aiColor(x.status), 10))), 7),
    row([txt('流媒体', 10, 'semibold', GRAY)].concat(stream.slice(0, 6).map((x) => checkItem(x.short, streamColor(x.status), 10))), 7),
    row(stream.slice(6).map((x) => checkItem(x.short, streamColor(x.status), 10)), 7),
    labelFooter(),
  ];
  if (family !== 'systemLarge' && family !== 'systemExtraLarge') {
    return { type: 'widget', url: reportUrl, padding: 12, gap: 3, refreshAfter, children: mediumKids };
  }

  // ---- 主屏幕大: 地点行(更新时间 · IPX) + 左右两栏(左: IP/ASN/类型/风险行, 右: 下移对齐的分数徽章+▼+小条+刻度) + 三栏表(表头一行 + 数据三栏, 行对齐) + 底部空白顶上去 ----
  function tableRows(items, colorFn, verdictFn, nameSize, useShort, showHow) {
    return items.map((x) => row([
      checkItem(useShort ? x.short : x.name, colorFn(x.status), nameSize || 9),
      spacer(),
      txt(verdictFn(x.status) + (showHow === false ? '' : (x.how ? ' · ' + x.how : '')), nameSize || 9, 'regular', GRAY, { maxLines: 1, minScale: 0.8 }),
    ], 4));
  }
  const bigKids = [
    row([
      txt(flag(cc) + ' ' + place, 14, 'semibold', undefined, { flex: 1, maxLines: 1, minScale: 0.8 }),
      dot('#FF9500', 10),
      txt('更新 ' + fmtUpdate(fetchedAt) + (fromCache ? ' · 缓存' : ''), 10, 'regular', '#888888'),
    ], 4),
    {
      type: 'stack', direction: 'row', alignItems: 'start', gap: 12,
      children: [
        Object.assign(col([
          txt(ipShown, 18, 'bold', undefined, { maxLines: 1, minScale: 0.7 }),
          txt((asn ? asn + ' ' : '') + nativeLabel + ' · ' + typeLabel + (humanPct ? ' · 人类 ' + humanPct : ''), 11, 'medium', undefined, { maxLines: 1, minScale: 0.7 }),
          ...(riskLine ? [txt(riskLine, 11, 'medium', '#FF9500', { maxLines: 1, minScale: 0.7 })] : []),
        ], 2), { flex: 1 }),
        Object.assign(col([
          spacer(6),
          scoreBadgeRow(17, true, 11),
          scoreBarRow(),
          scoreBarLabels(9),
        ], 2), { flex: 1 }),
      ],
    },
    // 三栏各带自己的标题行, 但标题和数据行分开两层: 外层行距 12(标题到第一行的距离, 三栏一样, 所以三栏第一行上下对齐);
    // 内层数据行距 AI 12、流媒体 24——流媒体 6 行用 24 的行距, 底刚好落到和 AI 8 行的底差不多高, 中间 5 段距离均匀
    {
      type: 'stack', direction: 'row', alignItems: 'start', gap: 10,
      children: [
        Object.assign(col([
          Object.assign(row([txt('AI 检测', 15, 'semibold', undefined, { maxLines: 1, minScale: 0.8 }), spacer(), txt(aiOk + '/' + AI_SERVICES.length + ' 可用', 11, 'regular', GRAY, { maxLines: 1, minScale: 0.8 })]), { height: 18 }),
          col(tableRows(ai.map((x) => (x.name === 'Anthropic API' ? { ...x, name: 'Anthropic' } : x.name === 'OpenAI API' ? { ...x, name: 'OpenAI' } : x)), aiColor, aiVerdict, 12, false, false), 12),
        ], 12), { flex: 1 }),
        Object.assign(col([
          Object.assign(row([txt('流媒体', 15, 'semibold', undefined, { maxLines: 1, minScale: 0.8 })]), { height: 18 }),
          col(tableRows(stream.slice(0, 6), streamColor, streamVerdict, 12, true, false), 23),
        ], 12), { flex: 1 }),
        Object.assign(col([
          Object.assign(row([txt(' ', 15, 'regular', undefined, { maxLines: 1 }), spacer(), txt(streamOk + '/' + STREAM_SERVICES.length + ' 可看', 11, 'regular', GRAY, { maxLines: 1, minScale: 0.8 })]), { height: 18 }),
          col(tableRows(stream.slice(6), streamColor, streamVerdict, 12, true, false), 23),
        ], 12), { flex: 1 }),
      ],
    },
    { type: 'spacer', flex: 1 },
  ];
  return { type: 'widget', url: reportUrl, padding: 16, gap: 8, refreshAfter, children: bigKids };
}
