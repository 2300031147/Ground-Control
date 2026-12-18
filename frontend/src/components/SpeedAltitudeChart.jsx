import React from 'react';

export default function SpeedAltitudeChart({ series, live }) {
  if(live&&series.length<2)return <div className="glass-panel hud-chart-card">Waiting for speed and altitude</div>;
  const width = 290;
  const height = 130;
  const padLeft = 24;
  const padRight = 36;
  const padTop = 10;
  const padBottom = 20;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minAlt=live?Math.min(0,...series.map(p=>Math.floor(p.alt/3)*3)):0;
  const maxAlt = live?Math.max(3,...series.map(p=>Math.ceil(p.alt/3)*3)):12; // 12K scale
  const maxSpeed = live?Math.max(3,...series.map(p=>Math.ceil(p.speed/3)*3)):900; // 900 kts scale

  const xAt = (idx) =>
    padLeft + (idx / Math.max(1, series.length - 1)) * plotW;
  const yAlt = (val) =>
    padTop + plotH - ((Math.min(maxAlt, Math.max(minAlt, val))-minAlt) / (maxAlt-minAlt)) * plotH;
  const ySpeed = (val) =>
    padTop + plotH - (Math.min(maxSpeed, Math.max(0, val)) / maxSpeed) * plotH;

  const altPath = series
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAlt(pt.alt).toFixed(1)}`)
    .join(' ');
  const altArea = `${altPath} L ${xAt(series.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const speedPath = series
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${ySpeed(pt.speed).toFixed(1)}`)
    .join(' ');
  const speedArea = `${speedPath} L ${xAt(series.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const yLabelsLeft = live?[0,1,2,3].map(i=>(minAlt+i*(maxAlt-minAlt)/3)+'m'):['0', '4K', '8K', '12K'];
  const yLabelsRight = live?[0,1,2,3].map(i=>i*maxSpeed/3+' m/s'):['0 kts', '300 kts', '600 kts', '900 kts'];
  const xTicks = live?[0,.5,1].map(f=>new Date(series[Math.round(f*(series.length-1))].time).toTimeString().slice(0,8)):['18:00', '18:30', '19:00', '19:30', '20:00', 'Now'];

  return (
    <div className="glass-panel hud-chart-card tabular" aria-label="Speed & Altitude Telemetry Graph">
      <div className="hud-chart-title">Speed &amp; altitude graph</div>
      <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} style={{ overflow: 'visible' }}>
        <defs>
          <linearGradient id="altAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(217, 78, 40, 0.25)" />
            <stop offset="100%" stopColor="rgba(217, 78, 40, 0.0)" />
          </linearGradient>
          <linearGradient id="spdAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(59, 130, 246, 0.22)" />
            <stop offset="100%" stopColor="rgba(59, 130, 246, 0.0)" />
          </linearGradient>
        </defs>

        {/* Horizontal Gridlines & Left/Right Labels */}
        {yLabelsLeft.map((lbl, idx) => {
          const y = padTop + plotH - (idx / 3) * plotH;
          return (
            <g key={lbl}>
              <line
                x1={padLeft}
                y1={y}
                x2={padLeft + plotW}
                y2={y}
                stroke="var(--chart-grid)"
                strokeWidth="0.8"
              />
              <text x={padLeft - 4} y={y + 3} textAnchor="end" fill="var(--text-muted)" fontSize="8">
                {lbl}
              </text>
              <text x={padLeft + plotW + 5} y={y + 3} textAnchor="start" fill="var(--text-muted)" fontSize="8">
                {yLabelsRight[idx]}
              </text>
            </g>
          );
        })}

        {/* Vertical Gridlines & Time Axis */}
        {xTicks.map((lbl, idx) => {
          const x = padLeft + (idx / (xTicks.length - 1)) * plotW;
          return (
            <g key={lbl}>
              <line
                x1={x}
                y1={padTop}
                x2={x}
                y2={padTop + plotH}
                stroke="var(--chart-grid-v)"
                strokeWidth="0.7"
              />
              <text x={x} y={padTop + plotH + 13} textAnchor="middle" fill="var(--text-secondary)" fontSize="8">
                {lbl}
              </text>
            </g>
          );
        })}

        {/* Area fills */}
        <path d={altArea} fill="url(#altAreaGrad)" />
        <path d={speedArea} fill="url(#spdAreaGrad)" />

        {/* Telemetry Curves */}
        <path
          d={altPath}
          fill="none"
          stroke="#D94E28"
          strokeWidth="1.4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d={speedPath}
          fill="none"
          stroke="#3B82F6"
          strokeWidth="1.4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
