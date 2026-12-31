import { describe, expect, it } from 'vitest';
import {
  CAMERA_PARAM_MSG_ID,
  CameraParamService,
  decodeParamExtValue,
  encodeParamExtValue,
  fetchCameraDefinitionXml,
  MAV_PARAM_EXT_TYPE,
  PARAM_EXT_ACK_RESULT,
  type CameraParamInboundPacket,
  type CameraParamOutboundMessageName,
  type CameraParamTransport,
} from '../../src/services/camera/camera-definition-service.js';

const VALID_CAMERA_XML = `<?xml version="1.0" encoding="UTF-8"?>
<mavlinkcamera>
  <definition version="3" vendor="Acme" model="CamX">
    <parameters>
      <parameter name="CAM_EXP" type="uint32" default="100" />
    </parameters>
  </definition>
</mavlinkcamera>`;

function makeMockFetch(body: string, status = 200, headers: Record<string, string> = {}) {
  return async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    return new Response(body, {
      status,
      headers: { 'content-type': 'application/xml', ...headers },
    });
  };
}

class MockMavlinkHarness implements CameraParamTransport {
  readonly sent: Array<{ msgName: CameraParamOutboundMessageName; fields: Record<string, unknown> }> = [];
  private readonly handlers = new Set<(pkt: CameraParamInboundPacket) => void>();
  private onSendFn?: (msgName: CameraParamOutboundMessageName, fields: Record<string, unknown>) => void;

  setResponder(fn: (msgName: CameraParamOutboundMessageName, fields: Record<string, unknown>) => void): void {
    this.onSendFn = fn;
  }

  async sendMessage(msgName: CameraParamOutboundMessageName, fields: Record<string, unknown>): Promise<void> {
    this.sent.push({ msgName, fields });
    queueMicrotask(() => this.onSendFn?.(msgName, fields));
  }

  onPacket(handler: (pkt: CameraParamInboundPacket) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  emitPacket(pkt: CameraParamInboundPacket): void {
    for (const h of this.handlers) h(pkt);
  }
}

describe('fetchCameraDefinitionXml', () => {
  it('fetches and parses valid <mavlinkcamera> XML from public HTTPS URI', async () => {
    const result = await fetchCameraDefinitionXml('https://cameras.example.com/camx.xml', {
      fetchImpl: makeMockFetch(VALID_CAMERA_XML),
    });
    expect(result.vendor).toBe('Acme');
    expect(result.model).toBe('CamX');
    expect(result.version).toBe('3');
    expect(result.xml).toContain('<mavlinkcamera>');
  });

  it('round-trips binary PARAM_EXT values across MAV_PARAM_EXT_TYPE variants', () => {
    expect(decodeParamExtValue(encodeParamExtValue(255, MAV_PARAM_EXT_TYPE.UINT8), MAV_PARAM_EXT_TYPE.UINT8)).toBe(255);
    expect(decodeParamExtValue(encodeParamExtValue(-1234, MAV_PARAM_EXT_TYPE.INT16), MAV_PARAM_EXT_TYPE.INT16)).toBe(-1234);
    expect(decodeParamExtValue(encodeParamExtValue(100000, MAV_PARAM_EXT_TYPE.UINT32), MAV_PARAM_EXT_TYPE.UINT32)).toBe(100000);
    expect(decodeParamExtValue(encodeParamExtValue(-987654, MAV_PARAM_EXT_TYPE.INT64), MAV_PARAM_EXT_TYPE.INT64)).toBe(-987654);
    expect(decodeParamExtValue(encodeParamExtValue(3.5, MAV_PARAM_EXT_TYPE.REAL32), MAV_PARAM_EXT_TYPE.REAL32)).toBeCloseTo(3.5, 5);
    expect(decodeParamExtValue(encodeParamExtValue(1.23456789, MAV_PARAM_EXT_TYPE.REAL64), MAV_PARAM_EXT_TYPE.REAL64)).toBeCloseTo(1.23456789, 8);
    expect(decodeParamExtValue(encodeParamExtValue('hello', MAV_PARAM_EXT_TYPE.CUSTOM), MAV_PARAM_EXT_TYPE.CUSTOM)).toBe('hello');
  });

  it('blocks non-http/https schemes and SSRF private/loopback/metadata targets by default', async () => {
    const stub = makeMockFetch(VALID_CAMERA_XML);
    await expect(fetchCameraDefinitionXml('file:///etc/passwd', { fetchImpl: stub })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(fetchCameraDefinitionXml('http://127.0.0.1/cam.xml', { fetchImpl: stub })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(fetchCameraDefinitionXml('http://192.168.1.50/cam.xml', { fetchImpl: stub })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(fetchCameraDefinitionXml('http://10.0.0.5/cam.xml', { fetchImpl: stub })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(
      fetchCameraDefinitionXml('http://169.254.169.254/latest/meta-data/', { fetchImpl: stub }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(fetchCameraDefinitionXml('http://[::1]/cam.xml', { fetchImpl: stub })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(
      fetchCameraDefinitionXml('https://evil.example.com/cam.xml', {
        fetchImpl: stub,
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('allows RFC1918 local camera hosts when allowPrivateHosts is true while still blocking metadata IP', async () => {
    const stub = makeMockFetch(VALID_CAMERA_XML);
    const local = await fetchCameraDefinitionXml('http://192.168.144.25/cam.xml', {
      allowPrivateHosts: true,
      fetchImpl: stub,
    });
    expect(local.model).toBe('CamX');

    await expect(
      fetchCameraDefinitionXml('http://169.254.169.254/latest/meta-data/', {
        allowPrivateHosts: true,
        fetchImpl: stub,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('enforces maxBytes size cap and rejects non-<mavlinkcamera> or DOCTYPE XML', async () => {
    await expect(
      fetchCameraDefinitionXml('https://cameras.example.com/huge.xml', {
        maxBytes: 64,
        fetchImpl: makeMockFetch(VALID_CAMERA_XML),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      fetchCameraDefinitionXml('https://cameras.example.com/wrong.xml', {
        fetchImpl: makeMockFetch('<root><notcamera/></root>'),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      fetchCameraDefinitionXml('https://cameras.example.com/xxe.xml', {
        fetchImpl: makeMockFetch('<!DOCTYPE foo [<!ENTITY xxe "bad">]><mavlinkcamera>&xxe;</mavlinkcamera>'),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('fully validates definition metadata and parameter structure', async () => {
    const bad = async (xml: string) =>
      expect(
        fetchCameraDefinitionXml('https://cameras.example.com/bad.xml', { fetchImpl: makeMockFetch(xml) }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await bad('<mavlinkcamera><definition vendor="Acme" model="M" version="1"><parameters></mavlinkcamera>');
    await bad('<mavlinkcamera><definition model="M" version="1"></definition></mavlinkcamera>');
    await bad('<mavlinkcamera><definition vendor="Acme" model="M" version="x"></definition></mavlinkcamera>');
    await bad('<mavlinkcamera><definition vendor="Acme" model="M" version="1"><parameters><parameter name="P" type="uint8" default="1"/><parameter name="P" type="uint8" default="2"/></parameters></definition></mavlinkcamera>');
    await bad('<mavlinkcamera><definition vendor="Acme" model="M" version="1"><parameters><parameter name="P" type="uint8" min="5" max="2"/></parameters></definition></mavlinkcamera>');
    await bad('<mavlinkcamera><definition vendor="Acme" model="M" version="1"><parameters><parameter name="P" type="uint8" min="0" max="2" default="3"/></parameters></definition></mavlinkcamera>');
    await bad('<mavlinkcamera><definition vendor="Acme" model="M" version="1"><parameters><parameter name="P" type="uint8"><option name="A" value="x"/></parameter></parameters></definition></mavlinkcamera>');
    await bad('<mavlinkcamera><definition vendor="Acme" model="M" version="1"><parameters><parameter name="P" type="uint8" min="0" max="2"><option name="A" value="1"/><option name="B" value="1"/></parameter></parameters></definition></mavlinkcamera>');
    const ok = await fetchCameraDefinitionXml('https://cameras.example.com/ok.xml', {
      fetchImpl: makeMockFetch('<mavlinkcamera><definition vendor="Acme" model="M" version="2"><parameters><parameter name="MODE" type="uint8" min="0" max="2" default="1"><description>Mode</description><option name="Auto" value="0"/><option name="Manual" value="1"/></parameter></parameters></definition></mavlinkcamera>'),
    });
    expect(ok).toMatchObject({ vendor: 'Acme', model: 'M', version: '2' });
  });
});

describe('CameraParamService', () => {
  it('lists and reads PARAM_EXT parameters isolated by system and component ID', async () => {
    const harness = new MockMavlinkHarness();
    const svc = new CameraParamService(harness);

    harness.setResponder((msgName, fields) => {
      if (msgName === 'PARAM_EXT_REQUEST_LIST') {
        expect(fields).toEqual({ target_system: 1, target_component: 100 });
        // Noise from another camera component (must be ignored).
        harness.emitPacket({
          sysId: 1,
          compId: 101,
          msgId: CAMERA_PARAM_MSG_ID.PARAM_EXT_VALUE,
          fields: { param_id: 'WRONG', param_value: '999', param_type: 9, param_index: 0, param_count: 2 },
        });
        harness.emitPacket({
          sysId: 1,
          compId: 100,
          msgId: CAMERA_PARAM_MSG_ID.PARAM_EXT_VALUE,
          fields: { param_id: 'CAM_MODE\0\0', param_value: '1\0', param_type: 1, param_index: 0, param_count: 2 },
        });
        harness.emitPacket({
          sysId: 1,
          compId: 100,
          msgId: CAMERA_PARAM_MSG_ID.PARAM_EXT_VALUE,
          fields: { param_id: 'CAM_WBMODE', param_value: '0', param_type: 1, param_index: 1, param_count: 2 },
        });
      }
      if (msgName === 'PARAM_EXT_REQUEST_READ') {
        harness.emitPacket({
          sysId: 1,
          compId: 100,
          msgId: CAMERA_PARAM_MSG_ID.PARAM_EXT_VALUE,
          fields: { param_id: fields.param_id, param_value: '2', param_type: 1, param_index: 1, param_count: 2 },
        });
      }
    });

    const list = await svc.listParams(1, 100, { timeoutMs: 200 });
    expect(list.complete).toBe(true);
    expect(list.totalExpected).toBe(2);
    expect(list.params.map((p) => p.paramId)).toEqual(['CAM_MODE', 'CAM_WBMODE']);

    const single = await svc.readParam(1, 100, { paramId: 'CAM_WBMODE' }, { timeoutMs: 200 });
    expect(single.paramValue).toBe('2');
  });

  it('handles PARAM_EXT_SET ACCEPTED, VALUE_UNSUPPORTED, FAILED, IN_PROGRESS, and timeout', async () => {
    const harness = new MockMavlinkHarness();
    const svc = new CameraParamService(harness);
    let nextResult: number = PARAM_EXT_ACK_RESULT.ACCEPTED;
    let dropAck = false;

    harness.setResponder((msgName, fields) => {
      if (msgName === 'PARAM_EXT_SET' && !dropAck) {
        harness.emitPacket({
          sysId: 1,
          compId: 100,
          msgId: CAMERA_PARAM_MSG_ID.PARAM_EXT_ACK,
          fields: {
            param_id: fields.param_id,
            param_value: fields.param_value,
            param_type: fields.param_type,
            param_result: nextResult,
          },
        });
      }
      if (msgName === 'PARAM_EXT_REQUEST_READ') {
        harness.emitPacket({
          sysId: 1,
          compId: 100,
          msgId: CAMERA_PARAM_MSG_ID.PARAM_EXT_VALUE,
          fields: { param_id: fields.param_id, param_value: '1', param_type: 1, param_index: 0, param_count: 1 },
        });
      }
    });

    const ok = await svc.setParam(1, 100, { paramId: 'CAM_MODE', paramValue: '1', paramType: 1 }, { verifyReadback: true });
    expect(ok.accepted).toBe(true);
    expect(ok.status).toBe('ACCEPTED');
    expect(ok.valueMatched).toBe(true);
    expect(ok.readbackValue).toBe('1');

    nextResult = PARAM_EXT_ACK_RESULT.VALUE_UNSUPPORTED;
    const unsupported = await svc.setParam(1, 100, { paramId: 'CAM_MODE', paramValue: '99' });
    expect(unsupported.accepted).toBe(false);
    expect(unsupported.status).toBe('VALUE_UNSUPPORTED');

    nextResult = PARAM_EXT_ACK_RESULT.FAILED;
    const failed = await svc.setParam(1, 100, { paramId: 'CAM_MODE', paramValue: '2' });
    expect(failed.accepted).toBe(false);
    expect(failed.status).toBe('FAILED');

    nextResult = PARAM_EXT_ACK_RESULT.IN_PROGRESS;
    const inProgress = await svc.setParam(1, 100, { paramId: 'CAM_MODE', paramValue: '3' });
    expect(inProgress.accepted).toBe(false);
    expect(inProgress.status).toBe('IN_PROGRESS');

    dropAck = true;
    await expect(
      svc.setParam(1, 100, { paramId: 'CAM_MODE', paramValue: '4' }, { timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});
