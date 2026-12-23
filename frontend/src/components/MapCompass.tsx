import React from 'react';

interface Props {
  heading: number | null | undefined;
  onResetCenter: () => void;
}

export default function MapCompass({ heading, onResetCenter }: Props) {
  const degrees = heading != null && Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : null;
  const label = degrees === null ? 'Heading unavailable' : 'Heading ' + (Math.round(degrees) % 360) + '°';
  return (
    <button className="glass-panel compass-widget tabular" type="button" onClick={onResetCenter}
      title={label + ' · Recenter map'} aria-label={label + ' · Recenter map'}>
      <svg viewBox="-50 -50 100 100" aria-hidden="true" textAnchor="middle" fill="#eef4fc">
        {Array.from({ length: 36 }, (_, i) => (
          <path key={i} transform={`rotate(${i * 10})`} d={i % 3 ? 'M0 -47v3' : 'M0 -47v5'}
            stroke={i % 3 ? '#8592a5' : '#edf4ff'} strokeWidth="1.3" />
        ))}
        <g fontSize="11" fontWeight="700">
          <text y="-30" fill="#ff7777">N</text>
          <text x="35" y="4">E</text>
          <text y="39">S</text>
          <text x="-35" y="4">W</text>
        </g>
        {degrees !== null && (
          <g transform={`rotate(${degrees})`}>
            <path fill="#55bcff" d="M0 -28L-7 -14L0 -17L7 -14Z" />
            <path fill="#8395ac" d="M0 26L-4 17H4Z" />
          </g>
        )}
        <text y="5" fontSize="15" fontWeight="650">{degrees === null ? '—' : (Math.round(degrees) % 360) + '°'}</text>
      </svg>
    </button>
  );
}
