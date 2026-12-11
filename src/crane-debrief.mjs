export function craneDebrief(result) {
  if(!result)return null;
  const success=result.kind==='success', missing=result.target-result.loaded;
  const verdict=success?(result.lost===0?'Clean finish':'Shipment saved'):result.kind==='timeout'?(missing===0?'Almost there — the final hold was incomplete':missing===1?'One load short':`${missing} loads short`):'Round ended';
  return {verdict,zeroLoss:success&&result.lost===0,next:'Host chooses Retry same ship or Next ship.'};
}
export function readinessText(r) {
  if(!r || !r.targetId)return r?.holding?'Cargo attached':'No cargo in reach';
  return [r.horizontal.ok?'✓ Aligned':`↔ Move closer (${r.horizontal.distance.toFixed(1)}u; ≤${r.horizontal.limit}u)`,
    r.height.ok?'✓ Height':`${r.height.offset>0?'↓ Lower':'↑ Raise'} claw (${Math.abs(r.height.offset).toFixed(1)}u off height)`,
    r.yaw.ok?'✓ Rotation':`↶ Align rotation (${Math.round(r.yaw.offsetDeg)}°; ≤${Math.round(r.yaw.limitDeg)}°)`,
    r.clear.ok?'✓ Clear':'! Cargo obscured',r.motion.ok?'✓ Slow enough':'… Wait for cargo motion'].join(' · ');
}
