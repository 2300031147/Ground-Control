// The backend owns USB classification. Older servers only publish radioAdapter.
export function directUsb(device) {
  return Boolean(
    device?.vendorId && device.serialNumber && device.radioAdapter === false && device.recoveryEligible !== false,
  );
}
export function readyForInspection({ device, boardId, file, sha256, secured, connected }) {
  return Boolean(
    !connected &&
      secured &&
      directUsb(device) &&
      Number.isSafeInteger(boardId) &&
      boardId > 0 &&
      file &&
      /\.(apj|px4)$/i.test(file.name) &&
      file.size > 0 &&
      file.size <= 8 * 1024 * 1024 &&
      /^[a-f0-9]{64}$/i.test(sha256),
  );
}
export function currentReview(review, device, now) {
  return Boolean(
    directUsb(device) &&
      review?.ticket &&
      review.expires > now &&
      device?.path === review.port &&
      device.serialNumber &&
      device.serialNumber === review.serial &&
      device.vendorId === review.vendorId &&
      device.productId === review.productId,
  );
}
