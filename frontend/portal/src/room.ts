import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export function mountRoom(canvas: HTMLCanvasElement, open: (id:number)=>void) {
  const renderer = new T.WebGLRenderer({canvas, alpha:true, antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-6,6,5,-5,.1,60);
  const sun = new T.DirectionalLight(0xffe1b5, 2.3);
  sun.position.set(4,9,5);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-7,right:7,top:7,bottom:-7});
  sun.shadow.normalBias=.018;
  scene.add(sun,new T.HemisphereLight(0xfff7ef,0xffd4bc,1.75));
  const oak=0xc58958, dark=0x734634, ivory=0xffefd2, sage=0x729980, clay=0xcb6847, ink=0x303947;
  let zone=-1;
  const mats=new Map<number,T.MeshStandardMaterial>();
  const shapes=new Map<string,T.BufferGeometry>();
  function item(x:number,y:number,z:number,w:number,h:number,d:number,c:number,type='box'){
    const key=type==='box'?[w,h,d].join():type;
    if(!shapes.has(key)) shapes.set(key,type==='box'?new RoundedBoxGeometry(w,h,d,1,Math.min(.055,w/3,h/3,d/3)):
      type==='ball'?new T.SphereGeometry(.5,20,14):new T.CylinderGeometry(type==='cone'?0:.5,.5,1,28));
    if(!mats.has(c)) mats.set(c,new T.MeshStandardMaterial({color:c,roughness:.86}));
    const mesh=new T.Mesh(shapes.get(key),mats.get(c));
    if(type!=='box')mesh.scale.set(w,h,d);
    mesh.position.set(x,y,z);
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.userData.zone=zone;
    scene.add(mesh);
    return mesh;
  }
  const box=item;
  const ball=(x:number,y:number,z:number,w:number,h:number,d:number,c:number)=>item(x,y,z,w,h,d,c,'ball');
  function plant(x:number,y:number,z:number,s:number){
    item(x,y+.24*s,z,.58*s,.48*s,.58*s,clay,'pot');
    item(x,y+.47*s,z,.65*s,.12*s,.65*s,0xe39064,'pot');
    for(let i=0;i<9;i++){
      const a=i*2.4,r=.31*s;
      const leaf=ball(x+Math.sin(a)*r,y+(.86+i%3*.19)*s,z+Math.cos(a)*r,.29*s,(.92+i%3*.24)*s,.22*s,[sage,0x44785e,0x9ab967][i%3]);
      leaf.rotation.order='YXZ'; leaf.rotation.y=a;leaf.rotation.x=.68-i%3*.18;
    }
  }
  // Raised floor and two plaster walls
  box(0,-.26,0,8.3,.48,6.7,dark);
  for(let i=0;i<13;i++)box(0,0,i*.5-3,8.1,.13,.494,[0xdca472,0xe5af7d,0xe6b887][i%3]);
  box(0,2.45,-3.24,8.3,5,.2,0xffdeb0);
  box(-4.04,2.45,0,.2,5,6.65,0xf5cc9e);
  for(const x of [-4,4])box(x,2.47,-3.15,.17,5,.26,oak);
  box(-4,2.47,3.22,.24,5,.18,oak);
  box(0,5,-3.22,8.35,.14,.28,oak);
  box(-4,5,0,.28,.14,6.7,oak);
  // Window with layered hillside view
  box(-3.91,3,1.27,.15,3,3.08,dark);
  const sky=box(-3.8,3,1.27,.08,2.8,2.84,0x95d7e7);
  sky.material.emissive.setHex(0x466775);
  ball(-3.72,3.85,1.87,.09,.58,.58,0xffed91);
  for(let i=0;i<4;i++)ball(-3.71,2.16,.32+i*.64,.14,1+i%2*.58,.93,[0x759d87,0x92c594][i%2]);
  for(const z of [-.15,1.27,2.69])box(-3.61,3,z,.14,2.95,.09,ivory);
  for(const y of [1.58,3.18,4.42])box(-3.61,y,1.27,.14,.1,3,ivory);
  box(-3.65,1.55,1.27,.6,.13,3.25,oak);
  plant(-3.54,1.61,2.32,.45);
  plant(-3.17,.07,2.16,1.34);
  // Braided rug
  for(let i=0;i<4;i++)item(.3,.09+i*.016,1,5.3-i*.34,.04,3.9-i*.3,[0xb54f36,ivory,0xe09b62,0xecc08d][i],'rug');
  zone=0;
  box(-.94,1.5,-1.99,5.1,.2,1.82,oak);
  for(const x of [-3.17,1.22])for(const z of [-2.6,-1.36])box(x,.77,z,.19,1.45,.19,dark);
  box(-2.69,.76,-1.97,1.1,1.4,1.4,dark);
  for(let i=0;i<3;i++){box(-2.69,.34+i*.43,-1.24,1,.38,.1,oak);box(-2.69,.34+i*.43,-1.16,.36,.055,.06,ivory)}
  box(-1,1.94,-2.48,.22,.72,.24,ink);
  box(-1,1.66,-2.48,.95,.09,.5,ink);
  box(-1,2.66,-2.48,2.64,1.56,.2,ink);
  box(-1,2.68,-2.36,2.45,1.34,.05,0x263949);
  for(let i=0;i<8;i++){
    const len=.42+((i*7)%5)*.25;
    box(-2.06+len/2+(i%3)*.13,3.17-i*.14,-2.32,len,.056,.025,[0xffae75,0x89d9ba,0xffdb94][i%3]);
  }
  box(-1,1.64,-1.52,1.63,.09,.59,dark);
  for(let i=0;i<10;i++)for(let j=0;j<4;j++)box(-1.69+i*.152,1.71,-1.72+j*.13,.134,.065,.11,i===0?clay:ivory);
  ball(.09,1.68,-1.5,.27,.17,.39,ivory);
  plant(-3,1.6,-2.18,.6);
  // Desk lamp
  item(.89,1.65,-2.44,.55,.09,.55,dark,'pot');
  box(.89,2.19,-2.44,.07,1.08,.07,dark);
  item(.89,2.88,-2.44,.88,.83,.88,clay,'cone');
  ball(.89,2.49,-2.44,.45,.21,.45,0xffdd70).material.emissive.setHex(0xffba3a);
  const lamp=new T.PointLight(0xffa02a,4,3);lamp.position.set(.89,2.33,-2.44);scene.add(lamp);
  // Chair
  zone=-1;
  for(const x of [-1.49,-.51])for(const z of [-.81,.1])box(x,.5,z,.1,.89,.1,dark);
  box(-1,.96,-.35,1.38,.28,1.28,sage);
  box(-1,1.49,.25,1.42,1.16,.23,sage);
  box(-1,1.57,.39,1.08,.13,.07,0x547b64);
  // Bookshelf
  zone=1;
  for(const x of [1.94,3.79])box(x,1.99,-2.54,.14,3.9,1.06,dark);
  for(let i=0;i<5;i++){
    const y=.2+i*.89;
    box(2.86,y,-2.54,1.84,.13,1.04,oak);
    if(i===4)break;
    for(let k=0;k<7;k++){
      const h=.47+((k*3+i)%5)*.07;
      box(2.17+k*.222,y+.07+h/2,-2.45,.199,h,.63,[sage,clay,ivory,ink,0xe6ab4a][(i+k)%5]);
      box(2.17+k*.222,y+.21,-2.12,.16,.03,.02,ivory);
    }
  }
  plant(2.62,3.83,-2.5,.73);
  zone=2;
  // A framed landscape print
  box(-1.12,4.15,-3.06,1.92,1.24,.13,dark);
  box(-1.12,4.15,-2.98,1.76,1.1,.05,ivory);
  ball(-.84,4.29,-2.92,.5,.5,.05,clay);
  for(let i=0;i<2;i++)ball(-1.48+i*.65,3.92,-2.89+i*.03,.91,.43,.06,i?sage:0x456854);
  zone=3;
  // Low coffee table and open laptop
  for(const x of [1.74,3])for(const z of [-.53,.52])box(x,.42,z,.14,.7,.14,dark);
  box(2.38,.8,0,2.34,.17,1.64,oak);
  box(2.33,.94,.08,1.43,.09,.92,ivory);
  box(2.33,1.41,-.41,1.47,.97,.09,ink);
  box(2.33,1.41,-.35,1.33,.83,.04,0x69b4b3);
  box(2.33,1.4,-.29,.09,.47,.04,ivory);
  for(const d of [-1,1])box(2.33+d*.09,1.27,-.28,.09,.31,.04,ivory).rotation.z=d*-.79;
  for(let i=0;i<4;i++)box(2.33,1,.1-i*.1,1.14,.02,.066,ink);
  item(3.26,1.07,.36,.3,.37,.3,clay,'pot');
  item(3.26,1.26,.36,.24,.01,.24,dark,'pot');
  // Sleeping ginger cat
  zone=-1;
  const fur=0xe68b42;
  ball(.8,.48,1.94,1.64,.76,1.1,fur);
  ball(.21,.55,2.13,.86,.79,.78,fur);
  for(const d of [-1,1]){
    item(.21+d*.25,.9,2.12,.32,.4,.29,fur,'cone');
    box(.21+d*.154,.59,2.49,.115,.032,.04,dark);
    ball(.25+d*.2,.27,2.46,.31,.19,.26,ivory);
  }
  ball(.21,.48,2.52,.105,.08,.08,dark);
  ball(1.12,.31,2.39,1.14,.28,.35,0xbc602d);
  for(let i=0;i<3;i++)ball(.79+i*.23,.79,1.98,.105,.16,.49,0xbc602d);
  const ray = new T.Raycaster();
  let angle=.68, start=0, from=0;
  function draw(){
    const ratio=canvas.clientWidth/canvas.clientHeight;
    const half=Math.max(6.85,5.8/ratio);
    Object.assign(camera,{left:-half*ratio,right:half*ratio,top:half,bottom:-half});
    camera.position.set(14*Math.sin(angle),11.6,14*Math.cos(angle));
    camera.lookAt(0,2.05,0);
    camera.top -= half*.075; camera.bottom -= half*.075;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  const observer=new ResizeObserver(()=>{
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false); draw();
  });
  observer.observe(canvas);
  function hit(e:PointerEvent){
    const r=canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
    return ray.intersectObjects(scene.children,false)[0]?.object.userData.zone ?? -1;
  }
  canvas.onpointerdown=e=>{start=e.clientX;from=angle;canvas.setPointerCapture(e.pointerId)};
  canvas.onpointermove=e=>{
    if(canvas.hasPointerCapture(e.pointerId)){
      angle=T.MathUtils.clamp(from-(e.clientX-start)*.006,.19,1.34);draw();
    } else canvas.style.cursor=hit(e)>=0?'pointer':'grab';
  };
  canvas.onpointerup=e=>{if(Math.abs(e.clientX-start)<5 && hit(e)>=0)open(hit(e))};
  return ()=>{
    observer.disconnect();
    canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=null;
    shapes.forEach(g=>g.dispose());mats.forEach(m=>m.dispose());sun.shadow.dispose();renderer.dispose();
  };
}
