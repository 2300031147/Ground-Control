import { apiFetch, getGcsConfig } from './gcsClient.ts';

interface BrowserPort {
  open(options: { baudRate: number; bufferSize: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}
interface PortChooser {
  requestPort(): Promise<BrowserPort>;
}
interface UsbState {
  phase: 'idle' | 'choosing' | 'opening' | 'waiting' | 'connected' | 'closing';
  error?: string;
}

let state: UsbState = { phase: 'idle' };
const listeners = new Set<() => void>();
export const browserUsbState = () => state;
export function subscribeBrowserUsb(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function update(next: UsbState) {
  state = next;
  for (const listener of listeners) listener();
}

export function localSerial(): PortChooser | undefined {
  if (typeof window === 'undefined' || !window.isSecureContext ||
      !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return;
  const { baseUrl } = getGcsConfig();
  if (baseUrl && baseUrl !== location.origin && !/^http:\/\/(?:localhost|127\.0\.0\.1):48080\/?$/.test(baseUrl)) return;
  return (navigator as Navigator & { serial?: PortChooser }).serial;
}

// The session outlives the drawer and route. Only the user-selected handle
// is used, and no reconnect can inherit its controller identity.
let disconnect: (() => void) | undefined;
export function disconnectBrowserUsb() { disconnect?.(); }

export async function connectBrowserUsb() {
  const serial = localSerial();
  if (!serial || state.phase !== 'idle') return;
  update({ phase: 'choosing' });
  let port: BrowserPort | undefined;
  let socket: WebSocket | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let writer: WritableStreamDefaultWriter<Uint8Array> | undefined;
  let opened = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const closed = Promise.withResolvers<string | undefined>();
  try {
    // Web Serial needs a direct click. Never await a server scan before the chooser.
    port = await serial.requestPort();
    update({ phase: 'opening' });
    const { protocol } = await apiFetch<{ protocol: string }>('/api/usb/browser', {
      method: 'POST', body: '{}', signal: AbortSignal.timeout(6000),
    });
    await port.open({ baudRate: 115200, bufferSize: 65536 });
    opened = true;
    if (!port.readable || !port.writable) throw Error('USB port has no serial streams.');
    reader = port.readable.getReader();
    writer = port.writable.getWriter();
    const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws/usb', protocol);
    socket = ws;
    ws.binaryType = 'arraybuffer';
    disconnect = () => closed.resolve(undefined);
    window.addEventListener('pagehide', disconnect);
    timeout = setTimeout(() => closed.resolve('Docker USB handshake timed out.'), 8000);
    ws.onerror = () => closed.resolve('USB connection to Docker failed. Rebuild both services and reload.');
    ws.onclose = event => closed.resolve(event.reason || 'Docker USB link closed.');
    ws.onmessage = event => {
      if (event.data === 'ready' && state.phase === 'opening') {
        clearTimeout(timeout);
        update({ phase: 'waiting' });
        void pump(reader!, ws).then(() => closed.resolve('USB disconnected.'), () => closed.resolve('USB read interrupted.'));
      } else if (event.data === 'heartbeat' && state.phase === 'waiting') {
        update({ phase: 'connected' });
      } else if (event.data instanceof ArrayBuffer && writer) {
        if ((writer.desiredSize ?? 0) < -64) return closed.resolve('USB write queue stalled.');
        void writer.write(new Uint8Array(event.data)).catch(() => closed.resolve('USB write interrupted.'));
      }
    };
    const error = await closed.promise;
    update({ phase: 'closing', error });
  } catch (e) {
    const cancelled = !port && e instanceof Error && e.name === 'NotFoundError';
    const reason = e instanceof Error ? e.message : 'USB connection failed.';
    update({ phase: 'closing', error: cancelled ? undefined :
      !opened && port ? reason + ' Check the COM port and close other ground stations.' : reason });
  } finally {
    clearTimeout(timeout);
    if (disconnect) window.removeEventListener('pagehide', disconnect);
    disconnect = undefined;
    if (socket) {
      socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
    }
    await Promise.allSettled([reader?.cancel(), writer?.abort()]);
    reader?.releaseLock();
    writer?.releaseLock();
    if (opened) await port?.close().catch(() => {});
    update({ phase: 'idle', error: state.error });
  }
}

async function pump(reader: ReadableStreamDefaultReader<Uint8Array>, socket: WebSocket) {
  while (socket.readyState === WebSocket.OPEN) {
    const { done, value } = await reader.read();
    if (done || socket.readyState !== WebSocket.OPEN) break;
    if (socket.bufferedAmount > 262144) throw Error('USB stream stalled');
    if (value.byteLength) socket.send(value);
  }
}
