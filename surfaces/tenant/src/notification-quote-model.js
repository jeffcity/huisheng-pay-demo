// Demo only. The two query bots share one rule set inside the tenant's in-memory session.
(() => {
  // Quotes use four decimal places. Adjustments use two.
  const exchanges = {okx:'欧易（OKX）', binance:'币安（Binance）'};
  function units(value, decimals = 4) {
    if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) return null;
    const [whole, fraction = ''] = value.split('.');
    const n = Number(whole + fraction.padEnd(4, '0'));
    return fraction.length <= decimals && Number.isSafeInteger(n) ? n : null;
  }
  function displayRate(n) {
    const digits = String(n).padStart(5,'0');
    return digits.slice(0,-4) + '.' + digits.slice(-4,-2) + digits.slice(-2).replace(/0+$/, '');
  }
  function compileBands(bands) {
    const rules = [];
    for (const [i, b] of bands.entries()) {
      const low = units(b.low), high = units(b.high), amount = units(b.amount, 2);
      const fail = (message, field) => ({error:'第' + (i + 1) + '档' + message, i, field});
      if (low === null) return fail('下限须为非负数，最多四位小数。', 'low');
      if (high === null || high <= low) return fail('上限须大于下限，最多四位小数。', 'high');
      if (!['up','down'].includes(b.direction)) return fail('请选择调整方向。', 'direction');
      if (!amount) return fail('浮动金额须至少为 0.01，最多两位小数。', 'amount');
      const delta = b.direction === 'down' ? -amount : amount;
      if (low + delta <= 0) return fail('下调后报价须大于 0，请调整下限或金额。', 'amount');
      if (!Number.isSafeInteger(high + delta)) return fail('调整后的报价超出范围。', 'amount');
      const overlap = rules.findIndex(r => low < r.high && high > r.low);
      if (overlap >= 0) return fail('与第' + (overlap + 1) + '档区间重叠。', 'low');
      rules.push({low, high, delta});
    }
    return {rules};
  }
  function broadcastRate(rules, original) {
    const index = rules.findIndex(r => r.low <= original && original < r.high);
    return {index, price:index === -1 ? original : original + rules[index].delta};
  }
  const pairs = {
    CNY: {sample:'6.63', bounds:['6.00','6.50','7.00','7.50']},
    TRX: {sample:'8.00', bounds:['7.50','8.00','8.50','9.00']}
  };
  function emptyBands() {
    return Object.fromEntries(Object.keys(exchanges).map(id => [
      id, Object.fromEntries(Object.keys(pairs).map(currency => [currency, []]))
    ]));
  }
  function firstInvalidBand(config) {
    for (const id of Object.keys(exchanges)) {
      for (const currency of Object.keys(pairs)) {
        const bands = config?.[id]?.[currency];
        if (!Array.isArray(bands)) throw Error('汇率档位数据不完整，请重新打开设置。');
        const result = compileBands(bands);
        if (result.error) return {id, currency, ...result};
      }
    }
  }
  function forTenant(tenantId, access) {
    const model = window.HSProviderDemo;
    function scope(write = false) {
      if (!tenantId || tenantId !== model.tenantId || tenantId !== access.tenantId) {
        throw Error('租户已切换，请重新进入通知中心。');
      }
      if (!access.view || (write && !access.edit)) throw Error('当前账号无权操作汇率播报设置。');
      return model.tenantData(tenantId);
    }
    function read() {
      const ruleSet = scope().queryBotQuotes;
      return ruleSet ? structuredClone(ruleSet) : {version:0, bands:emptyBands()};
    }
    function save(bands, version) {
      const data = scope(true);
      if (version !== (data.queryBotQuotes?.version ?? 0)) throw Error('配置已更新，请关闭后重新打开。');
      const invalid = firstInvalidBand(bands);
      if (invalid) throw Error(invalid.error);
      data.queryBotQuotes = {version:version + 1, bands:structuredClone(bands)};
      model.log('保存汇率播报设置', '代收与代付查单机器人', tenantId);
    }
    return {read,save};
  }
  window.HSNotificationQuotes = {forTenant, exchanges, pairs, units, displayRate, compileBands, broadcastRate, firstInvalidBand};
})();
