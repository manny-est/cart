import {createHash} from 'node:crypto';
export const CRANE_RECORD_PROFILE='crane-physics-v1';
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
export function craneRecordKey(job,rules,cooldownMs) {
 const course=Object.fromEntries(['seed','index','dark','deck','dock','pads','manifest','reference','initialYaw'].map(k=>[k,job[k]]));
 const frozen=Object.fromEntries(['target','minutes','automatic','horizontal','hoist','yaw','horizontalLocked','hoistLocked','yawLocked'].map(k=>[k,rules[k]]));
 return createHash('sha256').update(JSON.stringify(canonical({profile:CRANE_RECORD_PROFILE,job:course,rules:frozen,cooldownMs}))).digest('hex');
}
export function recordEligibility(scene) {
 const run=scene.runInfo;
 if(!Number.isFinite(scene.elapsedMs)||scene.elapsedMs<0||!Number.isInteger(scene.result.lost)||scene.result.lost<0)return 'legacy';
 if(scene.practice)return 'practice';
 if(!run||run.profile!==CRANE_RECORD_PROFILE||!Number.isFinite(run.cooldownMs)||run.cooldownMs<0)return 'legacy';
 if(run.kind!=='normal')return run.kind==='admin-test'?'admin-test':'legacy';
 if(run.key!==craneRecordKey(scene.job,scene.rules,run.cooldownMs))return 'legacy';
 if(scene.result.kind!=='success')return 'unfinished';
 if(scene.result.lost!==scene.lost||scene.result.target!==scene.job.manifest.length||scene.holding||scene.result.loaded!==scene.job.manifest.length||scene.cargo.length!==scene.job.manifest.length||!scene.cargo.every(c=>c.loaded&&c.stableMs>=2000))return 'unverified';
 return 'eligible';
}
