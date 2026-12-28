// MAV_FRAME aliases using global integer coordinates retain the same altitude datum.
export function altitudeLabel(frame: number) {
  switch (frame) {
    case 0: case 5: return 'AMSL';
    case 3: case 6: return 'Above home';
    case 10: case 11: return 'Above terrain';
    case 2: return 'Command';
    default: return 'Unknown frame ' + frame;
  }
}
