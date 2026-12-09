import * as THREE from 'three';

// Cosmetic harbor only. The existing deck/dock bounds and pickup centers stay at y=0.
// Raised fittings sit outside those footprints; deck bays are paint, never obstacles.
export function buildHarbor(view, job) {
  const d = job.deck, q = job.dock;
  const cx = (d.minX + d.maxX) / 2, cz = (d.minZ + d.maxZ) / 2;
  const width = d.maxX - d.minX, beam = d.maxZ - d.minZ;
  const quayWidth = q.maxX - q.minX, quayDepth = q.maxZ - q.minZ;
  const root = new THREE.Group(); root.name = 'harbor'; view.root.add(root);
  const palette = new Map();
  const material = color => {
    if (!palette.has(color)) palette.set(color, view.material(color));
    return palette.get(color);
  };
  const box = (size, position, color, name) => {
    const mesh = view.box(size, position, material(color), root);
    if (name) mesh.name = name;
    return mesh;
  };
  const batch = (items, color, name, cylinder = false) => {
    const geometry = cylinder ? new THREE.CylinderGeometry(1, 1, 1, 8) : new THREE.BoxGeometry(1,1,1);
    view.geometries.push(geometry);
    const mesh = new THREE.InstancedMesh(geometry, material(color), items.length);
    const transform = new THREE.Object3D();
    items.forEach(({size, position, yaw = 0}, i) => {
      transform.position.set(...position); transform.scale.set(...size); transform.rotation.set(0,yaw,0);
      transform.updateMatrix(); mesh.setMatrixAt(i, transform.matrix);
    });
    mesh.name = name; mesh.castShadow = true; mesh.receiveShadow = true;
    root.add(mesh); return mesh;
  };

  // Keep the old water elevation and every traversable top surface exactly where they were.
  box([width + 90,1,beam + 100], [0,-5,-5], '#448e9b', 'harbor-water');
  box([quayWidth,4,quayDepth], [(q.minX+q.maxX)/2,-2,(q.minZ+q.maxZ)/2], '#a6b0ad', 'concrete-quay');
  box([quayWidth,.6,.12], [(q.minX+q.maxX)/2,-.4,q.minZ-.06], '#637579', 'quay-steel-edge');
  box([quayWidth,.5,.18], [(q.minX+q.maxX)/2,-2.8,q.minZ-.09], '#718486');
  const seams=[], edgePaint=[], fenders=[], fenderBrackets=[], stems=[], caps=[], feet=[];
  for (let x=q.minX+8; x<q.maxX; x+=12) {
    seams.push({size:[.045,.012,quayDepth],position:[x,.007,(q.minZ+q.maxZ)/2]});
    fenders.push({size:[1.1,2.6,.8],position:[x,-1.9,q.minZ-.45]});
    fenderBrackets.push({size:[1.9,.22,.5],position:[x,-.65,q.minZ-.25]});
    // Outboard brackets keep all raised posts clear of the original dry landing area.
    feet.push({size:[1.8,.3,1.1],position:[x,-.22,q.minZ-.65]});
    stems.push({size:[.3,1.1,.3],position:[x,.4,q.minZ-.72]});
    caps.push({size:[.55,.22,.55],position:[x,1.02,q.minZ-.72]});
  }
  box([.12,.6,quayDepth],[q.maxX+.06,-.4,(q.minZ+q.maxZ)/2],'#637579');
  for (let z=q.minZ+4; z<q.maxZ-2; z+=8) {
    fenders.push({size:[.8,2.6,1.1],position:[q.maxX+.45,-1.9,z]});
    fenderBrackets.push({size:[.5,.22,1.9],position:[q.maxX+.25,-.65,z]});
    feet.push({size:[1.1,.3,1.8],position:[q.maxX+.65,-.22,z]});
    stems.push({size:[.3,1.1,.3],position:[q.maxX+.72,.4,z]});
    caps.push({size:[.55,.22,.55],position:[q.maxX+.72,1.02,z]});
  }
  for (let z=q.minZ+6; z<q.maxZ; z+=6)
    seams.push({size:[quayWidth,.012,.045],position:[(q.minX+q.maxX)/2,.007,z]});
  for (let x=q.minX+.5; x<q.maxX-.5; x+=2)
    edgePaint.push({size:[.8,.018,.8],position:[x,.012,q.minZ+.65],yaw:Math.PI/4});
  batch(seams,'#8c9a98','quay-expansion-joints');
  box([quayWidth,.01,1.3],[(q.minX+q.maxX)/2,.005,q.minZ+.65],'#495953','quay-safety-band');
  batch(edgePaint,'#edc85e','quay-hazard-markings');
  batch(fenders,'#293d43','rubber-quay-fenders');
  batch(fenderBrackets,'#c2c9bb','fender-mounts');
  batch(feet,'#657477','bollard-brackets');
  batch(stems,'#48595a','mooring-bollards',true);
  batch(caps,'#dfbd60','bollard-caps',true);

  const stageLines=[];
  for (const p of job.pads) {
    box([10,.06,10],[p.x,.03,p.z],'#788b89','pickup-staging');
    for (const sign of [-1,1]) {
      stageLines.push({size:[9.7,.015,.16],position:[p.x,.068,p.z+sign*4.8]});
      stageLines.push({size:[.16,.015,9.7],position:[p.x+sign*4.8,.068,p.z]});
    }
  }
  batch(stageLines,'#f0d681','pickup-staging-outlines');

  // Faceted, flared hull: bow at -X and a broad transom/bridge at +X.
  const outline = [
    [d.minX-14,cz], [d.minX-5,d.minZ-1.8], [d.maxX+7,d.minZ-1.8],
    [d.maxX+13,d.minZ+1.5], [d.maxX+13,d.maxZ-1.5],
    [d.maxX+7,d.maxZ+1.8], [d.minX-5,d.maxZ+1.8],
  ];
  const shell = (bottom, top, lowerScale, upperScale, color, name) => {
    const positions=[];
    const point=(p,y,scale)=>[cx+(p[0]-cx)*scale,y,cz+(p[1]-cz)*scale];
    for (let i=0; i<outline.length; i++) {
      const a=outline[i], b=outline[(i+1)%outline.length];
      const loA=point(a,bottom,lowerScale),loB=point(b,bottom,lowerScale);
      const hiA=point(a,top,upperScale),hiB=point(b,top,upperScale);
      positions.push(...loA,...hiA,...hiB,...loA,...hiB,...loB);
      positions.push(cx,top,cz,...hiB,...hiA);
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.computeVertexNormals(); view.geometries.push(geometry);
    const mat=material(color); mat.side=THREE.DoubleSide;
    const mesh=new THREE.Mesh(geometry,mat); mesh.name=name; mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);
  };
  shell(-5.2,-2.9,.85,.94,'#a45545','ship-lower-hull');
  shell(-2.9,-2.65,.94,.95,'#dfd4b4','ship-waterline-band');
  shell(-2.65,-.12,.95,1,'#244b61','ship-hull');
  // Exact original loading surface; end decks are visibly separate and below it.
  box([width,1,beam],[cx,-.5,cz],'#718c8b','ship-loading-deck');

  const bayPaint=[];
  for (let col=0; col<5; col++) for (let row=0; row<4; row++) {
    const x=d.minX+(col+.5)*width/5, z=d.minZ+(row+.5)*beam/4;
    const halfX=width/10-.7, halfZ=beam/8-.45;
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      bayPaint.push({size:[1.2,.015,.09],position:[x+sx*(halfX-.6),.012,z+sz*halfZ]});
      bayPaint.push({size:[.09,.015,.8],position:[x+sx*halfX,.012,z+sz*(halfZ-.4)]});
    }
  }
  batch(bayPaint,'#c4d4c7','painted-container-bays');
  const deckEdge=[];
  for (const z of [d.minZ+.12,d.maxZ-.12]) deckEdge.push({size:[width-.25,.015,.1],position:[cx,.012,z]});
  for (const x of [d.minX+.12,d.maxX-.12]) deckEdge.push({size:[.1,.015,beam-.25],position:[x,.012,cz]});
  batch(deckEdge,'#eacb71','loading-deck-boundary');

  // Aft accommodation block, bridge wings and wrap-around windows, all beyond maxX.
  const aft=d.maxX+8, houseBeam=Math.max(8,beam*.52), bridgeBeam=Math.min(beam*.85,houseBeam+6);
  box([8,6,houseBeam],[aft,2.9,cz],'#e6e6d2','ship-superstructure');
  box([9,1.3,bridgeBeam],[aft-.5,6.5,cz],'#f0eedb','ship-bridge');
  for (const x of [aft-5.05,aft+4.05])
    box([.12,.7,bridgeBeam-1],[x,6.55,cz],'#355d6b','bridge-windows');
  for (const z of [cz-bridgeBeam/2-.07,cz+bridgeBeam/2+.07])
    box([6,.7,.12],[aft-.5,6.55,z],'#355d6b');
  box([9.3,.22,bridgeBeam+.4],[aft-.5,7.27,cz],'#b7c5bb');
  box([2.5,4,2.8],[d.maxX+10,8,cz+houseBeam*.2],'#b75d47','ship-funnel');
  box([2.65,.8,2.95],[d.maxX+10,10,cz+houseBeam*.2],'#34474c');
  box([.28,5.6,.28],[aft-2,10.1,cz],'#dedfc9','ship-mast');
  box([.16,.16,5],[aft-2,11.3,cz],'#dedfc9');
  box([2.5,.25,.45],[aft-2,12.7,cz],'#dedfc9','ship-radar');
  box([.55,.4,.4],[aft-2,11.3,cz+2.6],'#719b79');
  box([.55,.4,.4],[aft-2,11.3,cz-2.6],'#be6550');
  const portholes=[];
  for (const x of [aft-2,aft+.5,aft+2.5]) for (const y of [1.5,3.5])
    portholes.push({size:[.7,.55,.1],position:[x,y,cz+houseBeam/2+.06]});
  batch(portholes,'#547980','accommodation-windows');

  // Foredeck capstan and anchor cheeks do not intrude on the rectangular loading deck.
  box([2,.7,3],[d.minX-6,.2,cz],'#b4bcae','foredeck-winch');
  box([.35,1.3,2.2],[d.minX-7.8,-1.3,d.maxZ+.65],'#142e39','bow-anchor');
  box([1.6,.35,2.2],[d.minX-7.8,-1.9,d.maxZ+.65],'#142e39');
  return root;
}
