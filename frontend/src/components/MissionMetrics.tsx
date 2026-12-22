import React from 'react';
import { formatTime } from '../planning/mission.ts';
import { routeMetrics, type Waypoint } from '../planning/routeMetrics.ts';
import { fmt } from './Tools.tsx';
interface Props {
  items: Waypoint[];
  index: number;
  homePoint: Waypoint;
  speedMps: number;
  averageCurrentA: number;
}
export function MissionMetrics({ items, index, homePoint, speedMps, averageCurrentA }: Props) {
  const { point, altDiff, azimuth, segDist, gradient, length, seconds, maxTelemDist } = routeMetrics(
    items,
    index,
    homePoint,
    speedMps,
  );
  return (
    <div className="qgc-toolbar-groups">
      <div className="qgc-toolbar-group">
        <span className="qgc-toolbar-group-title">
          {point ? `Selected Waypoint (${index + 1})` : 'Selected Waypoint'}
        </span>
        <div className="qgc-toolbar-metrics">
          <span>
            Alt diff
            <strong>
              {altDiff >= 0 ? '+' : ''}
              {fmt(altDiff, 1)} m
            </strong>
          </span>
          <span>
            Azimuth<strong>{Math.round(azimuth)}°</strong>
          </span>
          <span>
            Distance<strong>{fmt(segDist, 1)} m</strong>
          </span>
          <span>
            Gradient<strong>{fmt(gradient, 0)}%</strong>
          </span>
        </div>
      </div>

      <div className="qgc-toolbar-divider" />

      <div className="qgc-toolbar-group">
        <span className="qgc-toolbar-group-title">Total Mission</span>
        <div className="qgc-toolbar-metrics">
          <span>
            Distance<strong>{fmt(length, 0)} m</strong>
          </span>
          <span>
            Time<strong>{formatTime(seconds)}</strong>
          </span>
          <span>
            Max telem<strong>{fmt(maxTelemDist, 0)} m</strong>
          </span>
          {averageCurrentA > 0 && seconds ? (
            <span>
              Est. draw<strong>{fmt((seconds * averageCurrentA) / 3.6, 0)} mAh</strong>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
