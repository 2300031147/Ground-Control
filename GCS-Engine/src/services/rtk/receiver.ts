import { GcsError } from '../../models/index.js';

function invalid(message:string):never { throw new GcsError('VALIDATION_ERROR',message); }

export function decodeGga(sentence:string) {
  const match=/^\$([A-Z]{2}GGA,[^*\r\n]{1,240})\*([0-9a-f]{2})$/i.exec(sentence.trim());
  if (!match) invalid('Expected one NMEA GGA sentence');
  const payload=match[1]!;
  let checksum=0;
  for (const ch of payload) checksum ^= ch.charCodeAt(0);
  if (checksum!==parseInt(match[2]!,16)) invalid('NMEA checksum mismatch');
  const fields=payload.split(',');
  const quality=Number(fields[6]);
  if (!Number.isInteger(quality) || quality<1 || quality>8) invalid('No valid receiver fix');
  function degrees(index:number,latitude:boolean) {
    const text=fields[index] ?? '', hemisphere=fields[index+1] ?? '';
    const digits=latitude?2:3;
    if (!/^\d+(?:\.\d+)?$/.test(text) || text.split('.')[0]!.length!==digits+2 ||
        !(latitude?['N','S']:['E','W']).includes(hemisphere)) invalid('Invalid coordinate');
    const minutes=Number(text.slice(digits));
    const result=Number(text.slice(0,digits))+minutes/60;
    if (minutes>=60 || result>(latitude?90:180)) invalid('Coordinate out of range');
    return ['S','W'].includes(hemisphere)?-result:result;
  }
  function optional(index:number) {
    if (!fields[index]) return null;
    const n=Number(fields[index]);
    if (!Number.isFinite(n)) invalid('Invalid numeric field');
    return n;
  }
  return {utc:fields[1], quality, latitude:degrees(2,true), longitude:degrees(4,false),
    satellites:optional(7), hdop:optional(8), altitudeMslM:fields[10]==='M'?optional(9):null};
}

export function validateRtcm(frame: Uint8Array) {
  if (frame.length<8 || frame.length>720 || frame[0]!==0xd3 || frame[1]!>3 ||
      (frame[1]!<<8)+frame[2]!+6!==frame.length) invalid('Invalid RTCM3 length or header');
  let crc=0;
  for (const b of frame.subarray(0,-3)) {
    crc ^= b<<16;
    for (let bit=0;bit<8;bit++) crc=(crc<<1)^((crc&0x800000)?0x1864cfb:0);
  }
  if (crc!==Buffer.from(frame).readUIntBE(frame.length-3,3)) invalid('RTCM3 checksum mismatch');
  return (frame[3]!<<4) | (frame[4]!>>4);
}
