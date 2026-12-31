import exif from 'piexifjs';

export interface Fix {
  utcMs: number;
  latitude: number;
  longitude: number;
  altitudeMslM: number;
}

function frameCrc(raw: Uint8Array, start: number, end: number) {
  let crc = 65535;
  for (let i = start; i <= end; i++) {
    const byte = i === end ? 24 : raw[i]!; // GPS_RAW_INT CRC extra
    let tmp = byte ^ (crc & 255);
    tmp ^= (tmp << 4) & 255;
    crc = (crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4);
  }
  return crc;
}
export function trackFromTlog(bytes: ArrayBuffer): Fix[] {
  const data = new DataView(bytes),
    raw = new Uint8Array(bytes),
    fixes = new Map<number, Fix>();
  let source: number | undefined;
  for (let i = 0; i < raw.length; ) {
    const start = i + 8,
      magic = raw[start],
      v2 = magic === 253;
    if (!v2 && magic !== 254) throw Error('Invalid MAVLink telemetry log.');
    const size = raw[start + 1]!,
      body = start + (v2 ? 10 : 6),
      end = body + size;
    const command = v2 ? data.getUint16(start + 7, true) + raw[start + 9]! * 65536 : raw[start + 5];
    const next = end + 2 + (v2 && raw[start + 2]! & 1 ? 13 : 0);
    if (!Number.isInteger(next) || next > raw.length) throw Error('Truncated telemetry log.');
    if (command === 24 && size >= 29 && raw[body + 28]! >= 3) {
      if (frameCrc(raw, start + 1, end) !== data.getUint16(end, true)) throw Error('Corrupt GPS frame.');
      const sys = raw[start + (v2 ? 5 : 3)]!;
      if (source !== undefined && sys !== source) throw Error('Choose a single-aircraft log.');
      source = sys;
      const gpsTime = Number(data.getBigUint64(body, true) / 1000n);
      const utcMs = gpsTime >= 946684800000 ? gpsTime : Number(data.getBigUint64(i) / 1000n);
      if (utcMs >= 946684800000)
        fixes.set(utcMs, {
          utcMs,
          latitude: data.getInt32(body + 8, true) / 1e7,
          longitude: data.getInt32(body + 12, true) / 1e7,
          altitudeMslM: data.getInt32(body + 16, true) / 1000,
        });
    }
    i = next;
  }
  if (!fixes.size) throw Error('No timestamped 3D GPS fixes in this TLOG.');
  return [...fixes.values()];
}
export function photoTime(jpeg: string) {
  const dict = exif.load(jpeg);
  const date = String(dict.Exif?.[36867] ?? dict['0th']?.[306] ?? '');
  const parts = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(date);
  if (!parts) throw Error('JPEG has no capture timestamp.');
  const zone = String(dict.Exif?.[36881] ?? '').trim() || 'Z';
  const ms = Date.parse(
    parts[1] + '-' + parts[2] + '-' + parts[3] + 'T' + parts[4] + ':' + parts[5] + ':' + parts[6] + zone,
  );
  if (!Number.isFinite(ms)) throw Error('Invalid camera clock.');
  return ms;
}
/** XMP sidecar packet carrying the matched position and capture time. */
export function xmpSidecar(fileName: string, fix: Fix): string {
  const iso = new Date(fix.utcMs).toISOString();
  const latRef = fix.latitude >= 0 ? 'N' : 'S';
  const lonRef = fix.longitude >= 0 ? 'E' : 'W';
  const lat = Math.abs(fix.latitude).toFixed(7);
  const lon = Math.abs(fix.longitude).toFixed(7);
  const alt = fix.altitudeMslM.toFixed(2);
  const escaped = fileName.replace(/[<>&"']/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:exif="http://ns.adobe.com/exif/1.0/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    exif:GPSLatitude="${lat},${latRef}"
    exif:GPSLongitude="${lon},${lonRef}"
    exif:GPSAltitude="${alt}"
    exif:GPSAltitudeRef="0"
    exif:DateTimeOriginal="${iso}"
    xmp:CreateDate="${iso}"
    dc:title="${escaped}"/>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
`;
  return xmp;
}

export function taggedCopy(jpeg: string, fix: Fix): Uint8Array {
  if (!Number.isFinite(fix.latitude) || Math.abs(fix.latitude) > 90)
    throw Error('Invalid GPS latitude.');
  if (!Number.isFinite(fix.longitude) || Math.abs(fix.longitude) > 180)
    throw Error('Invalid GPS longitude.');
  if (!Number.isFinite(fix.altitudeMslM))
    throw Error('Invalid GPS altitude.');
  const meta = exif.load(jpeg);
  meta.GPS = {
    0: [2, 3, 0, 0],
    1: fix.latitude < 0 ? 'S' : 'N',
    2: exif.GPSHelper.degToDmsRational(Math.abs(fix.latitude)),
    3: fix.longitude < 0 ? 'W' : 'E',
    4: exif.GPSHelper.degToDmsRational(Math.abs(fix.longitude)),
    5: fix.altitudeMslM < 0 ? 1 : 0,
    6: [Math.round(Math.abs(fix.altitudeMslM) * 1000), 1000],
  };
  const inserted = exif.insert(exif.dump(meta), jpeg);
  const copy = new Uint8Array(inserted.length);
  for (let i = 0; i < inserted.length; i++) copy[i] = inserted.charCodeAt(i) & 0xff;
  return copy;
}
