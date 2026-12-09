import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CraneView } from '../src/crane-view.mjs';

test('Crane interpolation keeps cargo, claw and cable together, never extrapolates, and snaps across pause/attempt boundaries', () => {
  const v = new CraneView(new THREE.Scene(), new THREE.PerspectiveCamera(), {});
  v.roundId = 'round';
  for (const key of ['bridge', 'trolley', 'grabber', 'shadow']) v[key] = new THREE.Object3D();
  v.light = new THREE.PointLight();
  v.cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  const cargo = new THREE.Group();
  cargo.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  v.cargo.set('cargo', cargo);
  const snapshot = (x, time, extra = {}) => ({
    modeEpoch: 'epoch', roundId: 'round', attemptId: 'attempt', phase: 'LOADING', serverTime: time,
    job: { deck: {}, dock: { maxZ: 10 } },
    crane: { x, y: 4, z: 0, yaw: 0, holding: 'cargo' },
    cargo: [{ id: 'cargo', jobId: 'job-1', size: 'short', position: [x, 3, 0], quaternion: [0,0,0,1] }],
    ...extra,
  });
  v.update(snapshot(0, 100));
  v.update(snapshot(10, 200));
  v.frame(v.poseAt + 50);
  assert.ok(Math.abs(v.trolley.position.x - 5) < 1e-6);
  assert.ok(Math.abs(cargo.position.x - 5) < 1e-6);
  assert.equal(v.grabber.position.x, cargo.position.x);
  assert.equal(v.grabber.position.y, cargo.position.y + 1.2);
  assert.ok(Math.abs(v.cable.geometry.attributes.position.getX(1) - v.grabber.position.x) < 1e-6);
  v.frame(v.poseAt + 1000);
  assert.equal(cargo.position.x, 10, 'No prediction beyond the latest authoritative pose');
  v.update(snapshot(20, 300, { phase: 'PAUSED' }));
  assert.equal(cargo.position.x, 20, 'Pause snaps to the exact frozen scene');
  v.update(snapshot(30, 400));
  v.update(snapshot(40, 500, { attemptId: 'new-attempt' }));
  assert.equal(cargo.position.x, 40, 'An old attempt is never interpolated into a new attempt');
  v.dispose();
});
