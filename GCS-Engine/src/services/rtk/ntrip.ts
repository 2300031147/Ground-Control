import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import { z } from 'zod';
import { decodeGga, validateRtcm } from './receiver.js';

export const caster = z
  .strictObject({
    url: z.url({ protocol: /^https?$/ }).max(1024),
    username: z
      .string()
      .regex(/^[^:\r\n]{1,100}$/)
      .optional(),
    password: z.string().max(256).optional(),
    revision: z.union([z.literal(1), z.literal(2)]).default(2),
    gga: z.string().max(250).optional(),
  })
  .refine((b) => {
    const u = new URL(b.url);
    return (
      !u.username &&
      !u.password &&
      !u.hash &&
      !u.search &&
      u.pathname !== '/' &&
      (b.username === undefined) === (b.password === undefined) &&
      (!b.username || u.protocol === 'https:')
    );
  });

export class RtcmDecoder {
  private pending = Buffer.alloc(0);
  rejected = 0;
  *push(chunk: Buffer) {
    this.pending = Buffer.concat([this.pending, chunk]);
    while (this.pending.length >= 3) {
      const i = this.pending.indexOf(0xd3);
      if (i < 0) {
        this.pending = Buffer.alloc(0);
        return;
      }
      this.pending = this.pending.subarray(i);
      if (this.pending.length < 3) return;
      const length = this.pending.readUInt16BE(1) + 6;
      if (length > 1029 || length < 8) {
        this.pending = this.pending.subarray(1);
        this.rejected++;
        continue;
      }
      if (this.pending.length < length) return;
      const frame = this.pending.subarray(0, length);
      try {
        validateRtcm(frame);
      } catch {
        this.pending = this.pending.subarray(length > 720 ? length : 1);
        this.rejected++;
        continue;
      }
      this.pending = this.pending.subarray(length);
      yield frame;
    }
  }
}

export class NtripClient {
  private req?: http.ClientRequest | net.Socket;
  private socket?: net.Socket;
  updateGga(line: string) {
    decodeGga(line);
    if (this.status.state !== 'streaming' || !this.socket?.writable) throw new Error('Caster is not streaming');
    if (this.socket.writableLength > 4096) throw new Error('Caster output congested');
    this.socket.write(line.trim() + '\r\n');
    this.config.gga = line.trim();
    return { sent: true };
  }
  private retry?: NodeJS.Timeout;
  private stopped = false;
  private attempts = 0;
  readonly status = { state: 'connecting', forwarded: 0, rejected: 0, lastFrameMs: 0, reconnects: 0 };
  constructor(
    private readonly config: z.infer<typeof caster>,
    private readonly inject: (frame: Buffer) => Promise<void>,
  ) {
    if (config.gga) decodeGga(config.gga);
    this.connect();
  }
  stop() {
    this.stopped = true;
    this.req?.destroy();
    clearTimeout(this.retry);
    this.status.state = 'stopped';
  }
  private connect() {
    const c = this.config;
    const headers: Record<string, string> = {
      'Ntrip-Version': 'Ntrip/2.0',
      'User-Agent': 'NTRIP GCS-Engine/1.0',
      Accept: '*/*',
    };
    if (c.username)
      headers.Authorization = 'Basic ' + Buffer.from(c.username + ':' + c.password).toString('base64');
    if (c.gga) headers['Ntrip-GGA'] = c.gga.trim();
    const u = new URL(c.url);
    const secure = u.protocol === 'https:';
    const opts = { host: u.hostname, port: Number(u.port || (secure ? 443 : 80)) };
    const req = (this.req =
      c.revision === 1
        ? secure
          ? tls.connect({ ...opts, servername: net.isIP(opts.host) ? undefined : opts.host })
          : net.connect(opts)
        : (secure ? https : http).get(u, { headers, agent: false }));
    let ended = false;
    const finish = (fatal = false) => {
      if (ended || this.stopped) return;
      ended = true;
      req.destroy();
      if (fatal || this.attempts >= 6) {
        this.status.state = 'failed';
        return;
      }
      this.status.state = 'retrying';
      this.retry = setTimeout(
        () => {
          this.status.reconnects++;
          this.connect();
        },
        1000 * 2 ** this.attempts++,
      ).unref();
    };
    req.once('error', () => finish());
    req.setTimeout(15000, () => finish());
    const stream = async (res: AsyncIterable<Buffer>, legacy = false) => {
      const decoder = new RtcmDecoder();
      let accepted = !legacy;
      let head = Buffer.alloc(0);
      if (accepted) this.status.state = 'streaming';
      try {
        for await (let chunk of res) {
          if (!accepted) {
            head = Buffer.concat([head, chunk]);
            const end = head.indexOf('\r\n');
            if (end < 0 && head.length < 1024) continue;
            if (end < 0 || end > 1024 || !/^ICY 200 OK$/i.test(head.toString('ascii', 0, end))) {
              finish(true);
              return;
            }
            accepted = true;
            this.status.state = 'streaming';
            if (c.gga) this.updateGga(c.gga);
            chunk = head.subarray(end + 2);
          }
          for (const frame of decoder.push(chunk)) {
            if (this.stopped || ended) return;
            try {
              await this.inject(frame);
            } catch {
              finish(true);
              return;
            }
            this.attempts = 0;
            this.status.forwarded++;
            this.status.lastFrameMs = Date.now();
          }
          this.status.rejected += decoder.rejected;
          decoder.rejected = 0;
        }
      } catch {
        /* transport closed */
      }
      finish();
    };
    if (req instanceof net.Socket) {
      this.socket = req;
      req.once(secure ? 'secureConnect' : 'connect', () => {
        if (ended || this.stopped) return;
        req.write(
          [
            'GET ' + u.pathname + ' HTTP/1.0',
            'Host: ' + u.host,
            'User-Agent: ' + headers['User-Agent'],
            ...(headers.Authorization ? ['Authorization: ' + headers.Authorization] : []),
            '',
            '',
          ].join('\r\n'),
        );
        void stream(req, true);
      });
    } else
      req.once('response', (res) => {
        if (res.statusCode !== 200 || /sourcetable|html/i.test(res.headers['content-type'] ?? '')) {
          finish(true);
          return;
        }
        this.socket = res.socket;
        void stream(res);
      });
  }
}
