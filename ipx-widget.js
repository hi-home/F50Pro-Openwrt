// ipx.al IP 健康小组件 · Egern 通用脚本 (generic)
// 数据来源: https://ipx.al/api/report/self (当前出口) 或 /api/report/<IP>
// 用法见同目录 README.md。无任何 key / 账号, 不记录查询。
//
// 环境变量 (在小组件 / 模块的 Env 里改, 全部可选):
//   POLICY          - 走哪个策略组, 如 "美国节点" / "自动选择"; 留空 = 按 Egern 分流走(默认 final 组)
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
  // ipx 网页版 AI 栏是按地区推断的, 这里同理粗判: 以下地区四家基本都不可用
  const AI_BLOCKED = ['CN', 'HK', 'MO', 'RU', 'BY', 'IR', 'KP', 'SY', 'CU'];
  const TYPE_LABEL = { hosting: '机房/云', residential: '家宽', mobile: '移动', corporate: '企业', unknown: '未知类型' };
  const NATIVE_LABEL = { native: '原生', broadcast: '广播', unknown: '未知' };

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
  function spacer(len) { return len ? { type: 'spacer', length: len } : { type: 'spacer' }; }
  function scorePill(score, grade) {
    return {
      type: 'stack', direction: 'row', alignItems: 'center', gap: 4,
      backgroundColor: scoreColor(score), borderRadius: 'auto', padding: [3, 8],
      children: [txt(score + '分', 14, 'bold', '#FFFFFF'), txt(grade || '', 12, 'medium', '#FFFFFF')],
    };
  }
  function errWidget(msg, cached) {
    const kids = [
      row([{ type: 'image', src: 'sf-symbol:exclamationmark.triangle.fill', width: 16, height: 16, color: '#FF9500' },
        txt('ipx.al 加载失败', 15, 'semibold')]),
      txt(msg || '请检查网络 / 策略组', 12, 'regular', { light: '#666666', dark: '#AAAAAA' }),
    ];
    if (cached) kids.push(txt('显示上次缓存: ' + cached, 12, 'regular', { light: '#666666', dark: '#AAAAAA' }));
    return { type: 'widget', url: 'https://ipx.al', padding: 16, gap: 6, refreshAfter, children: kids };
  }

  let data = null;
  let fromCache = false;
  try {
    const url = fixedIp
      ? 'https://ipx.al/api/report/' + encodeURIComponent(fixedIp)
      : 'https://ipx.al/api/report/self';
    const opts = { timeout: 15000, headers: { Accept: 'application/json' } };
    if (policy) opts.policy = policy;
    const resp = await ctx.http.get(url, opts);
    if (!resp || resp.status < 200 || resp.status >= 300) throw new Error('HTTP ' + (resp && resp.status));
    data = await resp.json();
    if (!data || !data.ip || !data.health) throw new Error('报告为空');
    try { ctx.storage.setJSON('ipx-last', { at: now.toISOString(), data }); } catch (e) {}
  } catch (e) {
    try {
      const last = ctx.storage.getJSON('ipx-last');
      if (last && last.data) { data = last.data; fromCache = true; }
    } catch (e2) {}
    if (!data) return errWidget(String((e && e.message) || e).slice(0, 60), null);
  }

  const h = data.health || {};
  const score = typeof h.score === 'number' ? h.score : 0;
  const grade = h.grade || '';
  const loc = data.location || {};
  const cc = loc.country || '';
  const city = loc.city || '';
  const place = (COUNTRY[cc] || cc || '未知地区') + (city ? ' · ' + city : '');
  const ipShown = mask(data.ip);
  const reportUrl = 'https://ipx.al/' + data.ip;
  const asn = data.asn ? 'AS' + data.asn : '';
  const org = (data.org || '').split(' - ')[0];
  const typeLabel = TYPE_LABEL[(data.type && data.type.verdict) || 'unknown'] || '未知类型';
  const nativeLabel = NATIVE_LABEL[(data.native && data.native.verdict) || 'unknown'] || '';
  const humanPct = data.network && typeof data.network.humanPct === 'number' ? data.network.humanPct + '%' : null;
  const aiOk = !AI_BLOCKED.includes(cc);
  const aiText = ['ChatGPT', 'Claude', 'Grok', 'Perplexity'].map((n) => n + (aiOk ? ' ✓' : ' ✗')).join('  ');
  const items = Array.isArray(h.items) ? h.items : [];
  const deductions = items
    .filter((it) => (it.pts || 0) < 0 || /命中|标记|发现|不足|广播|机房/.test(it.label || ''))
    .slice(0, 3);
  const dnsblItem = items.find((it) => /DNSBL/.test(it.label || ''));
  const dnsblListed = data.dnsbl && Array.isArray(data.dnsbl.list)
    ? data.dnsbl.list.filter((x) => x.status === 'listed').map((x) => x.name) : [];
  const fetchedAt = data.generatedAt || now.toISOString();

  // ---- 锁屏 / 小尺寸 ----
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
        row([txt(ipShown, 12, 'regular', { light: '#666666', dark: '#AAAAAA' }, { flex: 1, maxLines: 1 }), txt(label, 11, 'regular', '#888888')]),
      ],
    };
  }

  // ---- 主屏幕小 (systemSmall) ----
  if (family === 'systemSmall') {
    return {
      type: 'widget', url: reportUrl, padding: 14, gap: 4, refreshAfter,
      children: [
        txt(flag(cc) + ' ' + (COUNTRY[cc] || cc), 13, 'semibold', undefined, { maxLines: 1 }),
        txt(String(score), 34, 'bold', scoreColor(score)),
        txt(grade + ' · ' + typeLabel, 12, 'medium'),
        txt(ipShown, 12, 'regular', { light: '#666666', dark: '#AAAAAA' }, { maxLines: 1, minScale: 0.7 }),
        txt('AI ' + (aiOk ? '4/4 ✓' : '0/4 ✗'), 12, 'semibold', aiOk ? '#34C759' : '#FF3B30'),
        spacer(),
        row([
          { type: 'date', date: fetchedAt, format: 'relative', font: { size: 11 }, textColor: '#888888' },
          txt(label, 11, 'regular', '#888888'),
        ]),
      ],
    };
  }

  // ---- 主屏幕中 (systemMedium, 默认, 对照你截图的上半卡) ----
  const medium = {
    type: 'widget', url: reportUrl, padding: 14, gap: 5, refreshAfter,
    children: [
      row([
        txt(flag(cc) + ' ' + place, 15, 'semibold', undefined, { flex: 1, maxLines: 1, minScale: 0.8 }),
        scorePill(score, grade),
      ]),
      row([
        txt(ipShown, 21, 'bold', undefined, { flex: 1, maxLines: 1, minScale: 0.7 }),
        txt((asn ? asn + ' ' : '') + org, 12, 'regular', { light: '#666666', dark: '#AAAAAA' }, { maxLines: 1, minScale: 0.7 }),
      ]),
      row([
        txt(nativeLabel + ' · ' + typeLabel, 12, 'medium'),
        spacer(),
        txt(humanPct ? '人类流量 ' + humanPct : '', 12, 'regular', { light: '#666666', dark: '#AAAAAA' }),
      ]),
      txt(aiText, 12, 'semibold', aiOk ? '#34C759' : '#FF3B30', { maxLines: 1, minScale: 0.8 }),
      txt(
        (dnsblItem ? dnsblItem.label : 'DNSBL 未命中') +
        (dnsblListed.length ? ' (' + dnsblListed.join(', ') + ')' : '') +
        (deductions.length ? ' · ' + deductions[0].label : ''),
        11, 'regular', { light: '#666666', dark: '#AAAAAA' }, { maxLines: 1, minScale: 0.7 }),
      row([
        { type: 'date', date: fetchedAt, format: 'relative', font: { size: 11 }, textColor: '#888888' },
        txt(label + (fromCache ? ' · 缓存' : ''), 11, 'regular', '#888888'),
      ]),
    ],
  };
  if (family !== 'systemLarge' && family !== 'systemExtraLarge') return medium;

  // ---- 主屏幕大 (systemLarge): 中尺寸 + 扣分明细 + 风险分类 ----
  const bigKids = medium.children.slice(0, 5);
  bigKids.push({ type: 'spacer', length: 4 });
  bigKids.push(txt('扣分明细', 13, 'semibold'));
  const showItems = items.slice(0, 6);
  if (!showItems.length) bigKids.push(txt('无扣分项', 12, 'regular', { light: '#666666', dark: '#AAAAAA' }));
  showItems.forEach((it) => {
    bigKids.push(row([
      txt((it.pts < 0 ? '−' + -it.pts + '  ' : '') + (it.label || ''), 12, 'regular', undefined, { flex: 1, maxLines: 1, minScale: 0.8 }),
      txt(it.src || '', 11, 'regular', { light: '#666666', dark: '#AAAAAA' }),
    ], 4));
  });
  if (Array.isArray(data.categories)) {
    const hits = data.categories.filter((c) => c.hits > 0).map((c) => c.label + ' ' + c.hits);
    if (hits.length) bigKids.push(txt('风险: ' + hits.join(' · '), 12, 'regular', '#FF9500', { maxLines: 1 }));
  }
  bigKids.push(row([
    { type: 'date', date: fetchedAt, format: 'relative', font: { size: 11 }, textColor: '#888888' },
    txt(label + (fromCache ? ' · 缓存' : ''), 11, 'regular', '#888888'),
  ]));
  return { type: 'widget', url: reportUrl, padding: 16, gap: 5, refreshAfter, children: bigKids };
}
