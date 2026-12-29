import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { crc32 } from 'node:zlib';

// In-memory test double only. No serialport imports or host device access.
export class CrossFlightFixture {
  device = {
    path: 'COM8', vendorId: '8836', productId: '1717', serialNumber: 'test-only',
    manufacturer: 'RadioLink', friendlyName: 'USB Serial Device',
  };
  flash = Buffer.alloc(1908736, 255);
  boardId = 3;
  boardRev = 0;
  blRev = 5;
  erases = 0;
  boots = 0;
  programmed = 0;
  corrupt = false;
  port() {
    const port = new EventEmitter();
    return Object.assign(port, {
      isOpen: false,
      open(cb: () => void) { this.isOpen = true; cb(); },
      close(cb: () => void) { this.isOpen = false; cb(); },
      write: (packet: Uint8Array, cb: () => void) => {
        const cmd = packet[0] === 0 ? packet[2] : packet[0];
        assert.equal(packet.at(-1), 0x20);
        let value: number | undefined;
        switch (cmd) {
          case 0x21: break;
          case 0x22:
            value = [0, this.blRev, this.boardId, this.boardRev, this.flash.length][packet[1]!];
            break;
          case 0x23:
            this.erases++;
            this.programmed = 0;
            this.flash.fill(255);
            break;
          case 0x27:
            assert(this.erases && packet[1] === packet.length - 3 && packet[1] <= 252 && packet[1] % 4 === 0);
            this.flash.set(packet.subarray(2, -1), this.programmed);
            this.programmed += packet[1];
            break;
          case 0x29:
            value = (crc32(this.flash, 0xffffffff) ^ 0xffffffff ^ Number(this.corrupt && this.programmed > 0)) >>> 0;
            break;
          case 0x30: this.boots++; break;
          default: assert.fail('Unexpected bootloader command');
        }
        const reply = Buffer.alloc(value === undefined ? 2 : 6);
        if (value !== undefined) reply.writeUInt32LE(value);
        reply.set([0x12, 0x10], reply.length - 2);
        cb();
        queueMicrotask(() => port.emit('data', reply));
        return true;
      },
    });
  }
}
