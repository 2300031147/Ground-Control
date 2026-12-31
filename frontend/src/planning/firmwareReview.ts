import { firmwareRestriction, type UsbDeviceLike } from './firmwareTargets.ts';

/** Backend inspection review ticket (POST recovery/inspect result plus the
 *  operator-confirmed port/serial/vendor/product binding). */
export interface InspectionReview {
  ticket: string;
  boardId: number;
  boardRev: number;
  port: string;
  serial: string;
  vendorId?: string;
  productId?: string;
  imageSize: number;
  flashSize: number;
  expires: number;
  sha256: string;
  /** Inspected package format ('apj' | 'px4' | DfuSe family), when the
   *  inspection response recorded one. */
  format?: string;
}
// The backend owns USB classification. Older servers only publish radioAdapter.
export function directUsb(device?: UsbDeviceLike | null) {
  return Boolean(
    device?.vendorId && device.serialNumber && device.radioAdapter === false && device.recoveryEligible !== false,
  );
}
interface readyForInspectionProps {
  device?: UsbDeviceLike | null;
  boardId: number;
  file: Pick<File, 'name' | 'size'> | null;
  sha256: string;
  secured: boolean;
  connected: boolean;
}

export function readyForInspection({
  device,
  boardId,
  file,
  sha256,
  secured,
  connected,
}: readyForInspectionProps) {
  return Boolean(
    !connected &&
      secured &&
      directUsb(device) &&
      !firmwareRestriction(boardId, device) &&
      Number.isSafeInteger(boardId) &&
      boardId > 0 &&
      file &&
      /\.(apj|px4)$/i.test(file.name) &&
      file.size > 0 &&
      file.size <= 8 * 1024 * 1024 &&
      /^[a-f0-9]{64}$/i.test(sha256),
  );
}
export function currentReview(review: InspectionReview | null, device: UsbDeviceLike | null | undefined, now: number) {
  return Boolean(
    directUsb(device) &&
      !firmwareRestriction(review?.boardId, device) &&
      review?.ticket &&
      review.expires > now &&
      device?.path === review.port &&
      device.serialNumber &&
      device.serialNumber === review.serial &&
      device.vendorId === review.vendorId &&
      device.productId === review.productId,
  );
}
