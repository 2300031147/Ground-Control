import { z } from 'zod';
import { GcsError } from '../../models/index.js';

type Point = [number,number];
const coordinate = z.tuple([z.number().min(-85).max(85),z.number().min(-180).max(180)]);
const length = z.number().min(0.1).max(10000);
const angle = z.number().min(0).lt(360);
export const patternSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind:z.literal('survey'), polygon:z.array(coordinate).min(3).max(256), spacingM:length,
    headingDeg:angle, altitudeM:length }),
  z.strictObject({ kind:z.literal('corridor'), centerline:z.array(coordinate).min(2).max(256),
    widthM:length, spacingM:length, altitudeM:length }),
  z.strictObject({ kind:z.literal('structure'), perimeter:z.array(coordinate).min(3).max(256),
    bottomM:length, topM:length, layerSpacingM:length }),
  z.strictObject({ kind:z.literal('landing'), touchdown:coordinate, headingDeg:angle,
    approachDistanceM:length, approachHeightM:length }),
]);

function invalid(message: string): never { throw new GcsError('VALIDATION_ERROR',message); }
function subtract(a: Point,b: Point): Point { return [a[0]-b[0],a[1]-b[1]]; }
function cross(a: Point,b: Point) { return a[0]*b[1]-a[1]*b[0]; }
function convex(points: Point[]) {
  let sign = 0;
  for (let i=0;i<points.length;i++) {
    const a = points[i]!, edge = subtract(points[(i+1)%points.length]!,a);
    if (Math.hypot(...edge) < 0.1) invalid('Repeated or indistinguishable vertex');
    for (const p of points) {
      const area = cross(edge,subtract(p,a));
      if (Math.abs(area) < 1e-6) continue;
      if (sign && Math.sign(area) !== sign) invalid('Provide a convex perimeter without crossings');
      sign = Math.sign(area);
    }
  }
  if (!sign) invalid('Degenerate polygon');
}

// Geometry only. Transit, terrain, obstacle avoidance and vehicle turn limits require separate planning.
export function previewPattern(input: unknown) {
  const spec = patternSchema.parse(input);
  const origin = spec.kind === 'survey' ? spec.polygon[0]! : spec.kind === 'corridor' ? spec.centerline[0]! :
    spec.kind === 'structure' ? spec.perimeter[0]! : spec.touchdown;
  const rad = Math.PI / 180, north = 6371008.8 * rad, east = north * Math.cos(origin[0]*rad);
  const local = (p: Point): Point => {
    const xy: Point = [(p[1]-origin[1])*east, (p[0]-origin[0])*north];
    if (Math.hypot(...xy)>10000) invalid('Local geometry exceeds 10 km or crosses the antimeridian');
    return xy;
  };
  const legs: Array<Array<[number,number,number]>> = [];
  let distanceM = 0, total = 0;
  function leg(points: Point[], h: number) {
    total += points.length;
    if (total>10000) invalid('Pattern exceeds 10,000 vertices');
    if (legs.length%2 && spec.kind !== 'landing') points.reverse();
    legs.push(points.map(([x,y],i) => {
      if (i) distanceM += Math.hypot(...subtract([x,y],points[i-1]!));
      const lat=origin[0]+y/north, lon=origin[1]+x/east;
      if (Math.abs(lon)>180 || Math.abs(lat)>85) invalid('Unsupported projection boundary');
      return [lat,lon,h];
    }));
  }
  if (spec.kind === 'survey') {
    const {sin,cos} = Math, a = spec.headingDeg*rad;
    const points = spec.polygon.map(local);
    convex(points);
    const swept = points.map(([x,y]) => [x*cos(a)-y*sin(a),x*sin(a)+y*cos(a)] as Point);
    const xs = swept.map(p=>p[0]), start = Math.min(...xs), width = Math.max(...xs)-start;
    const rows = Math.ceil(width/spec.spacingM);
    if (rows>5000) invalid('Too many survey lines');
    for (let i=0;i<rows;i++) {
      const x = start + width*(i+0.5)/rows;
      const hits:number[] = [];
      swept.forEach(([u,v],j)=>{
        const [w,z] = swept[(j+1)%swept.length]!;
        if ((u<=x && x<w) || (w<=x && x<u)) hits.push(v+(z-v)*(x-u)/(w-u));
      });
      if (hits.length!==2) invalid('Ambiguous survey intersections');
      leg(hits.sort((u,v)=>u-v).map(y=>[x*cos(a)+y*sin(a),-x*sin(a)+y*cos(a)]),spec.altitudeM);
    }
  } else if (spec.kind === 'corridor') {
    const line = spec.centerline.map(local);
    const normals = line.slice(1).map((p,i):Point=>{
      const [x,y] = subtract(p,line[i]!), len=Math.hypot(x,y);
      if (len<0.1) invalid('Duplicate centerline vertex');
      return [-y/len,x/len];
    });
    const rows = Math.ceil(spec.widthM/spec.spacingM);
    if (rows*line.length>10000) invalid('Too many corridor points');
    for(let j=0;j<rows;j++) {
      const offset=spec.widthM*((j+0.5)/rows-0.5);
      leg(line.map(([x,y],i)=>{
        const a=normals[Math.max(0,i-1)]!, b=normals[Math.min(i,normals.length-1)]!;
        const divisor=1+a[0]*b[0]+a[1]*b[1];
        if (divisor<0.25) invalid('Corridor turn too sharp');
        return [x+offset*(a[0]+b[0])/divisor,y+offset*(a[1]+b[1])/divisor];
      }),spec.altitudeM);
    }
  } else if (spec.kind === 'structure') {
    const points = spec.perimeter.map(local);
    convex(points);
    if (spec.topM<spec.bottomM) invalid('Inverted structure height');
    const layers = Math.ceil((spec.topM-spec.bottomM)/spec.layerSpacingM);
    for(let i=0;i<=layers;i++) leg([...points,points[0]!],spec.bottomM+(spec.topM-spec.bottomM)*i/Math.max(1,layers));
  } else {
    const a=spec.headingDeg*rad;
    leg([[-spec.approachDistanceM*Math.sin(a),-spec.approachDistanceM*Math.cos(a)],[0,0]],spec.approachHeightM);
    legs[0]![1]![2]=0;
  }
  return { kind:spec.kind, previewOnly:true, legs, horizontalLegDistanceM:distanceM, vertices:total };
}
