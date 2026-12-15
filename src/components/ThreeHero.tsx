"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";

type PortalTarget = { route: string; label: string };

export default function ThreeHero() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current; if (!el) return;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, el.clientWidth / el.clientHeight, .1, 100);
    camera.position.set(0, 0, 11.5);
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    el.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 1.05));
    const key = new THREE.DirectionalLight(0xffe8c4, 3.1); key.position.set(3, 5, 7); scene.add(key);
    const rim = new THREE.PointLight(0xc6a66b, 24, 18); rim.position.set(0, 2, 4); scene.add(rim);
    const cool = new THREE.PointLight(0x7198c4, 14, 20); cool.position.set(-4, -2, 2); scene.add(cool);

    // Deep-stage floor grid adds perspective and spatial depth.
    const grid = new THREE.GridHelper(18, 36, 0x8f754a, 0x34445a);
    grid.position.set(0, -2.65, -1.8); grid.rotation.x = 0;
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMaterials.forEach(m => { m.transparent = true; m.opacity = .18; });
    scene.add(grid);

    const central = new THREE.Group(); scene.add(central);
    const device = new THREE.Group(); device.scale.setScalar(1.2); central.add(device);
    // Sculpted smartphone silhouette with metallic side rails.
    const phoneShape = new THREE.Shape();
    const w = 1.28, h = 2.48, r = .18;
    phoneShape.moveTo(-w/2+r, -h/2); phoneShape.lineTo(w/2-r, -h/2); phoneShape.quadraticCurveTo(w/2, -h/2, w/2, -h/2+r);
    phoneShape.lineTo(w/2, h/2-r); phoneShape.quadraticCurveTo(w/2, h/2, w/2-r, h/2);
    phoneShape.lineTo(-w/2+r, h/2); phoneShape.quadraticCurveTo(-w/2, h/2, -w/2, h/2-r);
    phoneShape.lineTo(-w/2, -h/2+r); phoneShape.quadraticCurveTo(-w/2, -h/2, -w/2+r, -h/2);
    const phoneGeo = new THREE.ExtrudeGeometry(phoneShape, { depth: .12, bevelEnabled: true, bevelSegments: 4, steps: 1, bevelSize: .045, bevelThickness: .045 });
    const phone = new THREE.Mesh(phoneGeo, new THREE.MeshStandardMaterial({ color: 0x111722, metalness: .92, roughness: .22 }));
    phone.position.set(0, -.02, .25); device.add(phone);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 2.34), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    screen.position.set(0, -.02, .405); device.add(screen);
    const loader = new THREE.TextureLoader();
    loader.load("/images/yaga/phone-front.png", tex => { tex.colorSpace = THREE.SRGBColorSpace; (screen.material as THREE.MeshBasicMaterial).map = tex; (screen.material as THREE.MeshBasicMaterial).needsUpdate = true; });
    const speaker = new THREE.Mesh(new THREE.BoxGeometry(.28,.025,.018), new THREE.MeshStandardMaterial({color:0x080b10,metalness:.7,roughness:.25}));
    speaker.position.set(0,1.12,.43); device.add(speaker);
    const cameraDot = new THREE.Mesh(new THREE.CircleGeometry(.035,24),new THREE.MeshBasicMaterial({color:0x05080d}));
    cameraDot.position.set(.23,1.12,.43); device.add(cameraDot);

    // Metallic orbital rings around the device.
    const ringMaterial = new THREE.MeshStandardMaterial({ color: 0xc6a66b, metalness: .85, roughness: .2, emissive: 0x5a3e16, emissiveIntensity: .55 });
    const orbitA = new THREE.Mesh(new THREE.TorusGeometry(2.75,.024,12,180),ringMaterial); orbitA.rotation.x = 1.13; orbitA.rotation.y = .22; orbitA.position.z = -.25; central.add(orbitA);
    const orbitB = new THREE.Mesh(new THREE.TorusGeometry(3.25,.012,8,180),new THREE.MeshBasicMaterial({color:0xd8bd8a,transparent:true,opacity:.45})); orbitB.rotation.x = 1.35; orbitB.rotation.y = -.3; orbitB.position.z = -.7; central.add(orbitB);
    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(1.95,.07,12,120),new THREE.MeshBasicMaterial({color:0xc6a66b,transparent:true,opacity:.16})); glowRing.position.z = -.4; central.add(glowRing);

    // Three clickable business portals in a shallow orbit.
    const portalDefs = [
      { title:"HOT DEALS", subtitle:"Retail & commerce", route:"/yaga-hot-deals", img:"/images/yaga/hot-deals.png", color:"#d9b875", hex:0xd9b875, x:-2.7, y:1.0, z:.2 },
      { title:"WHOLESALE", subtitle:"B2B & distribution", route:"/yagawholesale", img:"/images/yaga/wholesale.png", color:"#9fb8d2", hex:0x9fb8d2, x:2.7, y:.95, z:.15 },
      { title:"DIGI NEXUS", subtitle:"Digital & growth", route:"/digital-marketing", img:"/images/yaga/digi-nexus.png", color:"#d9b875", hex:0xd9b875, x:0, y:-2.0, z:.85 }
    ];
    const interactive: THREE.Object3D[] = [];
    const portalGroups: THREE.Group[] = [];
    portalDefs.forEach((p,i)=>{
      const g = new THREE.Group(); g.position.set(p.x,p.y,p.z); g.userData.baseY=p.y; g.userData.phase=i*2;
      const outer = new THREE.Mesh(new THREE.TorusGeometry(1.05,.028,12,80),new THREE.MeshStandardMaterial({color:p.hex,metalness:.85,roughness:.18,emissive:p.hex,emissiveIntensity:.3}));
      outer.rotation.y = -.18; g.add(outer);
      const inner = new THREE.Mesh(new THREE.TorusGeometry(.92,.009,8,80),new THREE.MeshBasicMaterial({color:p.hex,transparent:true,opacity:.5}));
      inner.rotation.y = -.18; inner.position.z=.015; g.add(inner);
      const panelMat = new THREE.MeshBasicMaterial({transparent:false,side:THREE.DoubleSide,toneMapped:false});
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.75,.985),panelMat);
      loader.load(p.img, tex => { tex.colorSpace = THREE.SRGBColorSpace; panelMat.map = tex; panelMat.needsUpdate = true; });
      panel.position.z=.08; panel.userData.target={route:p.route,label:p.title} satisfies PortalTarget; g.add(panel); interactive.push(panel);
      const halo = new THREE.PointLight(p.hex,5,3); halo.position.z=.3; g.add(halo);
      central.add(g); portalGroups.push(g);
    });

    // Floating image satellites use the user's supplied image assets.
    const satelliteSpecs = [
      {url:"/images/yaga/phone-graphite-rear.png",x:-3.9,y:-1.0,z:-.2,rot:.13},
      {url:"/images/yaga/phone-champagne-rear.png",x:3.9,y:-1.05,z:-.25,rot:-.12},
      {url:"/images/yaga/business-portal.png",x:0,y:2.75,z:-.65,rot:0}
    ];
    const satellites: THREE.Mesh[]=[];
    satelliteSpecs.forEach((s,i)=>loader.load(s.url,tex=>{
      tex.colorSpace=THREE.SRGBColorSpace;
      const m=new THREE.Mesh(new THREE.PlaneGeometry(i===2?2.3:2.15,i===2?1.28:1.2),new THREE.MeshBasicMaterial({map:tex,transparent:true,side:THREE.DoubleSide,toneMapped:false}));
      m.position.set(s.x,s.y,s.z);m.rotation.z=s.rot;m.userData.baseY=s.y;m.userData.phase=i*1.7;central.add(m);satellites.push(m);
    }));

    // Fine particles, kept intentionally restrained for a premium look.
    const particleCount=520, particlePositions=new Float32Array(particleCount*3);
    for(let i=0;i<particleCount;i++){particlePositions[i*3]=(Math.random()-.5)*10;particlePositions[i*3+1]=(Math.random()-.5)*7;particlePositions[i*3+2]=(Math.random()-.5)*5-1;}
    const particleGeo=new THREE.BufferGeometry();particleGeo.setAttribute("position",new THREE.BufferAttribute(particlePositions,3));
    const particles=new THREE.Points(particleGeo,new THREE.PointsMaterial({color:0xd6b979,size:.022,transparent:true,opacity:.7}));scene.add(particles);

    const raycaster=new THREE.Raycaster(), pointer=new THREE.Vector2();
    let px=0,py=0,downX=0,downY=0,dragging=false,dragged=false,t=0,raf=0;
    const setPointer=(e:PointerEvent)=>{const b=el.getBoundingClientRect();pointer.x=((e.clientX-b.left)/b.width)*2-1;pointer.y=-((e.clientY-b.top)/b.height)*2+1;px=pointer.x;py=pointer.y;};
    const onMove=(e:PointerEvent)=>{setPointer(e);if(dragging){const dx=e.clientX-downX,dy=e.clientY-downY;if(Math.abs(dx)+Math.abs(dy)>4)dragged=true;central.rotation.y+=dx*.003;central.rotation.x+=dy*.002;downX=e.clientX;downY=e.clientY;}};
    const onDown=(e:PointerEvent)=>{dragging=true;dragged=false;downX=e.clientX;downY=e.clientY;el.setPointerCapture?.(e.pointerId);};
    const onUp=()=>{dragging=false;};
    const onClick=()=>{if(dragged)return;raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObjects(interactive,false)[0];const target=hit?.object.userData.target as PortalTarget|undefined;if(target)window.location.assign(target.route);};
    el.addEventListener("pointermove",onMove);el.addEventListener("pointerdown",onDown);el.addEventListener("pointerup",onUp);el.addEventListener("pointercancel",onUp);el.addEventListener("click",onClick);
    const resize=()=>{camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();renderer.setSize(el.clientWidth,el.clientHeight);};
    window.addEventListener("resize",resize);
    const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animate=()=>{raf=requestAnimationFrame(animate);t+=.01;
      if(!reduce){if(!dragging){central.rotation.y+=(px*.075-central.rotation.y)*.012;central.rotation.x+=(-py*.035-central.rotation.x)*.012;}central.position.y=Math.sin(t*.7)*.045;orbitA.rotation.z=t*.13;orbitB.rotation.z=-t*.08;glowRing.rotation.z=t*.18;portalGroups.forEach(g=>{g.position.y=(g.userData.baseY as number)+Math.sin(t*1.1+(g.userData.phase as number))*.11;g.rotation.y=Math.sin(t*.55+(g.userData.phase as number))*.08;});satellites.forEach(m=>m.position.y=(m.userData.baseY as number)+Math.sin(t*.9+(m.userData.phase as number))*.09);particles.rotation.y=t*.012;}
      raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObjects(interactive,false)[0];renderer.domElement.style.cursor=hit?"pointer":dragging?"grabbing":"grab";
      renderer.render(scene,camera);
    };animate();
    return ()=>{cancelAnimationFrame(raf);window.removeEventListener("resize",resize);el.removeEventListener("pointermove",onMove);el.removeEventListener("pointerdown",onDown);el.removeEventListener("pointerup",onUp);el.removeEventListener("pointercancel",onUp);el.removeEventListener("click",onClick);scene.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.Points){o.geometry.dispose();const m=o.material;if(Array.isArray(m))m.forEach(x=>{if("map" in x && x.map)x.map.dispose();x.dispose();});else{if("map" in m && m.map)m.map.dispose();m.dispose();}}});renderer.dispose();if(el.contains(renderer.domElement))el.removeChild(renderer.domElement);};
  },[]);
  return <div ref={host} className="three-host three-interactive" aria-label="Interactive 3D YAGA GROUP scene. Drag to rotate and click a business portal to open it." />;
}
