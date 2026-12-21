import { it, expect } from 'vitest';
import { landingCheck } from '../../src/services/missions/landing.js';
import type { MissionPlan } from '../../src/services/missions/index.js';

function example(px: boolean, extra: Record<string, number> = {}) {
  const params = {
    ...(px
      ? { FW_AIRSPD_TRIM: 10, VT_B_DEC_MSS: 2, VT_B_TRANS_DUR: 10, MPC_XY_CRUISE: 5, NAV_ACC_RAD: 10 }
      : { Q_ENABLE: 1, Q_OPTIONS: 0, RTL_AUTOLAND: 0, AIRSPEED_CRUISE: 25, Q_TRANS_DECEL: 2, WP_RADIUS: 90 }),
    ...extra,
  };
  const session = {
    identity: { firmwareFamily: px ? 'px4' : 'ardupilot', mavType: px ? 22 : 1 },
    parameterCache: new Map(Object.entries(params).map(([k, value]) => [k, { value }])),
  } as unknown as Parameters<typeof landingCheck>[1];
  const plan: MissionPlan = {
    type: 'mission',
    items: (px ? [189, 16, 85] : [16, 85]).map((command, seq) => ({
      seq,
      command,
      frame: 3,
      autocontinue: true,
      current: false,
      param1: 0,
      param2: 0,
      param3: 0,
      param4: null,
      latDeg: command === 85 ? 0 : 0.006,
      lonDeg: 0,
      altM: command === 85 ? 0 : 60,
    })),
  };
  return { plan, check: () => landingCheck(plan, session) };
}
for (const px of [true, false]) {
  it('checks transition geometry and descent on ' + (px ? 'PX4' : 'QuadPlane'), () => {
    const { plan, check } = example(px);
    expect(check()).toContain('VTOL approach');
    const approach = plan.items.at(-2)!,
      pad = plan.items.at(-1)!;
    approach.latDeg = 0.0001;
    expect(check).toThrow(/transition distance/);
    approach.latDeg = 0.006;
    pad.altM = 2;
    expect(check).toThrow(/home elevation/);
    pad.altM = 0;
    pad.frame = 10;
    expect(check).toThrow(/relative/);
    pad.frame = 3;
    pad.command = 21;
    expect(check).toThrow(/VTOL_LAND/);
    pad.command = 85;
    plan.items.push({ ...pad });
    expect(check).toThrow(/terminal/);
  });
}
it('rejects unsupported QuadPlane configurations and PX4 timeouts', () => {
  expect(example(false, { Q_ENABLE: 0 }).check).toThrow(/enabled/);
  for (const Q_OPTIONS of [16, 65552]) expect(example(false, { Q_OPTIONS }).check).toThrow(/Q_OPTIONS/);
  expect(example(false, { RTL_AUTOLAND: 1 }).check).toThrow(/LAND_START/);
  expect(example(true, { VT_B_TRANS_DUR: 1 }).check).toThrow(/time out/);
  expect(example(true, { VT_B_DEC_MSS: 0 }).check).toThrow(/VT_B_DEC_MSS/);
});
it('checks early transitions and QuadPlane fixed-wing orbit constraints',()=>{
 expect(example(false,{Q_OPTIONS:65536,Q_WP_SPD:5}).check()).toContain('early VTOL');
 const orbit=example(false,{Q_OPTIONS:16,Q_FW_LND_APR_RAD:90,ROLL_LIMIT_DEG:45});
 orbit.plan.items.at(-1)!.altM=40;
 expect(orbit.check()).toContain('orbit radius 90');
 orbit.plan.items[0]!.latDeg=.003;
 expect(orbit.check).toThrow(/orbit/);
 const tight=example(false,{Q_OPTIONS:16,Q_FW_LND_APR_RAD:10,ROLL_LIMIT_DEG:45});
 tight.plan.items.at(-1)!.altM=30;
 expect(tight.check).toThrow(/tight/);
});
it('applies aircraft wind limits and reserved distance before VTOL transition',()=>{
 for(const px of [true,false]){
 const {plan,check}=example(px)
 const limits={tailwindMps:1,crosswindMps:2,maxCrosswindMps:5,maxTailwindMps:3,reserveM:5}
 plan.landingEnvelope=limits
 expect(check()).toContain('VTOL')
 limits.tailwindMps=4
 expect(check).toThrow(/Tailwind/)
 limits.tailwindMps=1;limits.crosswindMps=6
 expect(check).toThrow(/Crosswind/)
 limits.crosswindMps=2;limits.reserveM=10000
 expect(check).toThrow(/Reserve/)
 }
})
it('rejects a fixed-wing descent inside the configured flare window and legacy sink violations',()=>{
 const {plan}=example(false)
 plan.items[1]!.command=21
 const p=new Map([['TRIM_ARSPD_CM',{value:2000}],['TECS_SINK_MAX',{value:2}],['LAND_FLARE_SEC',{value:3}]])
 const session={identity:{firmwareFamily:'ardupilot',mavType:1},parameterCache:p} as unknown as Parameters<typeof landingCheck>[1]
 expect(landingCheck(plan,session)).toContain('approach')
 p.set('LAND_FLARE_SEC',{value:35})
 expect(()=>landingCheck(plan,session)).toThrow(/flare/)
 p.set('LAND_FLARE_SEC',{value:3})
 plan.landingEnvelope={tailwindMps:4,maxTailwindMps:5,crosswindMps:0,maxCrosswindMps:3,reserveM:5}
 expect(()=>landingCheck(plan,session)).toThrow(/TECS_SINK_MAX/)
})
