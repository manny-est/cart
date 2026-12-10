import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildHarbor } from '../src/crane-harbor.mjs';
import { CraneView } from '../src/crane-view.mjs';
import { generateShip, CRANE_DEFAULTS } from '../src/crane.mjs';

test('Harbor art preserves loading/dock/pad footprints and keeps raised fittings outside playable surfaces', () => {
  for (const index of [1,4,12]) {
    const job = generateShip('harbor-visual', index, CRANE_DEFAULTS);
    const original = JSON.stringify(job);
    const view = new CraneView(new THREE.Scene(), new THREE.PerspectiveCamera(), {});
    const root = buildHarbor(view, job);
    root.updateMatrixWorld(true);
    for (const [name, area] of [['ship-loading-deck',job.deck],['concrete-quay',job.dock]]) {
      const bounds = new THREE.Box3().setFromObject(root.getObjectByName(name));
      for (const [actual, expected] of [[bounds.min.x,area.minX],[bounds.max.x,area.maxX],[bounds.min.z,area.minZ],[bounds.max.z,area.maxZ],[bounds.max.y,0]])
        assert.ok(Math.abs(actual-expected)<1e-5, `${name} retains the exact original surface`);
    }
    const water=new THREE.Box3().setFromObject(root.getObjectByName('harbor-water'));
    const land=new THREE.Box3().setFromObject(root.getObjectByName('port-land'));
    assert.ok(Math.abs(water.max.z-job.dock.minZ)<1e-5,'Water ends at the berth-facing shoreline');
    assert.ok(Math.abs(land.min.z-job.dock.minZ)<1e-5 && land.max.z>job.dock.maxZ+100,'Land continues behind the dock');
    const pads = root.children.filter(m => m.name === 'pickup-staging');
    assert.equal(pads.length, job.pads.length);
    pads.forEach((mesh,i) => {
      assert.equal(mesh.position.x,job.pads[i].x); assert.equal(mesh.position.z,job.pads[i].z);
      assert.equal(mesh.geometry.parameters.width,10); assert.equal(mesh.geometry.parameters.depth,10);
    });
    const check = (mesh, matrix) => {
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox.clone().applyMatrix4(matrix);
      if (box.max.y <= .08) return; // Existing pad/paint thickness is purely cosmetic.
      for (const area of [job.deck,job.dock]) {
        const overlaps = box.min.x < area.maxX && box.max.x > area.minX && box.min.z < area.maxZ && box.max.z > area.minZ;
        assert.equal(overlaps,false,`${mesh.name}: raised art must not suggest a new obstacle on playable surfaces`);
      }
    };
    root.traverse(mesh => {
      if (mesh.isInstancedMesh) {
        for(let i=0;i<mesh.count;i++) { const matrix = new THREE.Matrix4(); mesh.getMatrixAt(i,matrix); check(mesh,mesh.matrixWorld.clone().multiply(matrix)); }
      } else if (mesh.isMesh) check(mesh,mesh.matrixWorld);
    });
    assert.equal(JSON.stringify(job),original,'Visual construction never edits authoritative course data');
    view.dispose();
  }
});
