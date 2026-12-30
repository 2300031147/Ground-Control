import { z } from 'zod';
import { download } from './downloads.js';
import { parseFirmwareImage } from '../services/firmware-flash/index.js';
import {
  checkRadioLinkBytes, checkRadioLinkImage, radioLinkModels, radioLinkRelease, radioLinkReleases,
} from '../services/firmware-flash/radiolink.js';

const query = z.strictObject({ stack: z.literal('radiolink'), boardId: z.literal(3), model: z.enum(radioLinkModels) });

export function listRadioLink(body: unknown) {
  return { releases: radioLinkReleases(query.parse(body).model) };
}

export async function fetchRadioLink(body: unknown) {
  const { model, id, boardId } = query.extend({ id: z.string().regex(/^[0-9a-f]{64}$/) }).parse(body);
  const release = radioLinkRelease(model, id);
  const bytes = await download('https://www.radiolink.com/download/' + release.download, release.bytes);
  checkRadioLinkBytes(model, id, bytes);
  const image = parseFirmwareImage(bytes);
  checkRadioLinkImage(model, id, image);
  return {
    boardId, model, stack: 'ardupilot', family: release.family, channel: 'RadioLink', version: release.version,
    imageSize: image.imageSize, sha256: release.sha256, base64: bytes.toString('base64'), legacy: release.legacy === true,
    integrity: 'SHA-256 matches the pinned RadioLink download',
  };
}
