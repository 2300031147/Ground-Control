import { afterEach, describe, expect, it } from 'vitest';
import { TypedEventBus } from '../../src/core/index.js';
import { SerialPortMock, TransportManager, type SerialLinkConfig } from '../../src/transport/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';
import { DialectRegistry, MavlinkStreamParser } from '../../src/protocol/index.js';

describe('Transport Engine Integration', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('communicates with mock ArduPilot over UDP loopback', async () => {
    const bus = new TypedEventBus();
    const tm = new TransportManager(bus);
    const parser = new MavlinkStreamParser(new DialectRegistry());
    const receivedMsgs: string[] = [];

    tm.onInboundData((linkId, data) => {
      for (const pkt of parser.feed(linkId, data).packets) {
        receivedMsgs.push(pkt.msgName);
      }
    });

    const link = tm.addLink({
      id: 'udp-1',
      type: 'udp',
      mode: 'server',
      localHost: '127.0.0.1',
      localPort: 0,
    });
    await tm.connect('udp-1');
    const gcsPort = (link as unknown as { getBoundPort(): number }).getBoundPort();

    const sim = createArduPilotSimulator({ sysId: 1 });
    await sim.startUdp(0, { host: '127.0.0.1', port: gcsPort });
    cleanups.push(async () => {
      await sim.stop();
      await tm.stop();
    });

    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));
    expect(receivedMsgs).toContain('HEARTBEAT');
  });

  it('communicates over TCP loopback and handles disconnect/cleanup', async () => {
    const bus = new TypedEventBus();
    const tm = new TransportManager(bus);
    const parser = new MavlinkStreamParser(new DialectRegistry());
    const receivedMsgs: string[] = [];

    tm.onInboundData((linkId, data) => {
      for (const pkt of parser.feed(linkId, data).packets) {
        receivedMsgs.push(pkt.msgName);
      }
    });

    const sim = createArduPilotSimulator({ sysId: 2 });
    const tcpPort = await sim.startTcpServer(0);

    tm.addLink({
      id: 'tcp-1',
      type: 'tcp',
      mode: 'client',
      host: '127.0.0.1',
      port: tcpPort,
    });
    cleanups.push(async () => {
      await tm.stop();
      await sim.stop();
    });

    await tm.connect('tcp-1');
    sim.emitHeartbeat();
    await new Promise((r) => setTimeout(r, 40));
    expect(receivedMsgs).toContain('HEARTBEAT');

    await tm.disconnect('tcp-1');
    expect(tm.getLinkState('tcp-1')).toBe('disconnected');
  });

  it('communicates over SerialPortMock with configurable baud rate', async () => {
    SerialPortMock.binding.createPort('/dev/ttyMock0', { echo: true, record: true });
    const bus = new TypedEventBus();
    const tm = new TransportManager(bus, {
      serialPortFactory: (cfg: SerialLinkConfig) =>
        new SerialPortMock({ path: cfg.path, baudRate: cfg.baudRate, autoOpen: false }) as never,
    });

    const rxChunks: Uint8Array[] = [];
    tm.onInboundData((_linkId, data) => rxChunks.push(data));

    tm.addLink({
      id: 'ser-1',
      type: 'serial',
      path: '/dev/ttyMock0',
      baudRate: 115200,
    });
    cleanups.push(() => tm.stop());

    await tm.connect('ser-1');
    await tm.send('ser-1', new Uint8Array([0xfe, 0x01, 0x02]));
    await new Promise((r) => setTimeout(r, 30));

    const stats = tm.getLink('ser-1').getStats();
    expect(stats.bytesSent).toBe(3);
    expect(rxChunks.length).toBeGreaterThan(0);
  });
});
