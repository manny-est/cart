// Shared, geometry-free presentation vocabulary for phones and the viewer.
export const CRANE_LABELS = {
  moveLeft: 'Move left', moveRight: 'Move right',
  moveTowardShip: 'Move toward ship', moveTowardDock: 'Move toward dock',
  raise: 'Raise claw', lower: 'Lower claw', rotateLeft: 'Rotate left',
  rotateRight: 'Rotate right', grab: 'Grab cargo', release: 'Drop cargo',
  stop: 'Stop motors', honk: 'Sound horn', lights: 'Work lights',
};
export function craneFeedback(s) {
  const h = s.crane, phase = s.phase;
  if (phase === 'PAUSED') return { kind: 'paused', label: 'Paused', hint: s.pauseAuthority === 'admin' ? 'Server admin must resume. Your load stays attached.' : 'Scene and timer frozen. Host can resume.' };
  if (phase === 'COUNTDOWN') return { kind: 'waiting', label: 'Starting soon', hint: 'Watch the countdown. Controls unlock when loading begins.' };
  if (!['LOADING', 'ACTIVE'].includes(phase)) return { kind: 'waiting', label: phase === 'SUCCESS' ? 'Ship loaded!' : phase === 'TIMEOUT' ? 'Time is up' : 'Waiting for Host', hint: phase === 'SUCCESS' || phase === 'TIMEOUT' ? 'Host can retry or start the next ship.' : 'Join the crew. Host starts the round.' };
  if (h.loadObstructed) return { kind: 'blocked', label: 'Load obstructed', hint: 'Raise the load or move clear of nearby cargo.' };
  if (h.moving) return { kind: 'moving', label: CRANE_LABELS[h.activeCommand] ?? 'Crane moving', hint: `${h.holding ? 'Carrying cargo. ' : ''}Stop cancels motors; swing and time continue.` };
  if (h.queueDepth) return { kind: 'moving', label: 'Action queued', hint: `${h.queueDepth} waiting · everyone shares this crane.` };
  if (h.holding) return { kind: 'holding', label: 'Holding cargo', hint: 'Raise → travel over the deck → let swing settle → lower → drop.' };
  if (h.candidate) return { kind: 'ready', label: 'Ready to grab', hint: 'Cargo is aligned beneath the claw. Tap Grab cargo.' };
  return { kind: 'idle', label: 'Claw empty', hint: 'Move over a highlighted container, lower the claw and align its rotation to grab.' };
}
export function craneOutcome(result) {
  const label = CRANE_LABELS[result.command] ?? result.command;
  const reasons = {
    no_target: 'No cargo in reach. Move over a container, lower and align the claw.',
    already_holding: 'Already holding cargo. Drop it before grabbing another.',
    no_load: 'Claw is empty. Grab cargo first.',
    mechanical_limit: 'Reached the travel limit. Try the opposite direction.',
    stopped: 'Stopped before finishing.', participant_left: 'Cancelled because the player left.',
    stale_context: 'Cancelled because the round changed.', paused: 'Cancelled when the game paused.',
  };
  if (result.reason) return `${label} · ${reasons[result.reason] ?? result.reason.replaceAll('_', ' ')}`;
  if (result.status === 'accepted') return `${label} · queued with the shared crane`;
  if (result.status === 'completed') {
    if (result.command === 'grab') return 'Cargo attached. Raise before travelling.';
    if (result.command === 'release') return 'Cargo dropped. Let it settle to count as Loaded.';
    if (result.command === 'stop') return 'Motors stopped. Swing, gravity and time continue.';
    const amount = result.actualAngleDeg != null ? ` · ${Number(result.actualAngleDeg.toFixed(1))}°` : result.actualDistance > 0 ? ` · ${Number(result.actualDistance.toFixed(1))} units` : '';
    return `${label} · done${amount}`;
  }
  return `${label} · ${result.status}`;
}
