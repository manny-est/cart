import { ApiError } from './game.mjs';
export const defaultPolicy = () => ({ moveDistance: 5, steering: 10, moveLocked: false, steeringLocked: false, gooseLockedOff: false, revision: 1 });
export function validatePolicy(input, previous = defaultPolicy()) {
  const keys = ['moveDistance','steering','moveLocked','steeringLocked','gooseLockedOff'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !keys.includes(k)))
    throw new ApiError(400,'INVALID_POLICY','Supply documented control policy fields.');
  const p = {...previous,...input,revision:previous.revision+1};
  for (const [key,max] of [['moveDistance',20],['steering',10]])
    if (!Number.isFinite(p[key]) || p[key]<1 || p[key]>max) throw new ApiError(400,'INVALID_POLICY',`${key} must be from 1 to ${max}.`);
  for (const key of ['moveLocked','steeringLocked','gooseLockedOff'])
    if (typeof p[key] !== 'boolean') throw new ApiError(400,'INVALID_POLICY',`${key} must be boolean.`);
  return p;
}
export function applyControls(payload, policy) {
  const p={...payload};
  const field = ['forward','reverse'].includes(p.command) ? ['distance','moveDistance','moveLocked'] : ['steerLeft','steerRight'].includes(p.command) ? ['angleDeg','steering','steeringLocked'] : null;
  if (field) {
    const [key,value,lock]=field;
    if (policy[lock] && p[key] !== undefined && p[key] !== policy[value])
      throw new ApiError(409,'CONTROL_VALUE_LOCKED',`${key} is locked to ${policy[value]}.`,{parameter:key,effectiveValue:policy[value],settingsRevision:policy.revision});
    p[key] ??= policy[value];
  }
  return p;
}
export function controlSettings(policy) {
  return {
    moveDistance:{default:policy.moveDistance,min:1,max:20,locked:policy.moveLocked,lockSource:policy.moveLocked?(policy.moveLockSource??'server'):null},
    steering:{default:policy.steering,min:1,max:10,clamp:30,locked:policy.steeringLocked,lockSource:policy.steeringLocked?(policy.steeringLockSource??'server'):null},
    settingsRevision:policy.revision,
  };
}
