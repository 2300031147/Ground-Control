import React from 'react';
import type { Snapshot } from '../contracts.ts';
import { current } from '../api/useFlightData.ts';

function reading(n: number | undefined, digits = 1) {
  return n != null && Number.isFinite(n) ? n.toFixed(digits) : '—';
}

export default function MapInstrument({ snapshot, imperial }: { snapshot: Snapshot | null; imperial: boolean }) {
  const attitude = current(snapshot?.flight.attitude);
  const roll = attitude?.rollDeg;
  const pitch = attitude?.pitchDeg;
  const valid = Number.isFinite(roll) && Number.isFinite(pitch);
  const pressure = current(snapshot?.pressure?.[0])?.absPressureHpa;
  const relative = current(snapshot?.flight.globalPosition)?.relativeAltM;
  const alt = Number.isFinite(relative) ? relative * (imperial ? 3.28084 : 1) : undefined;
  const baro = reading(pressure > 0 ? pressure : undefined);
  const height = reading(alt) + (imperial ? ' ft' : ' m');
  const angles = valid ? 'Roll ' + reading(roll) + '° · Pitch ' + reading(pitch) + '°' : 'Attitude unavailable';
  return (
    <div className="map-instrument tabular">
      <svg
        viewBox="-100 -100 200 200"
        role="img"
        aria-label={angles + ' · Barometer ' + baro + ' hPa · Relative altitude ' + height}
      >
        <title>{angles}</title>
        <circle r="98" fill="#101621" stroke="#ffffff56" strokeWidth="1.5" />
        <defs>
          <clipPath id="map-horizon">
            <circle r="90" />
          </clipPath>
        </defs>
        <g clipPath="url(#map-horizon)" fill="white" textAnchor="middle">
          {valid ? (
            <>
              <g transform={`rotate(${-roll}) translate(0 ${pitch * 1.8})`}>
                <rect x="-280" y="-280" width="560" height="280" fill="#24689f" />
                <rect x="-280" width="560" height="280" fill="#865839" />
                <path d="M-110 0H110" stroke="white" strokeWidth="1.6" />
                {Array.from({ length: 37 }, (_, i) => (18 - i) * 5)
                  .filter(Boolean)
                  .map((deg) => (
                    <g key={deg} transform={`translate(0 ${-deg * 1.8})`}>
                      <path d={deg % 10 ? 'M-9 0H9' : 'M-19 0H19'} stroke="white" />
                      {deg % 10 === 0 && (
                        <text x="31" y="3" fontSize="9">
                          {deg}
                        </text>
                      )}
                    </g>
                  ))}
              </g>
              {[-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].map((tick) => (
                <path
                  key={tick}
                  transform={`rotate(${tick})`}
                  d={tick % 30 ? 'M0 -89v5' : 'M0 -89v10'}
                  stroke="white"
                  strokeWidth="2"
                />
              ))}
              <path d="M0 -88L-5 -77H5Z" fill="#ffdc68" transform={`rotate(${-roll})`} />
              <path
                d="M-61 0H-23L-17 7 M17 7L23 0H61 M-7 3L0 -3L7 3"
                fill="none"
                stroke="#ffdc68"
                strokeWidth="4"
                strokeLinejoin="round"
              />
            </>
          ) : (
            <text fontSize="12" y="4" fill="#b5c5d8">
              Attitude unavailable
            </text>
          )}
          <g fontSize="12" fontWeight="600">
            <rect x="-51" y="-66" width="102" height="21" rx="6" fill="#0c1421dc" />
            <text y="-51">{baro} hPa</text>
            <rect x="-62" y="43" width="124" height="23" rx="6" fill="#0c1421dc" />
            <text y="59">REL {height}</text>
          </g>
        </g>
      </svg>
    </div>
  );
}
