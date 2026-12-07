import { daysBetween, displayDate, money, monthShift, saleMetrics, shiftDays } from './model.js';

const firstOfMonth = date => date.slice(0, 8) + '01';
const shortDate = date => displayDate(date).slice(0, -5);

function chartPeriods(data, mode) {
  const { from, to } = data;
  if (mode === 'monthly') {
    const periods = [];
    for (let month = firstOfMonth(from); month <= to; month = monthShift(month, 1)) {
      const nextMonth = monthShift(month, 1);
      periods.push({ from: month < from ? from : month, to: nextMonth > to ? to : shiftDays(nextMonth, -1),
        label: shortDate(month).slice(3) });
    }
    return periods;
  }
  const days = daysBetween(from, to) + 1;
  const count = mode === 'line' ? Math.min(days, days > 31 ? 6 : 3) : days;
  return Array.from({ length: count }, (_, index) => {
    const start = shiftDays(from, Math.floor(index * days / count));
    const end = shiftDays(from, Math.floor((index + 1) * days / count) - 1);
    let label = shortDate(start);
    if (mode === 'line' && count === 3 && start !== end) {
      const sameMonth = start.slice(0, 7) === end.slice(0, 7);
      label = (sameMonth ? label.slice(0, 2) : label) + '–' + shortDate(end);
    }
    return { from: start, to: end, label };
  });
}

export function barChart(rows, grouping, style = '') {
  const max = Math.max(1, ...rows.flatMap(row => [row.value, row.collections]));
  return `<div class="chart-wrap"><div class="legend"><span><i></i>Recorded sales</span><span><i></i>Actual collections</span></div>
    <div class="chart ${style}" aria-label="Recorded sales and actual collections by ${grouping}">
    ${rows.map(row => {
      const description = (row.interval || row.label) + ' · Sales ' + money(row.value) + ' · Collections ' + money(row.collections);
      return `<div class="bar-group" role="img" tabindex="0" aria-label="${description}" title="${description}">
        <div class="bar-pair"><i style="height:${100 * row.value / max}%"></i><i style="height:${100 * row.collections / max}%"></i></div><span>${row.label}</span></div>`;
    }).join('')}</div></div>`;
}

function lineChart(rows, key, title, colour, maximum) {
  const fontAmount = new Intl.NumberFormat('en-ZM', { notation: 'compact', maximumFractionDigits: 1 });
  const left = 47;
  const right = 292;
  const top = 13;
  const bottom = 128;
  const points = rows.map((row, index) => ({
    ...row,
    x: rows.length > 1 ? left + index * (right - left) / (rows.length - 1) : (left + right) / 2,
    y: bottom - row[key] * (bottom - top) / maximum
  }));
  const description = rows.map(row => row.interval + ' ' + money(row[key])).join(', ');
  return `<figure class="line-figure">
    <figcaption><span class="line-key ${colour}"></span>${title}</figcaption>
    <svg viewBox="0 0 328 155" role="img" aria-label="${title} by interval. ${description}">
      ${[0, 0.5, 1].map(fraction => {
        const y = bottom - fraction * (bottom - top);
        return `<line class="line-grid" x1="${left}" y1="${y}" x2="${right}" y2="${y}"/>
          <text x="${left - 6}" y="${y + 3}" text-anchor="end">K${fontAmount.format(maximum * fraction / 100)}</text>`;
      }).join('')}
      <polyline class="line-series ${colour}" points="${points.map(point => point.x + ',' + point.y).join(' ')}"/>
      ${points.map(point => `<circle class="line-point ${colour}" cx="${point.x}" cy="${point.y}" r="3.5">
        <title>${point.interval} · ${money(point[key])}</title></circle>
        <text x="${point.x}" y="146" text-anchor="middle">${point.label}</text>`).join('')}
    </svg></figure>`;
}

export function overviewChart(state, data) {
  const { from, to, preset } = data;
  const days = daysBetween(from, to) + 1;
  const mode = ['months6', 'year'].includes(preset) || (preset === 'custom' && days > 62) ? 'monthly' :
    ['week', 'fortnight'].includes(preset) || (preset === 'custom' && days <= 14) ? 'daily' : 'line';
  const rows = chartPeriods(data, mode).map(period => {
    const totals = saleMetrics(state, data.records, period.from, period.to);
    return { ...period, value: totals.value, collections: totals.collections,
      interval: period.from === period.to ? displayDate(period.from) : displayDate(period.from) + ' – ' + displayDate(period.to) };
  });
  if (mode !== 'line') return barChart(rows, mode === 'daily' ? 'day' : 'month', mode === 'daily' ? 'chart-compact' : 'chart-months');
  const peak = Math.max(100, ...rows.flatMap(row => [row.value, row.collections]));
  const step = Math.max(100, 10 ** Math.floor(Math.log10(peak)));
  const maximum = Math.ceil(peak / step) * step;
  return `<div class="line-charts">
    ${lineChart(rows, 'value', 'Recorded sales', 'line-sales', maximum)}
    ${lineChart(rows, 'collections', 'Actual collections', 'line-collections', maximum)}
  </div>`;
}
