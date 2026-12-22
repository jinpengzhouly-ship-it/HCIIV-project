import { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import 'd3-transition';
import {
  MODE_COLORS,
  ICON,
  OK_PATH,
  NO_PATH,
  getTimeframes,
  getTimeframe,
  eur,
  eurCompact,
  kg,
  kgCompact,
  fmtTime,
  fmtTimeCompact,
} from '../utils/computeTradeoffs';

function SvgIcon({ d, size = 20, sw = 1.9 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

/* Spreads close slopegraph label y-positions apart inside [minY, maxY] */
function resolveLabelY(items, minGap, minY, maxY) {
  const sorted = items
    .map((item) => ({ ...item, y: item.rawY }))
    .sort((a, b) => a.rawY - b.rawY);

  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].y < sorted[i - 1].y + minGap) {
      sorted[i].y = sorted[i - 1].y + minGap;
    }
  }

  const last = sorted[sorted.length - 1];
  if (last && last.y > maxY) {
    last.y = maxY;
    for (let i = sorted.length - 2; i >= 0; i -= 1) {
      if (sorted[i].y > sorted[i + 1].y - minGap) {
        sorted[i].y = sorted[i + 1].y - minGap;
      }
    }
  }

  if (sorted[0] && sorted[0].y < minY) {
    sorted[0].y = minY;
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].y < sorted[i - 1].y + minGap) {
        sorted[i].y = sorted[i - 1].y + minGap;
      }
    }
  }

  return new Map(sorted.map((item) => [item.id, item.y]));
}

/* Pairwise vertical nudging for overlapping 2D map label boxes */
function resolveBubbleLabels(items, minY, maxY) {
  const copy = items.map((it) => ({ ...it }));
  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false;
    for (let i = 0; i < copy.length; i += 1) {
      for (let j = i + 1; j < copy.length; j += 1) {
        const a = copy[i];
        const b = copy[j];
        const xOverlap = a.bx < b.bx + b.bw + 4 && b.bx < a.bx + a.bw + 4;
        const yOverlap = a.by < b.by + b.bh + 4 && b.by < a.by + a.bh + 4;
        if (xOverlap && yOverlap) {
          const overlapY = Math.min(a.by + a.bh, b.by + b.bh) - Math.max(a.by, b.by) + 6;
          const push = overlapY / 2;
          if (a.by <= b.by) {
            a.by = Math.max(minY, a.by - push);
            b.by = Math.min(maxY - b.bh, b.by + push);
          } else {
            b.by = Math.max(minY, b.by - push);
            a.by = Math.min(maxY - a.bh, a.by + push);
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return copy;
}

function D3MetricBar({ value, max, limit, over, eligible, selected, color, patternId }) {
  const rectRef = useRef(null);
  const lineRef = useRef(null);
  const width = 200;

  useEffect(() => {
    const xScale = d3.scaleLinear().domain([0, max]).range([0, width]);
    const targetWidth = Math.max(4, xScale(Math.min(max, value)));
    const targetFill = over ? `url(#stripes-${patternId})` : color;
    const targetOpacity = over || eligible || selected ? 1 : 0.62;

    d3.select(rectRef.current)
      .transition()
      .duration(240)
      .attr('width', targetWidth)
      .attr('fill', targetFill)
      .attr('opacity', targetOpacity)
      .attr('stroke', over ? '#C9761A' : 'none')
      .attr('stroke-width', over ? 1 : 0);

    if (limit !== null && lineRef.current) {
      const limitX = xScale(Math.min(max, limit));
      d3.select(lineRef.current)
        .transition()
        .duration(180)
        .attr('x1', limitX)
        .attr('x2', limitX);
    }
  }, [value, max, limit, over, eligible, selected, color, patternId]);

  return (
    <svg
      viewBox={`0 0 ${width} 26`}
      style={{ width: '100%', height: '26px', display: 'block', overflow: 'visible' }}
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={`stripes-${patternId}`}
          width="6"
          height="6"
          patternTransform="rotate(45 0 0)"
          patternUnits="userSpaceOnUse"
        >
          <rect width="3" height="6" fill="#C9761A" />
          <rect x="3" width="3" height="6" fill="#FBE3C2" />
        </pattern>
      </defs>
      <rect x={0} y={7} width={width} height={12} rx={6} fill="#EEF5F5" />
      <rect ref={rectRef} x={0} y={7} width={4} height={12} rx={6} fill={over ? `url(#stripes-${patternId})` : color} />
      {limit !== null && (
        <line
          ref={lineRef}
          x1={0}
          x2={0}
          y1={0}
          y2={26}
          stroke="#02364B"
          strokeWidth={2}
          strokeDasharray="3 2"
        />
      )}
    </svg>
  );
}

/* Annotated 2D Quadrant Map */
function D3TradeoffScatter({ modes, scales, tf, budget, time, selected, hover, onPickMode, onHoverMode }) {
  const svgRef = useRef(null);
  const mult = tf.mult;
  const W = 680;
  const H = 390;
  const margin = { top: 34, right: 64, bottom: 52, left: 68 };

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((p) => scales.maxCost * p);
  const yTicks = [0, 1 / 3, 2 / 3, 1].map((p) => Math.round(scales.maxTime * p));

  const xScale = d3.scaleLinear().domain([0, scales.maxCost]).range([margin.left, W - margin.right]);
  const yScale = d3.scaleLinear().domain([0, scales.maxTime]).range([H - margin.bottom, margin.top]);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    const xS = d3.scaleLinear().domain([0, scales.maxCost]).range([margin.left, W - margin.right]);
    const yS = d3.scaleLinear().domain([0, scales.maxTime]).range([H - margin.bottom, margin.top]);
    const rScale = d3.scaleSqrt().domain([0, scales.maxCo2]).range([16, 29]);

    const zoneW = Math.max(0, xS(Math.min(scales.maxCost, budget)) - margin.left);
    const zoneH = Math.max(0, H - margin.bottom - yS(Math.min(scales.maxTime, time)));

    svg
      .select('.feasible-zone')
      .transition()
      .duration(200)
      .attr('x', margin.left)
      .attr('y', yS(Math.min(scales.maxTime, time)))
      .attr('width', zoneW)
      .attr('height', zoneH);

    svg
      .select('.limit-x')
      .transition()
      .duration(200)
      .attr('x1', xS(Math.min(scales.maxCost, budget)))
      .attr('x2', xS(Math.min(scales.maxCost, budget)));

    svg
      .select('.limit-y')
      .transition()
      .duration(200)
      .attr('y1', yS(Math.min(scales.maxTime, time)))
      .attr('y2', yS(Math.min(scales.maxTime, time)));

    const paretoModes = modes
      .filter((m) => m.isPareto)
      .slice()
      .sort((a, b) => a.costEUR - b.costEUR);

    const lineGen = d3
      .line()
      .x((d) => xS(Math.min(scales.maxCost, d.costEUR)))
      .y((d) => yS(Math.min(scales.maxTime, d.minutes)))
      .curve(d3.curveMonotoneX);

    svg
      .select('.pareto-line')
      .datum(paretoModes)
      .transition()
      .duration(240)
      .attr('d', paretoModes.length > 1 ? lineGen : null);

    // Layer 1: Bubbles (underneath labels)
    const nodes = svg.select('.bubbles').selectAll('g.node').data(modes, (d) => d.id);
    nodes.exit().remove();

    const enter = nodes
      .enter()
      .append('g')
      .attr('class', 'node')
      .style('cursor', 'pointer');

    enter.append('circle').attr('class', 'pareto-ring').attr('fill', 'none');
    enter.append('circle').attr('class', 'main-bubble');
    enter
      .append('path')
      .attr('class', 'mode-glyph')
      .attr('fill', 'none')
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 2)
      .attr('stroke-linecap', 'round')
      .attr('stroke-linejoin', 'round')
      .attr('transform', 'translate(-9, -9) scale(0.75)');

    const merged = enter.merge(nodes);
    merged
      .on('click', (_, d) => onPickMode(d.id))
      .on('mouseenter', (_, d) => onHoverMode(d.id))
      .on('mouseleave', () => onHoverMode(null));

    merged.each(function (d) {
      if (d.id === hover || d.id === selected) d3.select(this).raise();
    });

    merged
      .transition()
      .duration(240)
      .attr('transform', (d) => `translate(${xS(Math.min(scales.maxCost, d.costEUR))}, ${yS(Math.min(scales.maxTime, d.minutes))})`);

    merged
      .select('circle.pareto-ring')
      .transition()
      .duration(240)
      .attr('r', (d) => rScale(Math.min(scales.maxCo2, d.kgCO2e)) + 5)
      .attr('stroke', '#02364B')
      .attr('stroke-width', 1.6)
      .attr('stroke-dasharray', '2 3')
      .attr('opacity', (d) => (d.isPareto ? 0.72 : 0));

    merged
      .select('circle.main-bubble')
      .transition()
      .duration(240)
      .attr('r', (d) => rScale(Math.min(scales.maxCo2, d.kgCO2e)))
      .attr('fill', (d) => MODE_COLORS[d.id]?.fill || '#1C7C8C')
      .attr('fill-opacity', (d) => {
        if (hover === d.id || selected === d.id) return 1;
        return d.eligible ? 0.9 : 0.46;
      })
      .attr('stroke', (d) => {
        if (selected === d.id || hover === d.id) return '#02364B';
        return d.eligible ? '#FFFFFF' : '#C9761A';
      })
      .attr('stroke-width', (d) => {
        if (selected === d.id || hover === d.id) return 3.2;
        return d.eligible ? 2 : 2.5;
      })
      .attr('stroke-dasharray', (d) => (d.eligible ? 'none' : '4 3'));

    merged.select('path.mode-glyph').attr('d', (d) => ICON[d.id]);

    // Layer 2: Pill-backed 3-line labels with exact values + collision nudging
    const preferredPlacement = {
      car: 'above',
      train: 'below',
      bus: 'right',
      bicycle: 'right',
    };

    const rawLabelData = modes.map((d) => {
      const px = xS(Math.min(scales.maxCost, d.costEUR));
      const py = yS(Math.min(scales.maxTime, d.minutes));
      const r = rScale(Math.min(scales.maxCo2, d.kgCO2e));
      const statusShort = d.eligible
        ? 'Fits'
        : !d.inBudget && !d.inTime
        ? 'Over both'
        : !d.inBudget
        ? 'Over budget'
        : 'Over time';

      const line1 = `${d.label}${d.isPareto ? ' ★' : ''}`;
      const line2 = `${eur(d.costEUR, mult)} · ${fmtTime(d.minutes, mult)}`;
      const line3 = `${kg(d.kgCO2e, mult)} · ${statusShort}`;

      const bw = Math.max(
        104,
        Math.max(line1.length * 7.6, line2.length * 6.8, line3.length * 6.4) + 20
      );
      const bh = 46;

      let place = preferredPlacement[d.id] || 'right';
      if (place === 'right' && px + r + 10 + bw > W - margin.right + 54) place = 'left';
      if (place === 'left' && px - r - 10 - bw < margin.left) place = 'right';
      if (place === 'above' && py - r - 10 - bh < margin.top) place = 'below';
      if (place === 'below' && py + r + 10 + bh > H - margin.bottom) place = 'above';

      let bx;
      let by;
      if (place === 'right') {
        bx = px + r + 10;
        by = py - bh / 2;
      } else if (place === 'left') {
        bx = px - r - 10 - bw;
        by = py - bh / 2;
      } else if (place === 'above') {
        bx = px - bw / 2;
        by = py - r - 10 - bh;
      } else {
        bx = px - bw / 2;
        by = py + r + 10;
      }

      bx = Math.max(margin.left + 2, Math.min(W - margin.right + 56 - bw, bx));
      by = Math.max(margin.top + 2, Math.min(H - margin.bottom - bh - 2, by));

      return { d, bx, by, bw, bh, line1, line2, line3 };
    });

    const labelData = resolveBubbleLabels(rawLabelData, margin.top + 2, H - margin.bottom - 2);

    const lbls = svg.select('.labels').selectAll('g.bubble-label').data(labelData, (item) => item.d.id);
    lbls.exit().remove();

    const lEnter = lbls
      .enter()
      .append('g')
      .attr('class', 'bubble-label')
      .style('cursor', 'pointer');

    lEnter.append('rect').attr('class', 'label-bg').attr('rx', 7);
    lEnter.append('text').attr('class', 'lbl-1').attr('font-size', 11.5).attr('font-weight', 700);
    lEnter.append('text').attr('class', 'lbl-2 num').attr('font-size', 10.5).attr('font-weight', 700).attr('fill', '#02364B');
    lEnter.append('text').attr('class', 'lbl-3 num').attr('font-size', 9.8).attr('font-weight', 600);

    const lMerged = lEnter.merge(lbls);
    lMerged
      .on('click', (_, item) => onPickMode(item.d.id))
      .on('mouseenter', (_, item) => onHoverMode(item.d.id))
      .on('mouseleave', () => onHoverMode(null));

    lMerged.each(function (item) {
      if (item.d.id === hover || item.d.id === selected) d3.select(this).raise();
    });

    lMerged
      .transition()
      .duration(240)
      .attr('transform', (item) => `translate(${item.bx}, ${item.by})`);

    lMerged
      .select('rect.label-bg')
      .attr('width', (item) => item.bw)
      .attr('height', (item) => item.bh)
      .attr('fill', '#FFFFFF')
      .attr('fill-opacity', (item) => (hover === item.d.id || selected === item.d.id ? 1 : 0.94))
      .attr('stroke', (item) => {
        if (selected === item.d.id || hover === item.d.id) return '#02364B';
        return item.d.eligible ? MODE_COLORS[item.d.id]?.border || '#C9DEDE' : '#E8BF90';
      })
      .attr('stroke-width', (item) => (selected === item.d.id || hover === item.d.id ? 2 : 1.2));

    lMerged
      .select('text.lbl-1')
      .attr('x', 8)
      .attr('y', 14)
      .attr('fill', (item) => MODE_COLORS[item.d.id]?.text || '#02364B')
      .text((item) => item.line1);

    lMerged
      .select('text.lbl-2')
      .attr('x', 8)
      .attr('y', 27)
      .text((item) => item.line2);

    lMerged
      .select('text.lbl-3')
      .attr('x', 8)
      .attr('y', 39)
      .attr('fill', (item) => (item.d.eligible ? '#1F5E3B' : '#8A4B0F'))
      .text((item) => item.line3);
  }, [modes, scales, budget, time, mult, selected, hover, onPickMode, onHoverMode]);

  const hoveredMode = modes.find((m) => m.id === hover);
  const zoneW = Math.max(0, xScale(Math.min(scales.maxCost, budget)) - margin.left);
  const zoneH = Math.max(0, H - margin.bottom - yScale(Math.min(scales.maxTime, time)));
  const showZonePill = zoneW >= 108 && zoneH >= 50;

  const budgetPillText = `Budget: ${eurCompact(budget, mult)}`;
  const budgetPillW = Math.max(88, budgetPillText.length * 6.0 + 18);
  const budgetLabelX = Math.max(
    margin.left + budgetPillW / 2,
    Math.min(W - margin.right - budgetPillW / 2, xScale(Math.min(scales.maxCost, budget)))
  );
  const timeLabelY = Math.max(
    margin.top + 14,
    Math.min(H - margin.bottom - 10, yScale(Math.min(scales.maxTime, time)) - 6)
  );

  return (
    <div
      style={{
        background: '#FAFEFD',
        border: '1px solid var(--border)',
        borderRadius: '14px',
        padding: '12px',
        position: 'relative',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '12.5px',
          color: 'var(--muted2)',
          marginBottom: '6px',
        }}
      >
        <span>
          <strong>2D Trade-off Map:</strong> Bubble size = CO₂e · <strong>★</strong> Pareto best cost–time trade-off.
        </span>
        {hoveredMode && (
          <span className="num" style={{ fontWeight: 700, color: MODE_COLORS[hoveredMode.id]?.text || 'var(--navy)' }}>
            {hoveredMode.label}: {eur(hoveredMode.costEUR, mult)} · {fmtTime(hoveredMode.minutes, mult)} ·{' '}
            {kg(hoveredMode.kgCO2e, mult)} CO₂e
          </span>
        )}
      </div>

      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <rect className="feasible-zone" fill="#E4F4EC" opacity={0.8} />

        {/* Placed bottom-left above CHEAP & FAST so it never collides with Bicycle's label */}
        {showZonePill && (
          <g transform={`translate(${margin.left + 8}, ${H - margin.bottom - 42})`}>
            <rect width={98} height={20} rx={10} fill="#1F5E3B" fillOpacity={0.9} />
            <text x={49} y={13.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#FFFFFF">
              Fits both limits
            </text>
          </g>
        )}

        <text x={margin.left + 10} y={H - margin.bottom - 8} fontSize={9.5} fontWeight={700} fill="#1F5E3B" opacity={0.58}>
          CHEAP &amp; FAST
        </text>
        <text x={margin.left + 10} y={margin.top + 13} fontSize={9.5} fontWeight={700} fill="#547A87" opacity={0.45}>
          CHEAP &amp; SLOW
        </text>
        <text x={W - margin.right - 8} y={H - margin.bottom - 8} fontSize={9.5} fontWeight={700} fill="#547A87" opacity={0.45} textAnchor="end">
          EXPENSIVE &amp; FAST
        </text>
        <text x={W - margin.right - 8} y={margin.top + 13} fontSize={9.5} fontWeight={700} fill="#8A4B0F" opacity={0.45} textAnchor="end">
          EXPENSIVE &amp; SLOW
        </text>

        <line className="limit-x" y1={margin.top} y2={H - margin.bottom} stroke="#02364B" strokeWidth={1.8} strokeDasharray="4 3" />
        <line className="limit-y" x1={margin.left} x2={W - margin.right} stroke="#02364B" strokeWidth={1.8} strokeDasharray="4 3" />

        <g transform={`translate(${budgetLabelX}, ${margin.top - 10})`}>
          <rect x={-budgetPillW / 2} y={-11} width={budgetPillW} height={17} rx={8.5} fill="#02364B" />
          <text x={0} y={1} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#FFFFFF" className="num">
            {budgetPillText}
          </text>
        </g>

        <g transform={`translate(${W - margin.right - 6}, ${timeLabelY})`}>
          <text textAnchor="end" fontSize={9.5} fontWeight={700} fill="#02364B" className="num" style={{ paintOrder: 'stroke', stroke: '#FAFEFD', strokeWidth: 4 }}>
            Time limit: {fmtTimeCompact(time, mult, true)}
          </text>
        </g>

        <path className="pareto-line" fill="none" stroke="#547A87" strokeWidth={1.5} strokeDasharray="5 4" opacity={0.55} />

        <line x1={margin.left} x2={W - margin.right} y1={H - margin.bottom} y2={H - margin.bottom} stroke="#C9DEDE" />
        <line x1={margin.left} x2={margin.left} y1={margin.top} y2={H - margin.bottom} stroke="#C9DEDE" />

        {xTicks.map((v) => (
          <text key={v} x={xScale(v)} y={H - margin.bottom + 18} fontSize={11} fill="#547A87" textAnchor="middle" className="num">
            {eurCompact(v, mult)}
          </text>
        ))}
        <text x={(margin.left + W - margin.right) / 2} y={H - 10} fontSize={12.5} fontWeight={700} fill="#02364B" textAnchor="middle">
          Cost ({tf.unit})
        </text>

        {yTicks.map((v) => (
          <text key={v} x={margin.left - 8} y={yScale(v) + 4} fontSize={11} fill="#547A87" textAnchor="end" className="num">
            {fmtTimeCompact(v, mult, true)}
          </text>
        ))}
        <text
          transform={`translate(18, ${(margin.top + H - margin.bottom) / 2}) rotate(-90)`}
          fontSize={12.5}
          fontWeight={700}
          fill="#02364B"
          textAnchor="middle"
        >
          Travel time ({mult === 1 ? 'min' : 'hrs'})
        </text>

        <g className="bubbles" />
        <g className="labels" />
      </svg>
    </div>
  );
}

/* 3-Axis Slopegraph (Distinct colors, widened margins, dynamic limit pills) */
function D3SlopegraphView({ modes, scales, budget, time, mult, selected, hover, onPickMode, onHoverMode }) {
  const svgRef = useRef(null);
  const W = 800;
  const H = 390;
  const margin = { top: 74, bottom: 52 };

  const xCost = 200;
  const xTime = 400;
  const xCo2 = 600;

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    const yCost = d3.scaleLinear().domain([0, scales.maxCost]).range([margin.top, H - margin.bottom]);
    const yTime = d3.scaleLinear().domain([0, scales.maxTime]).range([margin.top, H - margin.bottom]);
    const yCo2 = d3.scaleLinear().domain([0, scales.maxCo2]).range([margin.top, H - margin.bottom]);

    const costLblMap = resolveLabelY(
      modes.map((d) => ({ id: d.id, rawY: yCost(Math.min(scales.maxCost, d.costEUR)) })),
      24,
      margin.top - 4,
      H - margin.bottom + 4
    );
    const timeLblMap = resolveLabelY(
      modes.map((d) => ({ id: d.id, rawY: yTime(Math.min(scales.maxTime, d.minutes)) })),
      23,
      margin.top - 4,
      H - margin.bottom + 4
    );
    const co2LblMap = resolveLabelY(
      modes.map((d) => ({ id: d.id, rawY: yCo2(Math.min(scales.maxCo2, d.kgCO2e)) })),
      24,
      margin.top - 4,
      H - margin.bottom + 4
    );

    svg
      .select('.cost-limit-tick')
      .transition()
      .duration(200)
      .attr('transform', `translate(${xCost}, ${yCost(Math.min(scales.maxCost, budget))})`);

    svg
      .select('.time-limit-tick')
      .transition()
      .duration(200)
      .attr('transform', `translate(${xTime}, ${yTime(Math.min(scales.maxTime, time))})`);

    const lineGen = (d) =>
      `M ${xCost} ${yCost(Math.min(scales.maxCost, d.costEUR))} L ${xTime} ${yTime(Math.min(scales.maxTime, d.minutes))} L ${xCo2} ${yCo2(Math.min(scales.maxCo2, d.kgCO2e))}`;

    const getStroke = (d) => MODE_COLORS[d.id]?.fill || '#1C7C8C';
    const getTextColor = (d) => MODE_COLORS[d.id]?.text || '#02364B';

    const getOpacity = (d) => {
      if (hover) return hover === d.id ? 1 : 0.16;
      if (selected) return selected === d.id ? 1 : 0.35;
      return d.eligible ? 0.94 : 0.72;
    };

    const groups = svg.select('.slope-lines').selectAll('g.slope-mode').data(modes, (d) => d.id);
    groups.exit().remove();

    const enter = groups
      .enter()
      .append('g')
      .attr('class', 'slope-mode')
      .style('cursor', 'pointer');

    enter.append('path').attr('class', 'hit-line').attr('fill', 'none').attr('stroke', 'transparent').attr('stroke-width', 18);
    enter.append('path').attr('class', 'visible-line').attr('fill', 'none').attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round');
    enter.append('circle').attr('class', 'dot-cost').attr('r', 6).attr('stroke', '#FFFFFF').attr('stroke-width', 2);
    enter.append('circle').attr('class', 'dot-time').attr('r', 6).attr('stroke', '#FFFFFF').attr('stroke-width', 2);
    enter.append('circle').attr('class', 'dot-co2').attr('r', 6).attr('stroke', '#FFFFFF').attr('stroke-width', 2);

    const merged = enter.merge(groups);
    merged
      .on('click', (_, d) => onPickMode(d.id))
      .on('mouseenter', (_, d) => onHoverMode(d.id))
      .on('mouseleave', () => onHoverMode(null));

    merged.each(function (d) {
      if (d.id === hover || d.id === selected) d3.select(this).raise();
    });

    merged.select('path.hit-line').attr('d', lineGen);

    merged
      .select('path.visible-line')
      .transition()
      .duration(240)
      .attr('d', lineGen)
      .attr('stroke', getStroke)
      .attr('stroke-width', (d) => (hover === d.id || selected === d.id ? 4.5 : 3))
      .attr('stroke-dasharray', (d) => (d.eligible ? 'none' : '6 4'))
      .attr('opacity', getOpacity);

    merged
      .select('circle.dot-cost')
      .transition()
      .duration(240)
      .attr('cx', xCost)
      .attr('cy', (d) => yCost(Math.min(scales.maxCost, d.costEUR)))
      .attr('fill', getStroke)
      .attr('opacity', getOpacity);

    merged
      .select('circle.dot-time')
      .transition()
      .duration(240)
      .attr('cx', xTime)
      .attr('cy', (d) => yTime(Math.min(scales.maxTime, d.minutes)))
      .attr('fill', getStroke)
      .attr('opacity', getOpacity);

    merged
      .select('circle.dot-co2')
      .transition()
      .duration(240)
      .attr('cx', xCo2)
      .attr('cy', (d) => yCo2(Math.min(scales.maxCo2, d.kgCO2e)))
      .attr('fill', getStroke)
      .attr('opacity', getOpacity);

    const lblGroups = svg.select('.slope-labels').selectAll('g.slope-lbl').data(modes, (d) => d.id);
    lblGroups.exit().remove();

    const lEnter = lblGroups
      .enter()
      .append('g')
      .attr('class', 'slope-lbl')
      .style('cursor', 'pointer');

    lEnter.append('line').attr('class', 'ldr-left').attr('stroke-width', 1.1).attr('stroke-dasharray', '2 2');
    lEnter.append('line').attr('class', 'ldr-mid').attr('stroke-width', 1.1).attr('stroke-dasharray', '2 2');
    lEnter.append('line').attr('class', 'ldr-right').attr('stroke-width', 1.1).attr('stroke-dasharray', '2 2');

    lEnter.append('text').attr('class', 'lbl-left num').attr('text-anchor', 'end').attr('font-size', 11.5).attr('font-weight', 700);
    lEnter.append('rect').attr('class', 'mid-pill').attr('rx', 9).attr('height', 18).attr('fill', '#FFFFFF').attr('fill-opacity', 0.94);
    lEnter.append('text').attr('class', 'lbl-mid num').attr('text-anchor', 'start').attr('font-size', 10.6).attr('font-weight', 700);
    lEnter.append('text').attr('class', 'lbl-right num').attr('text-anchor', 'start').attr('font-size', 11.5).attr('font-weight', 700);

    const lMerged = lEnter.merge(lblGroups);
    lMerged
      .on('click', (_, d) => onPickMode(d.id))
      .on('mouseenter', (_, d) => onHoverMode(d.id))
      .on('mouseleave', () => onHoverMode(null));

    lMerged.each(function (d) {
      if (d.id === hover || d.id === selected) d3.select(this).raise();
    });

    lMerged
      .select('line.ldr-left')
      .transition()
      .duration(240)
      .attr('x1', xCost - 6)
      .attr('y1', (d) => yCost(Math.min(scales.maxCost, d.costEUR)))
      .attr('x2', xCost - 15)
      .attr('y2', (d) => costLblMap.get(d.id))
      .attr('stroke', getStroke)
      .attr('opacity', (d) => getOpacity(d) * 0.55);

    lMerged
      .select('line.ldr-mid')
      .transition()
      .duration(240)
      .attr('x1', xTime + 6)
      .attr('y1', (d) => yTime(Math.min(scales.maxTime, d.minutes)))
      .attr('x2', xTime + 13)
      .attr('y2', (d) => timeLblMap.get(d.id))
      .attr('stroke', getStroke)
      .attr('opacity', (d) => getOpacity(d) * 0.55);

    lMerged
      .select('line.ldr-right')
      .transition()
      .duration(240)
      .attr('x1', xCo2 + 6)
      .attr('y1', (d) => yCo2(Math.min(scales.maxCo2, d.kgCO2e)))
      .attr('x2', xCo2 + 15)
      .attr('y2', (d) => co2LblMap.get(d.id))
      .attr('stroke', getStroke)
      .attr('opacity', (d) => getOpacity(d) * 0.55);

    lMerged
      .select('text.lbl-left')
      .transition()
      .duration(240)
      .attr('x', xCost - 18)
      .attr('y', (d) => costLblMap.get(d.id) + 4)
      .attr('fill', getTextColor)
      .attr('opacity', getOpacity)
      .each(function (d) {
        const t = d3.select(this);
        t.text(null);
        if (!d.eligible) {
          t.append('tspan').attr('fill', '#8A4B0F').attr('font-size', 10).text('(over) ');
        }
        t.append('tspan').text(`${d.label} · ${eur(d.costEUR, mult)}`);
      });

    lMerged
      .select('rect.mid-pill')
      .transition()
      .duration(240)
      .attr('x', xTime + 12)
      .attr('y', (d) => timeLblMap.get(d.id) - 9)
      .attr('width', (d) => Math.max(46, fmtTime(d.minutes, mult).length * 6.8 + 12))
      .attr('stroke', (d) => MODE_COLORS[d.id]?.border || '#C9DEDE')
      .attr('stroke-width', 1.1)
      .attr('opacity', getOpacity);

    lMerged
      .select('text.lbl-mid')
      .transition()
      .duration(240)
      .attr('x', xTime + 18)
      .attr('y', (d) => timeLblMap.get(d.id) + 4)
      .attr('fill', getTextColor)
      .attr('opacity', getOpacity)
      .text((d) => fmtTime(d.minutes, mult));

    lMerged
      .select('text.lbl-right')
      .transition()
      .duration(240)
      .attr('x', xCo2 + 18)
      .attr('y', (d) => co2LblMap.get(d.id) + 4)
      .attr('fill', getTextColor)
      .attr('opacity', getOpacity)
      .each(function (d) {
        const t = d3.select(this);
        t.text(null);
        t.append('tspan').text(`${kg(d.kgCO2e, mult)} · ${d.label}`);
        if (!d.eligible) {
          t.append('tspan').attr('fill', '#8A4B0F').attr('font-size', 10).text(' (over)');
        }
      });
  }, [modes, scales, budget, time, mult, selected, hover, onPickMode, onHoverMode]);

  const hoveredMode = modes.find((m) => m.id === hover);
  const costLimitText = `Budget: ${eurCompact(budget, mult)}`;
  const costLimitW = Math.max(84, costLimitText.length * 6.0 + 16);
  const timeLimitText = `Limit: ${fmtTimeCompact(time, mult, true)}`;
  const timeLimitW = Math.max(84, timeLimitText.length * 6.0 + 16);

  return (
    <div style={{ background: '#FAFEFD', border: '1px solid var(--border)', borderRadius: '14px', padding: '12px' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '12.5px',
          color: 'var(--muted2)',
          marginBottom: '6px',
        }}
      >
        <span>
          <strong>Slopegraph:</strong> Higher = better (cheaper / faster / lower CO₂e). Dashed lines exceed your limits.
        </span>
        {hoveredMode && (
          <span className="num" style={{ fontWeight: 700, color: MODE_COLORS[hoveredMode.id]?.text || 'var(--navy)' }}>
            {hoveredMode.label}: {eur(hoveredMode.costEUR, mult)} · {fmtTime(hoveredMode.minutes, mult)} ·{' '}
            {kg(hoveredMode.kgCO2e, mult)} CO₂e
          </span>
        )}
      </div>

      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <g transform={`translate(${W / 2}, 10)`}>
          <rect x={-144} y={-8} width={288} height={20} rx={10} fill="#E4F4EC" stroke="#B7DFC9" />
          <text x={0} y={5.5} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#1F5E3B">
            ▲ BEST (lowest cost, shortest time, lowest CO₂e)
          </text>
        </g>

        <g transform={`translate(${W / 2}, ${H - 12})`}>
          <rect x={-144} y={-10} width={288} height={20} rx={10} fill="#FEF3E4" stroke="#EDD3B1" />
          <text x={0} y={3.5} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#8A4B0F">
            ▼ WORST (highest cost, longest time, highest CO₂e)
          </text>
        </g>

        {[
          { x: xCost, title: 'COST', topVal: eurCompact(0, mult), botVal: eurCompact(scales.maxCost, mult) },
          { x: xTime, title: 'TRAVEL TIME', topVal: fmtTimeCompact(0, mult, true), botVal: fmtTimeCompact(scales.maxTime, mult, true) },
          { x: xCo2, title: 'ESTIMATED CO₂e', topVal: kgCompact(0, mult), botVal: kgCompact(scales.maxCo2, mult) },
        ].map((ax) => (
          <g key={ax.title}>
            <text x={ax.x} y={40} textAnchor="middle" fontSize={13.5} fontWeight={700} fill="#02364B" letterSpacing=".05em">
              {ax.title}
            </text>
            <text x={ax.x} y={58} textAnchor="middle" fontSize={11} fontWeight={600} fill="#1F5E3B" className="num">
              {ax.topVal}
            </text>
            <line
              x1={ax.x}
              x2={ax.x}
              y1={margin.top}
              y2={H - margin.bottom}
              stroke="#C9DEDE"
              strokeWidth={2.2}
            />
            <text x={ax.x} y={H - margin.bottom + 18} textAnchor="middle" fontSize={11} fontWeight={600} fill="#8A4B0F" className="num">
              {ax.botVal}
            </text>
          </g>
        ))}

        <g className="cost-limit-tick">
          <line x1={-12} x2={12} y1={0} y2={0} stroke="#02364B" strokeWidth={2.2} strokeDasharray="3 2" />
          <rect x={14} y={-9} width={costLimitW} height={18} rx={4} fill="#02364B" />
          <text x={14 + costLimitW / 2} y={3.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#FFFFFF" className="num">
            {costLimitText}
          </text>
        </g>

        <g className="time-limit-tick">
          <line x1={-12} x2={12} y1={0} y2={0} stroke="#02364B" strokeWidth={2.2} strokeDasharray="3 2" />
          <rect x={-14 - timeLimitW} y={-9} width={timeLimitW} height={18} rx={4} fill="#02364B" />
          <text x={-14 - timeLimitW / 2} y={3.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#FFFFFF" className="num">
            {timeLimitText}
          </text>
        </g>

        <g className="slope-lines" />
        <g className="slope-labels" />
      </svg>
    </div>
  );
}

/* Interactive Weighted Ranking Bar (Persistent weights, dynamic scales & divider pill) */
function D3WeightedRankingView({
  modes,
  scales,
  budget,
  time,
  mult,
  weights,
  onWeightsChange,
  selected,
  hover,
  onPickMode,
  onHoverMode,
}) {
  const svgRef = useRef(null);

  const totalW = weights.cost + weights.time + weights.co2 || 1;
  const normW = {
    cost: weights.cost / totalW,
    time: weights.time / totalW,
    co2: weights.co2 / totalW,
  };

  const scored = modes.map((m) => {
    const cPart = normW.cost * Math.min(1, m.costEUR / scales.maxCost);
    const tPart = normW.time * Math.min(1, m.minutes / scales.maxTime);
    const ePart = normW.co2 * Math.min(1, m.kgCO2e / scales.maxCo2);
    const totalBurden = cPart + tPart + ePart;
    const matchScore = Math.max(0, Math.round((1 - totalBurden) * 100));
    return { ...m, cPart, tPart, ePart, totalBurden, matchScore };
  });

  const ranked = scored
    .slice()
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return a.totalBurden - b.totalBurden;
    })
    .map((m, idx) => ({ ...m, orderIdx: idx }));

  const eligCount = ranked.filter((m) => m.eligible).length;
  const hasOutOfLimit = eligCount < ranked.length;
  const topRaw = scored.slice().sort((a, b) => a.totalBurden - b.totalBurden)[0];
  const topFeasible = eligCount > 0 ? ranked[0] : null;

  const W = 680;
  const rowH = 60;
  const dividerGap = 36;
  const barX = 216;
  const maxBarW = 356;

  const getRowY = (m) => {
    if (hasOutOfLimit && !m.eligible) return m.orderIdx * rowH + dividerGap;
    return m.orderIdx * rowH;
  };

  const dividerY = eligCount * rowH + dividerGap / 2;
  const dividerText = `OUTSIDE YOUR LIMITS (${eurCompact(budget, 1)} · ${time} min)`;
  const dividerW = Math.max(240, dividerText.length * 6.3 + 28);
  const H = ranked.length * rowH + (hasOutOfLimit ? dividerGap : 0) + 10;

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    const xScale = d3.scaleLinear().domain([0, 1]).range([0, maxBarW]);

    const rows = svg.select('.rank-rows').selectAll('g.rank-row').data(ranked, (d) => d.id);
    rows.exit().remove();

    const enter = rows
      .enter()
      .append('g')
      .attr('class', 'rank-row')
      .style('cursor', 'pointer');

    enter
      .append('rect')
      .attr('class', 'row-bg')
      .attr('x', 0)
      .attr('y', 2)
      .attr('width', W)
      .attr('height', rowH - 8)
      .attr('rx', 12);

    enter.append('circle').attr('class', 'rank-badge').attr('cx', 25).attr('cy', (rowH - 4) / 2).attr('r', 13);
    enter
      .append('text')
      .attr('class', 'rank-num')
      .attr('x', 25)
      .attr('y', (rowH - 4) / 2 + 4)
      .attr('text-anchor', 'middle')
      .attr('font-size', 11.5)
      .attr('font-weight', 700);

    enter.append('circle').attr('class', 'mode-dot').attr('cx', 50).attr('cy', 22).attr('r', 5);

    enter
      .append('text')
      .attr('class', 'mode-lbl')
      .attr('x', 62)
      .attr('y', 26)
      .attr('font-size', 14.5)
      .attr('font-weight', 700)
      .attr('fill', '#02364B');

    enter
      .append('text')
      .attr('class', 'mode-meta')
      .attr('x', 62)
      .attr('y', 42)
      .attr('font-size', 10.5)
      .attr('font-weight', 700);

    enter
      .append('rect')
      .attr('x', barX)
      .attr('y', 17)
      .attr('width', maxBarW)
      .attr('height', 22)
      .attr('rx', 6)
      .attr('fill', '#EEF5F5');

    enter.append('rect').attr('class', 'seg-cost').attr('y', 17).attr('height', 22).attr('fill', '#02364B').attr('stroke', '#FFFFFF');
    enter.append('rect').attr('class', 'seg-time').attr('y', 17).attr('height', 22).attr('fill', '#2A8291').attr('stroke', '#FFFFFF');
    enter.append('rect').attr('class', 'seg-co2').attr('y', 17).attr('height', 22).attr('fill', '#8CC3BE').attr('stroke', '#FFFFFF');

    enter
      .append('text')
      .attr('class', 'score-lbl num')
      .attr('x', W - 14)
      .attr('y', (rowH - 4) / 2 + 4)
      .attr('text-anchor', 'end')
      .attr('font-size', 13)
      .attr('font-weight', 700);

    const merged = enter.merge(rows);
    merged
      .on('click', (_, d) => onPickMode(d.id))
      .on('mouseenter', (_, d) => onHoverMode(d.id))
      .on('mouseleave', () => onHoverMode(null));

    merged
      .transition()
      .duration(260)
      .attr('transform', (d) => `translate(0, ${getRowY(d)})`);

    merged
      .select('rect.row-bg')
      .attr('fill', (d) => {
        if (selected === d.id) return '#E8F5F3';
        if (hover === d.id) return '#F4FBFA';
        return d.eligible ? '#FFFFFF' : '#FFFBF5';
      })
      .attr('stroke', (d) => {
        if (selected === d.id) return '#02364B';
        if (hover === d.id) return '#9DBFC2';
        return d.eligible ? '#DCECEB' : '#E8BF90';
      })
      .attr('stroke-width', (d) => (selected === d.id ? 2 : 1.3))
      .attr('stroke-dasharray', (d) => (d.eligible ? 'none' : '5 4'));

    merged
      .select('circle.rank-badge')
      .attr('fill', (d) => {
        if (!d.eligible) return '#FEF3E4';
        return d.orderIdx === 0 ? '#02364B' : '#E0EFEE';
      })
      .attr('stroke', (d) => (d.eligible ? 'none' : '#D99E57'))
      .attr('stroke-width', (d) => (d.eligible ? 0 : 1.4))
      .attr('stroke-dasharray', (d) => (d.eligible ? 'none' : '3 2'));

    merged
      .select('text.rank-num')
      .attr('fill', (d) => {
        if (!d.eligible) return '#8A4B0F';
        return d.orderIdx === 0 ? '#FFFFFF' : '#02364B';
      })
      .text((d) => (d.eligible ? `#${d.orderIdx + 1}` : '—'));

    merged
      .select('circle.mode-dot')
      .attr('fill', (d) => MODE_COLORS[d.id]?.fill || '#1C7C8C')
      .attr('opacity', (d) => (d.eligible ? 1 : 0.72));

    merged
      .select('text.mode-lbl')
      .attr('fill', (d) => (d.eligible ? '#02364B' : '#546E78'))
      .text((d) => d.label);

    merged
      .select('text.mode-meta')
      .attr('fill', (d) => (d.eligible ? '#1F5E3B' : '#8A4B0F'))
      .text((d) => (d.eligible ? 'Fits both limits' : d.reason));

    const segOpacity = (d) => (d.eligible ? 1 : 0.5);

    merged
      .select('rect.seg-cost')
      .transition()
      .duration(240)
      .attr('x', barX)
      .attr('width', (d) => Math.max(0, xScale(d.cPart)))
      .attr('stroke-width', (d) => (d.cPart > 0.002 ? 0.8 : 0))
      .attr('opacity', segOpacity);

    merged
      .select('rect.seg-time')
      .transition()
      .duration(240)
      .attr('x', (d) => barX + xScale(d.cPart))
      .attr('width', (d) => Math.max(0, xScale(d.tPart)))
      .attr('stroke-width', (d) => (d.tPart > 0.002 ? 0.8 : 0))
      .attr('opacity', segOpacity);

    merged
      .select('rect.seg-co2')
      .transition()
      .duration(240)
      .attr('x', (d) => barX + xScale(d.cPart + d.tPart))
      .attr('width', (d) => Math.max(0, xScale(d.ePart)))
      .attr('stroke-width', (d) => (d.ePart > 0.002 ? 0.8 : 0))
      .attr('opacity', segOpacity);

    merged
      .select('text.score-lbl')
      .attr('fill', (d) => (d.eligible ? '#02364B' : '#8A4B0F'))
      .text((d) => `${d.matchScore}/100 pts`);
  }, [ranked, scales, weights, hasOutOfLimit, eligCount, selected, hover, onPickMode, onHoverMode]);

  const presets = [
    { label: 'Balanced', vals: { cost: 34, time: 33, co2: 33 } },
    { label: 'Budget-first', vals: { cost: 65, time: 20, co2: 15 } },
    { label: 'Time-first', vals: { cost: 15, time: 70, co2: 15 } },
    { label: 'Low-carbon', vals: { cost: 15, time: 15, co2: 70 } },
  ];

  const isPresetActive = (vals) =>
    weights.cost === vals.cost && weights.time === vals.time && weights.co2 === vals.co2;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          background: 'var(--tint)',
          borderRadius: '14px',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div>
            <div className="kicker">PERSONAL PRIORITY WEIGHTS</div>
            <div style={{ fontSize: '12.5px', color: 'var(--muted2)' }}>
              Modes that fit your limits are always ranked first. Shorter bars = lower burden.
            </div>
          </div>
          <div className="sortbar">
            {presets.map((p) => (
              <button
                key={p.label}
                aria-pressed={isPresetActive(p.vals)}
                onClick={() => onWeightsChange(p.vals)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
          {[
            { key: 'cost', label: 'Cost importance', color: '#02364B', pct: Math.round(normW.cost * 100) },
            { key: 'time', label: 'Time importance', color: '#2A8291', pct: Math.round(normW.time * 100) },
            { key: 'co2', label: 'CO₂e importance', color: '#4E8F8A', pct: Math.round(normW.co2 * 100) },
          ].map((item) => (
            <div
              key={item.key}
              style={{
                background: '#FFFFFF',
                borderRadius: '10px',
                padding: '7px 10px',
                border: '1px solid var(--border)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, color: item.color }}>
                <span>{item.label}</span>
                <span className="num">{item.pct}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                value={weights[item.key]}
                aria-label={item.label}
                onChange={(e) => onWeightsChange({ ...weights, [item.key]: Number(e.target.value) })}
                style={{ width: '100%', height: '22px', accentColor: item.color }}
              />
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 14px', fontSize: '11.5px', fontWeight: 700, color: 'var(--muted)' }}>
        <span>RANK &amp; MODE</span>
        <span>WEIGHTED BURDEN (SHORTER = BETTER)</span>
        <span>SCORE</span>
      </div>

      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        {hasOutOfLimit && (
          <g className="rank-divider" transform={`translate(0, ${dividerY})`}>
            <line x1={0} x2={W} y1={0} y2={0} stroke="#D99E57" strokeWidth={1.5} strokeDasharray="5 4" />
            <rect x={W / 2 - dividerW / 2} y={-10} width={dividerW} height={20} rx={10} fill="#FEF3E4" stroke="#E8BF90" />
            <text x={W / 2} y={3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#8A4B0F" className="num">
              {dividerText}
            </text>
          </g>
        )}
        <g className="rank-rows" />
      </svg>

      {topFeasible ? (
        <div style={{ fontSize: '13px', color: 'var(--muted2)', background: '#F4FBFA', padding: '10px 14px', borderRadius: '10px', border: '1px solid var(--border)' }}>
          <strong style={{ color: MODE_COLORS[topFeasible.id]?.text || 'var(--navy)' }}>
            #1 feasible match: {topFeasible.label}
          </strong>{' '}
          ({eur(topFeasible.costEUR, mult)} · {fmtTime(topFeasible.minutes, mult)} · {kg(topFeasible.kgCO2e, mult)} CO₂e).
          {topRaw && topRaw.id !== topFeasible.id && (
            <span style={{ color: 'var(--warn)' }}>
              {' '}({topRaw.label} scores {topRaw.matchScore}/100 raw, but is excluded: {topRaw.reason.toLowerCase()}.)
            </span>
          )}
        </div>
      ) : (
        <div style={{ fontSize: '13px', color: 'var(--warn)', background: 'var(--warn-bg)', padding: '10px 14px', borderRadius: '10px', border: '1px solid var(--warn-border)' }}>
          No mode fits your current limits. All modes above are ranked by raw score only.
        </div>
      )}
    </div>
  );
}

export default function ComparisonChart({
  computed,
  scales,
  budget,
  time,
  timeframe,
  daysPerWeek,
  weights,
  view,
  sort,
  selected,
  hover,
  locked = false,
  routeKm = 15,
  isLive = false,
  onTimeframeChange,
  onViewChange,
  onSortChange,
  onWeightsChange,
  onPickMode,
  onHoverMode,
  onReset,
  onWidenLimits,
}) {
  const timeframes = getTimeframes(daysPerWeek);
  const tf = getTimeframe(timeframe, daysPerWeek);
  const mult = tf.mult;
  const isAllView = view === 'all';

  const makeTicks = (maxVal, fmtCompactFn, unitSuffixAtEnd = false) => {
    const steps = isAllView ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
    return steps.map((p, idx) => [
      maxVal * p,
      fmtCompactFn(maxVal * p, unitSuffixAtEnd ? idx === steps.length - 1 : true),
    ]);
  };

  const METRICS = [
    {
      id: 'cost',
      label: 'Cost',
      unit: `€ ${tf.unit}`,
      max: scales.maxCost,
      get: (m) => m.costEUR,
      fmt: (v) => eur(v, mult),
      limit: budget,
      limitLabel: `Your budget: ${eur(budget, mult)}`,
      ticks: makeTicks(scales.maxCost, (v) => eurCompact(v, mult), false),
    },
    {
      id: 'time',
      label: 'Travel time',
      unit: mult === 1 ? 'minutes / trip' : `hours ${tf.unit}`,
      max: scales.maxTime,
      get: (m) => m.minutes,
      fmt: (v) => fmtTime(v, mult),
      limit: time,
      limitLabel: `Your limit: ${fmtTime(time, mult)}`,
      ticks: makeTicks(scales.maxTime, (v, withUnit) => fmtTimeCompact(v, mult, withUnit), isAllView),
    },
    {
      id: 'co2',
      label: 'Estimated CO₂e',
      unit: `kg CO₂e ${tf.unit}`,
      max: scales.maxCo2,
      get: (m) => m.kgCO2e,
      fmt: (v) => kg(v, mult),
      limit: null,
      limitLabel: 'No limit, for comparison',
      ticks: makeTicks(scales.maxCo2, (v, withUnit) => kgCompact(v, mult, withUnit), isAllView),
    },
  ];

  const shown = isAllView ? METRICS : METRICS.filter((m) => m.id === view);
  const cols = isAllView
    ? 'minmax(122px,168px) repeat(3,minmax(0,1fr))'
    : 'minmax(122px,168px) minmax(0,1fr)';

  const rows = [...computed.modes];
  if (sort === 'co2') rows.sort((a, b) => a.kgCO2e - b.kgCO2e);
  if (sort === 'cost') rows.sort((a, b) => a.costEUR - b.costEUR);
  if (sort === 'time') rows.sort((a, b) => a.minutes - b.minutes);

  const isCustomChart = view === 'map' || view === 'slope' || view === 'weighted';

  return (
    <section className="panel col-main" aria-labelledby="h-cmp" data-tour="panel-compare">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: '10px' }}>
        <div>
          <h2 id="h-cmp" style={{ fontSize: '18px' }}>Compare your options</h2>
          <p className="sub" style={{ fontSize: '13.5px' }}>
            {isLive ? `${routeKm} km live route` : '15 km benchmark'} · Switch views or timeframe.
          </p>
        </div>

        <div data-tour="control-timeframe" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--muted2)' }}>Timeframe:</span>
          <div className="seg" role="group" aria-label="Time horizon">
            {timeframes.map((t) => (
              <button
                key={t.id}
                aria-pressed={timeframe === t.id}
                onClick={() => onTimeframeChange(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div className="seg" role="group" aria-label="Visualization mode">
            {[
              ['all', 'All metrics'],
              ['slope', 'Slopegraph'],
              ['weighted', 'Weighted Rank'],
              ['map', '2D Trade-off Map'],
              ['cost', 'Cost'],
              ['time', 'Time'],
              ['co2', 'CO₂e'],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-pressed={view === id}
                disabled={locked && view !== id}
                onClick={() => onViewChange(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {!isCustomChart && (
            <div className="sortbar">
              <span style={{ fontWeight: 600, color: 'var(--muted2)' }}>Order:</span>
              {[
                ['fixed', 'Fixed'],
                ['co2', 'Lowest CO₂e'],
                ['cost', 'Lowest cost'],
                ['time', 'Fastest'],
              ].map(([id, label]) => (
                <button key={id} aria-pressed={sort === id} onClick={() => onSortChange(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {computed.n === 0 && (
        <div className="banner" role="status">
          <div style={{ flex: '1 1 240px' }}>
            <div style={{ fontWeight: 700, fontSize: '14px' }}>No option fits both limits.</div>
            <div style={{ fontSize: '13px' }}>
              Raise budget or travel time to include options. All modes stay visible for comparison.
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button className="btn btn-primary" onClick={onWidenLimits} style={{ minHeight: '36px', fontSize: '13px' }}>
              Widen limits to fit all
            </button>
            <button className="btn" onClick={onReset} style={{ minHeight: '36px', fontSize: '13px' }}>
              Reset filters
            </button>
          </div>
        </div>
      )}

      {view === 'slope' ? (
        <D3SlopegraphView
          modes={computed.modes}
          scales={scales}
          budget={budget}
          time={time}
          mult={mult}
          selected={selected}
          hover={hover}
          onPickMode={onPickMode}
          onHoverMode={onHoverMode}
        />
      ) : view === 'weighted' ? (
        <D3WeightedRankingView
          modes={computed.modes}
          scales={scales}
          budget={budget}
          time={time}
          mult={mult}
          weights={weights}
          onWeightsChange={onWeightsChange}
          selected={selected}
          hover={hover}
          onPickMode={onPickMode}
          onHoverMode={onHoverMode}
        />
      ) : view === 'map' ? (
        <D3TradeoffScatter
          modes={computed.modes}
          scales={scales}
          tf={tf}
          budget={budget}
          time={time}
          selected={selected}
          hover={hover}
          onPickMode={onPickMode}
          onHoverMode={onHoverMode}
        />
      ) : (
        <>
          <div className="grid colhead" style={{ gridTemplateColumns: cols, alignItems: 'end', padding: '0 12px' }}>
            <div style={{ fontSize: '11.5px', fontWeight: 700, letterSpacing: '.08em', color: 'var(--muted)' }}>MODE</div>
            {shown.map((mt) => (
              <div key={mt.id} style={{ minWidth: 0 }}>
                <div className="t">{mt.label}</div>
                <div className="u">{mt.unit}</div>
                <div className="l num" style={{ color: mt.limit !== null ? 'var(--navy)' : 'var(--muted)' }}>
                  {mt.limit !== null && <span className="dash" />}
                  {mt.limitLabel}
                </div>
              </div>
            ))}
          </div>

          <div className="rows">
            {rows.map((m, i) => {
              const isSel = selected === m.id;
              const isHover = hover === m.id;
              const mc = MODE_COLORS[m.id];
              const tipPos = i >= 2 ? { bottom: 'calc(100% - 6px)' } : { top: 'calc(100% - 6px)' };

              return (
                <button
                  key={m.id}
                  className={`row grid ${isSel ? 'is-sel' : ''} ${isHover ? 'is-hover' : ''}`}
                  style={{
                    gridTemplateColumns: cols,
                    borderColor: isSel ? mc.fill : isHover ? mc.border : 'var(--border)',
                    boxShadow: isSel ? `inset 4px 0 0 ${mc.fill}, 0 4px 14px rgba(2,54,75,0.08)` : undefined,
                  }}
                  aria-pressed={isSel}
                  onClick={() => onPickMode(m.id)}
                  onMouseEnter={() => onHoverMode(m.id)}
                  onMouseLeave={() => onHoverMode(null)}
                >
                  <div className="mode">
                    <span
                      className="mode-ic"
                      style={{
                        background: isSel ? mc.fill : mc.soft,
                        color: isSel ? '#FFFFFF' : mc.text,
                        border: `1.5px solid ${isSel ? mc.fill : mc.border}`,
                      }}
                    >
                      <SvgIcon d={ICON[m.id]} size={20} />
                    </span>
                    <span style={{ minWidth: 0 }}>
                      <span className="mode-name">{m.label}</span>
                      <span className="mode-st" style={{ color: m.eligible ? 'var(--ok)' : 'var(--warn)' }}>
                        <SvgIcon d={m.eligible ? OK_PATH : NO_PATH} size={11} sw={3} />
                        {m.eligible ? 'Fits both limits' : m.reason}
                      </span>
                    </span>
                  </div>

                  {shown.map((mt) => {
                    const v = mt.get(m);
                    const over = mt.limit !== null && v > mt.limit + 1e-9;
                    return (
                      <div key={mt.id} className="cell">
                        <div className="cell-v">
                          <span className="v num" style={{ color: over ? 'var(--warn)' : 'var(--ink)' }}>
                            {mt.fmt(v)}
                          </span>
                          {over && <span className="over-tag">OVER LIMIT</span>}
                          {mt.id === 'co2' && m.id === 'bicycle' && (
                            <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>direct*</span>
                          )}
                        </div>
                        <D3MetricBar
                          value={v}
                          max={mt.max}
                          limit={mt.limit}
                          over={over}
                          eligible={m.eligible}
                          selected={isSel}
                          color={mc.fill}
                          patternId={`${m.id}-${mt.id}`}
                        />
                      </div>
                    );
                  })}

                  <div className="tip num" role="tooltip" style={tipPos}>
                    <div className="k">{m.label.toUpperCase()} ({tf.label.toUpperCase()})</div>
                    <div className="g">
                      <span>Cost</span><span>{eur(m.costEUR, mult)} {tf.unit}</span>
                      <span>Travel time</span><span>{fmtTime(m.minutes, mult)} {tf.unit}</span>
                      <span>Estimated emissions</span><span>{kg(m.kgCO2e, mult)} CO₂e</span>
                      <span>Status</span>
                      <span>{m.eligible ? 'Within your limits' : `${m.reason} (${eur(budget)}/trip, ${time} min/trip)`}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid" style={{ gridTemplateColumns: cols, padding: '0 14px' }} aria-hidden="true">
            <div />
            {shown.map((mt) => (
              <div key={mt.id} className="axis num">
                {mt.ticks.map(([val, label], j) => (
                  <span
                    key={val}
                    style={{
                      left: `${(val / mt.max) * 100}%`,
                      transform: `translateX(${j === 0 ? '0' : j === mt.ticks.length - 1 ? '-100%' : '-50%'})`,
                    }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      <div className="legend">
        {['car', 'train', 'bus', 'bicycle'].map((id) => (
          <span key={id}>
            <span className="sw-dot" style={{ background: MODE_COLORS[id].fill }} />
            {id.charAt(0).toUpperCase() + id.slice(1)}
          </span>
        ))}
        <span style={{ color: '#C9DEDE' }} aria-hidden="true">|</span>
        {view === 'weighted' ? (
          <>
            <span><span className="sw" style={{ background: '#02364B' }} />Cost burden</span>
            <span><span className="sw" style={{ background: '#2A8291' }} />Time burden</span>
            <span><span className="sw" style={{ background: '#8CC3BE' }} />CO₂e burden</span>
          </>
        ) : view === 'slope' ? (
          <>
            <span><span className="line-sw solid" />Fits both limits</span>
            <span><span className="line-sw dashed" />Over a limit</span>
            <span><span className="dash" />Active limit</span>
          </>
        ) : view === 'map' ? (
          <>
            <span><span className="sw" style={{ background: '#E4F4EC', border: '1px solid #B7DFC9' }} />Fits both limits</span>
            <span><span className="ring-sw over" />Over a limit</span>
            <span><span className="ring-sw pareto" />Pareto optimal (★)</span>
          </>
        ) : (
          <>
            <span><span className="sw stripes" />Over this limit</span>
            <span><span className="dash" />Your limit</span>
          </>
        )}
      </div>
    </section>
  );
}