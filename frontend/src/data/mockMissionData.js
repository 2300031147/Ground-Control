export const SITES = [
  { id: 'surat', name: 'Surat', lat: 21.1702, lon: 72.8311, tempC: 13, precipPct: 23, humidityPct: 55 },
  { id: 'ahmedabad', name: 'Ahmedabad', lat: 23.0225, lon: 72.5714, tempC: 19, precipPct: 8, humidityPct: 41 },
  { id: 'bengaluru', name: 'Bengaluru', lat: 12.9716, lon: 77.5946, tempC: 22, precipPct: 14, humidityPct: 62 },
  { id: 'zurich', name: 'Zurich', lat: 47.3769, lon: 8.5417, tempC: 7, precipPct: 35, humidityPct: 72 },
];

export const INITIAL_ROUTES = [
  {
    id: 'route-17',
    title: 'Route no 17',
    subtitle: 'Horizontal mapp.',
    name: 'Routes No 17',
    camera: 'AED',
    planAbove: 'EgTI',
    resolutionCmPx: 75,
    latOverlapPct: 75,
    longOverlapPct: 68,
    areaHa: 9.0,
    areaKm2: 0.09,
    flightAltM: 118.3,
    photos: 138,
    photoIntervalM: 50,
    coverageW: 150,
    coverageH: 100,
    estFlightTimeSec: 694, // 00:11:34
    estFlightDistanceM: 9637,
    lineSpacingM: 38,
    waypoints: 22,
    autoMode: false,
    scheduledDate: '12/02/24',
    rechargeCycle: '01:22:58',
    polygon: [
      [-0.31, -0.24],
      [0.24, -0.27],
      [0.34, 0.16],
      [0.05, 0.30],
      [-0.28, 0.20],
    ],
  },
  {
    id: 'route-18',
    title: 'Route no 18',
    subtitle: 'Corridor inspect.',
    name: 'Routes No 18',
    camera: 'EgTI',
    planAbove: 'Prot.3',
    resolutionCmPx: 45,
    latOverlapPct: 80,
    longOverlapPct: 75,
    areaHa: 14.2,
    areaKm2: 0.14,
    flightAltM: 92.5,
    photos: 214,
    photoIntervalM: 35,
    coverageW: 120,
    coverageH: 85,
    estFlightTimeSec: 912,
    estFlightDistanceM: 12480,
    lineSpacingM: 28,
    waypoints: 31,
    autoMode: true,
    scheduledDate: '14/02/24',
    rechargeCycle: '01:45:00',
    polygon: [
      [-0.35, -0.15],
      [0.12, -0.32],
      [0.36, -0.05],
      [0.18, 0.28],
      [-0.26, 0.24],
    ],
  },
];

export const INITIAL_STATIONS = [
  {
    id: 'dock-1',
    name: 'Docking Station 1',
    status: 'Normal',
    batteryPct: 72,
    drone: {
      id: 'mjx-1',
      name: 'MJX Drone',
      mahUsed: 3284,
      mahTotal: 5487,
      voltageV: 14.3,
      tempC: 27,
      packUsedMah: 2663,
      packTotalMah: 4366,
      batteryPct: 72,
      speedMS: 18,
      flightTimeSec: 285, // 04:45
      heightM: 90,
      zone: 'Green',
      lensMm: 25,
      iso: 650,
      shutter: '170.0',
      weightKg: 18,
      frameLine: '1280:720',
      altitudeAtoM: 1,
      bearingDeg: 0,
      groundDistanceM: 4.2,
      windSpeedMS: 0.4,
      groundSpeedMS: 0,
      airSpeedMS: 0,
      headingDeg: 315,
    },
  },
  {
    id: 'dock-2',
    name: 'Docking Station 2',
    status: 'Normal',
    batteryPct: 72,
    drone: {
      id: 'mjx-2',
      name: 'AeroScout V2',
      mahUsed: 3940,
      mahTotal: 5487,
      voltageV: 22.4,
      tempC: 24,
      packUsedMah: 3120,
      packTotalMah: 5000,
      batteryPct: 72,
      speedMS: 14,
      flightTimeSec: 410,
      heightM: 110,
      zone: 'Green',
      lensMm: 35,
      iso: 400,
      shutter: '250.0',
      weightKg: 14,
      frameLine: '1920:1080',
      altitudeAtoM: 12,
      bearingDeg: 45,
      groundDistanceM: 18.6,
      windSpeedMS: 1.2,
      groundSpeedMS: 11.4,
      airSpeedMS: 12.1,
      headingDeg: 45,
    },
  },
  {
    id: 'dock-3',
    name: 'Docking Station 3',
    status: 'Normal',
    batteryPct: 72,
    drone: {
      id: 'mjx-3',
      name: 'Surveyor X8',
      mahUsed: 4100,
      mahTotal: 6000,
      voltageV: 44.1,
      tempC: 29,
      packUsedMah: 3580,
      packTotalMah: 6000,
      batteryPct: 72,
      speedMS: 21,
      flightTimeSec: 520,
      heightM: 120,
      zone: 'Green',
      lensMm: 50,
      iso: 200,
      shutter: '320.0',
      weightKg: 22,
      frameLine: '1920:1080',
      altitudeAtoM: 42,
      bearingDeg: 270,
      groundDistanceM: 112.0,
      windSpeedMS: 2.1,
      groundSpeedMS: 16.5,
      airSpeedMS: 17.8,
      headingDeg: 270,
    },
  },
];

export const INITIAL_GRAPH_SERIES = [
  { t: '18:00', alt: 0.7, speed: 60 },
  { t: '18:10', alt: 0.8, speed: 65 },
  { t: '18:20', alt: 0.8, speed: 65 },
  { t: '18:30', alt: 6.2, speed: 460 },
  { t: '18:38', alt: 6.8, speed: 510 },
  { t: '18:45', alt: 8.6, speed: 615 },
  { t: '19:00', alt: 10.6, speed: 605 },
  { t: '19:15', alt: 10.6, speed: 590 },
  { t: '19:30', alt: 10.5, speed: 600 },
  { t: '19:45', alt: 10.6, speed: 605 },
  { t: '20:00', alt: 10.6, speed: 612 },
  { t: 'Now', alt: 10.6, speed: 600 },
];

export const FRAME_LINES = ['1920:1080', '1280:720', '854:480', '640:360'];

export function computeDerivedMissionMetrics(route) {
  // Deterministic photogrammetry recalculation when sliders/toggles change
  const camFactor = route.camera === 'EgTI' ? 1.12 : 1.0;
  const resRatio = route.resolutionCmPx / 75;
  const latFactor = (100 - route.latOverlapPct) / 25;
  const longFactor = (100 - route.longOverlapPct) / 32;

  const flightAltM = Number((118.3 * resRatio * camFactor).toFixed(1));
  const coverageW = Math.round(150 * resRatio * camFactor);
  const coverageH = Math.round(100 * resRatio * camFactor);
  const lineSpacingM = Math.max(10, Math.round(38 * resRatio * Math.max(0.4, latFactor)));
  const photoIntervalM = Math.max(12, Math.round(50 * resRatio * Math.max(0.4, longFactor)));
  const estFlightDistanceM = Math.round(9637 / Math.max(0.45, latFactor * resRatio));
  const estFlightTimeSec = Math.round((estFlightDistanceM / 13.88));
  const photos = Math.max(18, Math.round(estFlightDistanceM / photoIntervalM * 0.72));
  const waypoints = Math.max(6, Math.round(22 / Math.max(0.5, latFactor * 0.85)));

  return {
    ...route,
    flightAltM,
    coverageW,
    coverageH,
    lineSpacingM,
    photoIntervalM,
    estFlightDistanceM,
    estFlightTimeSec,
    photos,
    waypoints,
  };
}

export function formatDurationHms(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationMs(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
