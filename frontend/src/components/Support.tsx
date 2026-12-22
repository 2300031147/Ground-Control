import type { Fields } from '../contracts.ts';
import type { Vehicle, Snapshot } from '../contracts.ts';
import React, { useEffect, useRef, useState } from 'react';
import { Section, useTask } from './Tools.tsx';
import { current } from '../api/useFlightData.ts';

export function Support({
  controller,
  snapshot,
}: {
  controller: Vehicle | null | undefined;
  snapshot: Snapshot | null;
}) {
  const [local, setLocal] = useState(''),
    [remote, setRemote] = useState(''),
    [state, setState] = useState('Idle'),
    [received, setReceived] = useState('');
  const peer = useRef<Fields | null>(null),
    live = useRef('Telemetry unavailable'),
    { run, feedback, busy } = useTask();
  const gps = current(snapshot?.gps?.[0]),
    battery = current(snapshot?.batteries?.[0]);
  const summary = {
    firmware: controller?.identity.firmwareFamily,
    mode: snapshot?.flight.modeName,
    armed: snapshot?.flight.armed,
    heartbeatMs: controller?.heartbeatAgeMs,
    lossPct: controller?.packetLossPct,
    gpsFix: gps?.fixType,
    satellites: gps?.satellitesVisible,
    voltageV: battery?.voltageV,
  };
  live.current = snapshot ? JSON.stringify(summary, null, 2) : 'Telemetry unavailable';
  function close() {
    const old = peer.current;
    peer.current = null;
    clearInterval(old?.timer);
    clearTimeout(old?.expires);
    old?.pc.close();
  }
  useEffect(() => close, []);
  function reset() {
    close();
    setLocal('');
    setRemote('');
    setReceived('');
    setState('Idle');
  }
  function parse(type: string) {
    const value = JSON.parse(remote);
    if (
      value.type !== type ||
      typeof value.sdp !== 'string' ||
      value.sdp.length > 32000 ||
      !value.sdp.includes('m=application') ||
      /m=(?:audio|video)/.test(value.sdp)
    )
      throw Error('Expected a data channel ' + type);
    return { type, sdp: value.sdp };
  }
  async function setup(sender: any) {
    const offer = sender ? null : parse('offer');
    reset();
    const pc = new RTCPeerConnection({ iceServers: [] });
    const session: Fields = { pc, sender };
    peer.current = session;
    session.expires = setTimeout(() => {
      if (peer.current === session) reset();
    }, 15 * 60000);
    setState('Preparing');
    pc.onconnectionstatechange = () => {
      if (peer.current === session) setState(pc.connectionState);
    };
    const channel = pc.createDataChannel('support', { negotiated: true, id: 0 });
    channel.onopen = () => {
      if (peer.current !== session) return;
      setState('Connected');
      if (sender)
        session.timer = setInterval(() => {
          if (channel.readyState === 'open' && channel.bufferedAmount < 8192) channel.send(live.current);
        }, 1000);
    };
    channel.onclose = () => {
      if (peer.current === session) reset();
    };
    if (!sender)
      channel.onmessage = (e) => {
        if (peer.current === session && typeof e.data === 'string' && e.data.length <= 2048) setReceived(e.data);
      };
    if (offer) await pc.setRemoteDescription(offer as RTCSessionDescriptionInit);
    await pc.setLocalDescription(sender ? await pc.createOffer() : await pc.createAnswer());
    if (pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 4000);
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') {
            clearTimeout(timeout);
            resolve();
          }
        };
      });
    if (peer.current === session) {
      setLocal(JSON.stringify(pc.localDescription));
      if (pc.connectionState === 'new') setState('Waiting for peer');
    }
  }
  return (
    <Section title="Read-only support session">
      <p>
        Direct WebRTC on a reachable network. Exchange session text privately with a trusted peer. It includes
        network connection information. No relay, inbound commands, camera, coordinates or parameter writes.
        Sessions expire after 15 minutes or when leaving this page.
      </p>
      <p>
        1. The operator creates an offer. 2. The viewer pastes it and creates an answer. 3. The operator pastes
        that answer and confirms sharing.
      </p>
      <strong>{state}</strong>
      <label>
        Incoming session text
        <textarea rows={3} maxLength={36000} value={remote} onChange={(e) => setRemote(e.target.value)} />
      </label>
      <div className="tool-row">
        <button disabled={!snapshot || busy || !!local} onClick={() => run(() => setup(true))}>
          Create offer
        </button>
        <button disabled={!remote || busy || !!local} onClick={() => run(() => setup(false))}>
          Create viewer answer
        </button>
        <button
          disabled={!remote || busy || !peer.current?.sender || !!peer.current?.pc.remoteDescription}
          onClick={() =>
            run(async () => {
              const answer = parse('answer');
              if (!peer.current) throw Error('Session closed.');
              if (confirm('Share the displayed live status with this viewer for up to 15 minutes?'))
                await peer.current.pc.setRemoteDescription(answer);
            })
          }
        >
          Confirm sharing
        </button>
        <button onClick={reset}>End session</button>
      </div>
      {local && (
        <label>
          Outgoing session text
          <textarea rows={3} readOnly value={local} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {feedback}
      <p>{peer.current && !peer.current.sender ? 'Remote status' : 'Local status preview'}</p>
      <pre>{peer.current && !peer.current.sender ? received || 'Waiting for status' : live.current}</pre>
    </Section>
  );
}
