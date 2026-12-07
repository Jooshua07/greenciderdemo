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
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, index) => {
    const date = shiftDays(from, index);
    return { from: date, to: date, label: shortDate(date) };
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

function lineChart(rows, maximum) {
  const fontAmount = new Intl.NumberFormat('en-ZM', { notation: 'compact', maximumFractionDigits: 1 });
  const top = 14;
  const bottom = 212;
  const height = 240;
  const ticks = [1, 0.5, 0].map(fraction => ({
    y: bottom - fraction * (bottom - top),
    label: 'K' + fontAmount.format(maximum * fraction / 100)
  }));
  const series = [
    { key: 'value', label: 'Recorded sales', colour: 'line-sales' },
    { key: 'collections', label: 'Actual collections', colour: 'line-collections' }
  ];
  const y = amount => bottom - amount * (bottom - top) / maximum;
  const points = rows.map((row, index) => ({
    ...row,
    x: rows.length > 1 ? 4 + index * 92 / (rows.length - 1) : 50
  }));
  const labelStep = rows.length <= 7 ? 1 : Math.ceil(rows.length / 8);
  const labels = points.filter((_, index) => index === points.length - 1 ||
    (index % labelStep === 0 && index <= points.length - 1 - labelStep));
  const minWidth = rows.length <= 7 ? 0 : rows.length > 31 ? 760 : 510;
  return `<figure class="overview-line-chart">
    <figcaption class="legend">${series.map(({ label, colour }) => `<span><span class="line-key ${colour}"></span>${label}</span>`).join('')}</figcaption>
    <div class="line-scroll" tabindex="0" aria-label="Daily sales and collections chart">
      <div class="line-plot" style="--plot-min-width:${minWidth}px">
        <div class="line-scale" aria-hidden="true">${ticks.map(tick => `<span style="top:${tick.y}px">${tick.label}</span>`).join('')}</div>
        <svg height="${height}" role="img" aria-label="Daily recorded sales and actual collections, in Zambian kwacha">
          ${ticks.map(tick => `<line class="line-grid" x1="0%" y1="${tick.y}" x2="100%" y2="${tick.y}"/>`).join('')}
          <svg width="100%" height="${height}" viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true">
            ${series.map(({ key, colour }) => `<polyline class="line-series ${colour}" points="${points.map(point => point.x + ',' + y(point[key])).join(' ')}"/>`).join('')}
          </svg>
          ${series.map(({ key, colour }) => `<g class="line-dots ${colour}">
            ${points.map(point => `<circle class="line-point" cx="${point.x}%" cy="${y(point[key])}" r="3.5">
              <title>${point.interval} · Recorded sales ${money(point.value)} · Actual collections ${money(point.collections)}</title>
            </circle>`).join('')}
          </g>`).join('')}
          ${labels.map(point => `<text x="${point.x}%" y="232" text-anchor="middle">${point.label}</text>`).join('')}
        </svg>
      </div>
    </div>
  </figure>`;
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
  return lineChart(rows, maximum);
}
