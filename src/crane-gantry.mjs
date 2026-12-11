import * as THREE from 'three';

// Render-only cantilever gantry. Both portal frames stand on the wharf side;
// the travelling crosshead preserves the existing crane's X/Z control envelope.
export function buildDockGantry(view, job, crane) {
  const d=job.deck, q=job.dock, cx=(d.minX+d.maxX)/2, width=d.maxX-d.minX;
  const root=new THREE.Group(); root.name='dock-gantry'; view.root.add(root);
  const steel=view.material('#e1b650'), dark=view.material('#53636a'), pale=view.material('#d7d8c0');
  const unit=new THREE.BoxGeometry(1,1,1); view.geometries.push(unit);
  const box=(size,pos,mat=steel,name)=>{
    const mesh=new THREE.Mesh(unit,mat);mesh.scale.set(...size);mesh.position.set(...pos);
    mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh); if(name)mesh.name=name; return mesh;
  };
  const bracing=new Map();
  const member=(a,b,thickness,mat=steel)=>{
    const start=new THREE.Vector3(...a), end=new THREE.Vector3(...b), delta=end.clone().sub(start);
    const transform=new THREE.Object3D();
    transform.position.copy(start).add(end).multiplyScalar(.5);
    transform.scale.set(thickness,delta.length(),thickness);
    transform.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());transform.updateMatrix();
    if(!bracing.has(mat))bracing.set(mat,[]);bracing.get(mat).push(transform.matrix.clone());
  };
  const front=q.minZ+3, rear=q.maxZ+9, tip=d.minZ-3, back=rear+6;
  for(const x of [d.minX-4,d.maxX+4]) {
    for(const z of [front,rear]) {
      const footing=box([4,.8,5],[x,.2,z],dark,'dock-gantry-foot');
      footing.userData.structuralFoot=true;
      box([2,24,2],[x,12.6,z],steel,'dock-gantry-leg');
    }
    // Wharf-side bracing and the high pylon carry the seaward cantilever.
    member([x,2,front],[x,24,rear],.65);
    member([x,2,rear],[x,24,front],.65);
    box([1.2,10,1.2],[x,29.5,front+1],steel,'gantry-pylon');
    box([1.3,1,back-tip],[x,27,(back+tip)/2],steel,'seaward-boom');
    box([.8,.7,back-tip],[x,25.35,(back+tip)/2],dark,'crosshead-runway');
    for(let z=tip;z<back;z+=6) {
      const end=Math.min(z+6,back);
      member([x,25.35,z],[x,27,end],.22);
      member([x,27,z],[x,25.35,end],.22);
    }
    member([x,34.5,front+1],[x,27,tip+1],.16,pale);
    member([x,34.5,front+1],[x,27,back],.16,pale);
    box([3.3,3.5,7],[x,25.5,back-1],dark,'gantry-counterweight');
  }
  // The portals connect only on land; nothing lands on the vessel.
  for(const z of [front,rear]) box([width+10,1.1,1.4],[cx,24.6,z]);
  box([width+24,.06,.3],[cx,.02,front],dark,'wharf-crane-rail');
  box([width+24,.12,.3],[cx,-.14,rear],dark,'wharf-crane-rail');
  const bridge=view.box([width+9,1.6,1.8],[cx,24,crane.z],steel,root);bridge.name='travelling-crosshead';
  for(const x of [-(width/2+4),width/2+4]) {
    const shoe=view.box([1.8,.5,2.5],[x,1.05,0],dark,bridge);
    shoe.name='crosshead-runner';
  }
  for(const [material,matrices] of bracing) {
    const mesh=new THREE.InstancedMesh(unit,material,matrices.length);
    matrices.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.castShadow=true;mesh.receiveShadow=true;
    mesh.name='gantry-bracing';root.add(mesh);
  }
  return {root,bridge};
}
