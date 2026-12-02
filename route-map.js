/* Geographic outlines are loaded once. A separate canvas animates the aircraft. */
(() => {
  'use strict';
  const tau = Math.PI*2, rad = Math.PI/180;
  const mercator = lat => Math.log(Math.tan(Math.PI/4+Math.max(-83,Math.min(83,lat))*rad/2))/rad;
  const near = (lon, target) => lon + 360*Math.round((target-lon)/360);
  const clamp = (v,min,max) => Math.max(min,Math.min(max,v));
  const names = [
    ['UNITED STATES',-99,36.9,'nation'],['CANADA',-108,54.1,'nation'],['MEXICO',-103.5,26.6,'nation'],
    ['Pacific Ocean',-133,34.8,'sea'],['Atlantic Ocean',-64,33,'sea'],['Gulf of Mexico',-91.6,25.7,'sea'],
    ['NORTH PACIFIC OCEAN',-171,28,'sea'],['South China Sea',114,15,'sea'],['Sea of Japan',135,40,'sea'],
    ['CHINA',104,33,'nation'],['JAPAN',139,35.4,'nation'],['RUSSIA',107,60,'nation'],['AUSTRALIA',134,-25,'nation'],['BRAZIL',-52,-12,'nation'],['INDIA',78,22,'nation'],
    ['Washington',-120.9,47.5],['Oregon',-120.1,43.8],['California',-119.3,35.9],['Nevada',-117,39.1],['Idaho',-114.7,44.3],['Montana',-110.3,47.1],
    ['Wyoming',-107.3,43.1],['Utah',-111.6,39.25],['Arizona',-111.7,34.3],['Colorado',-105.7,39],['New Mexico',-106,34.3],
    ['North Dakota',-100.5,47.55],['South Dakota',-100.4,44.5],['Nebraska',-99.8,41.6],['Kansas',-98.3,38.45],
    ['Oklahoma',-97.3,35.4],['Texas',-100.6,31.2],['Minnesota',-94.3,47.1],['Iowa',-93.55,42],['Missouri',-92.4,38.3],
    ['Arkansas',-92.5,34.7],['Wisconsin',-89.9,44.7],['Illinois',-89.2,39.6],['Michigan',-84.5,43.2],['Alberta',-115.3,52.35],
    ['Saskatchewan',-106,52.2],['Manitoba',-98,52.3],['Ontario',-85.5,50.7],['Quebec',-74,52.8],['British Columbia',-125.3,53.2],
    ['Louisiana',-92.7,31],['Tennessee',-86.3,35.8],['Georgia',-83.4,32.4],['Florida',-81.8,28.4]
  ];
  function arc(a,b) {
    const v = p => [Math.cos(p.lat*rad)*Math.cos(p.lon*rad),Math.cos(p.lat*rad)*Math.sin(p.lon*rad),Math.sin(p.lat*rad)];
    const x=v(a), y=v(b), d=Math.acos(clamp(x.reduce((s,k,i)=>s+k*y[i],0),-1,1)), sd=Math.sin(d);
    const endLon=near(b.lon,a.lon), pts=[];
    for(let i=0;i<=88;i++) {
      const t=i/88;
      let lon=a.lon+(endLon-a.lon)*t,lat=a.lat+(b.lat-a.lat)*t;
      if (Math.abs(sd)>.00001) {
        const m=Math.sin((1-t)*d)/sd, n=Math.sin(t*d)/sd;
        const p=x.map((k,j)=>k*m+y[j]*n);
        lon=near(Math.atan2(p[1],p[0])/rad,lon);lat=Math.atan2(p[2],Math.hypot(p[0],p[1]))/rad;
      }
      // A modest screen-space arc gives nearby airports a visible flight path.
      const lift=Math.sin(Math.PI*t)*Math.min(3.7, Math.abs(endLon-a.lon)*.056);
      pts.push([lon,mercator(lat)+lift]);
    }
    return pts;
  }
  const aircraft = new Path2D('M0 -18 C1.7 -18 2.6 -14.6 2.6 -11 L2.6 -4 L16 5.5 L16 8.3 L2.5 3.2 L1.7 12.7 L6.5 16.2 L6.5 18 L0 15.8 L-6.5 18 L-6.5 16.2 L-1.7 12.7 L-2.5 3.2 L-16 8.3 L-16 5.5 L-2.6 -4 L-2.6 -11 C-2.6 -14.6 -1.7 -18 0 -18 Z');
  const palettes = {
    light: {
      water:'#c0d4d1',land:['#eaece0','#e6e9da','#e8eadd','#e4e8d9'],coast:'#a9baad',borders:'#b5bfae',shoreline:'#afc5bf',
      grid:'rgba(84,111,102,.17)',nationLabel:'#82917d',waterLabel:'#718f8d',landLabel:'#8a9684',
      network:'#829787',airport:'#92a18e',airportEdge:'#eff2e7',
      labelBackground:'rgba(255,255,250,.94)',labelBorder:'#bcc5b6',labelCity:'#263f34',labelCode:'#687a67',
      routeHalo:'rgba(255,255,249,.88)',route:'#d66b3f',endpointHalo:'rgba(218,113,61,.17)',endpoint:'#e17c45',endpointEdge:'#fff9eb',
      planeShadow:'rgba(46,62,47,.27)',planeOutline:'#fffaf1',plane:'#d7612c'
    },
    dark: {
      water:'#18292d',land:['#2c3e35','#293b32','#2e4137','#2a3d35'],coast:'#5b7366',borders:'#465e51',shoreline:'#4b6867',
      grid:'rgba(143,176,172,.15)',nationLabel:'#a4b7a5',waterLabel:'#8aafb0',landLabel:'#95aa9a',
      network:'#81a394',airport:'#99b4a2',airportEdge:'#273b34',
      labelBackground:'rgba(30,46,40,.97)',labelBorder:'#688075',labelCity:'#eef5ef',labelCode:'#aec6b8',
      routeHalo:'rgba(16,27,24,.92)',route:'#ffa176',endpointHalo:'rgba(255,158,114,.23)',endpoint:'#ffa176',endpointEdge:'#31251e',
      planeShadow:'rgba(0,0,0,.45)',planeOutline:'#251c17',plane:'#ffab80'
    }
  };
  const palette = theme => theme === 'dark' ? palettes.dark : palettes.light;
  function create(host, airports, theme = 'light') {
    const base=document.createElement('canvas'), layer=document.createElement('canvas');
    for(const c of [base,layer]){c.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block';host.append(c);}
    host.style.cursor='grab';layer.setAttribute('aria-hidden','true');
    const ctx=base.getContext('2d'), anim=layer.getContext('2d');
    let w=0,h=0,dpr=1,scale=12,cx=-104,cy=mercator(39),progress=.42,flights=[],index=0;
    let selected=null,routes=[],codes=[],drag=null,transition=null;
    let colors=palette(theme);
    const data=window.ATLAS_GEOGRAPHY;
    const geo = rings => rings.map(ring=>{
      let last=ring[0][0];const pts=ring.map(([lon,lat])=>{last=near(lon,last);return[last,mercator(lat)];});
      const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);return{pts,min:Math.min(...xs),max:Math.max(...xs),low:Math.min(...ys),high:Math.max(...ys)};
    });
    const land=geo(data.land),states=geo(data.states),lakes=geo(data.lakes);
    const px=lon=>w/2+(lon-cx)*scale, py=y=>h/2-(y-cy)*scale;
    const pos=(lon,y)=>[px(near(lon,cx)),py(y)];
    const cityPoint=code=>{const p=airports[code];return pos(p.lon,mercator(p.lat));};
    const visible=(x,y,pad=10)=>x>=-pad&&y>=-pad&&x<=w+pad&&y<=h+pad;
    function polygons(set,fill,stroke,width) {
      ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.lineJoin='round';
      set.forEach((g,i)=>{
        if(py(g.low)<-2||py(g.high)>h+2)return;
        const shift=near((g.min+g.max)/2,cx)-(g.min+g.max)/2;
        for(const copy of [shift-360,shift,shift+360]){
          if(px(g.max+copy)<-2||px(g.min+copy)>w+2)continue;
          ctx.beginPath();g.pts.forEach(([x,y],i)=>i?ctx.lineTo(px(x+copy),py(y)):ctx.moveTo(px(x+copy),py(y)));ctx.closePath();
          if(fill){ctx.fillStyle=Array.isArray(fill)?fill[i%fill.length]:fill;ctx.fill();}
          if(stroke)ctx.stroke();
        }
      });
    }
    function routePoints(pts) {
      const mid=pts[Math.floor(pts.length/2)][0], shift=near(mid,cx)-mid;
      return pts.map(([lon,y])=>[px(lon+shift),py(y)]);
    }
    function line(c,pts) { if(!pts.length)return;c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke(); }
    function circle(c,x,y,r,fill,stroke,width=1) {
      c.beginPath();c.arc(x,y,r,0,tau);if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
    }
    function drawBase() {
      if(!w||!h)return;ctx.clearRect(0,0,w,h);ctx.fillStyle=colors.water;ctx.fillRect(0,0,w,h);
      polygons(land,colors.land,colors.coast,.9);
      polygons(states,null,colors.borders,.8);
      polygons(lakes,colors.water,colors.shoreline,.75);
      const step=scale>22?5:scale>8?10:scale>4?20:30;
      ctx.save();ctx.setLineDash([2,5]);ctx.strokeStyle=colors.grid;ctx.lineWidth=.65;
      for(let x=Math.floor((cx-w/2/scale)/step)*step;x<=cx+w/2/scale;x+=step)line(ctx,[[px(x),0],[px(x),h]]);
      for(let lat=-80;lat<=80;lat+=step){const y=py(mercator(lat));if(y>=0&&y<h)line(ctx,[[0,y],[w,y]]);}ctx.restore();
      const activeEnds=selected?[cityPoint(flights[index].from),cityPoint(flights[index].to)]:[];
      const placed=[];ctx.textAlign='center';ctx.textBaseline='middle';
      const labelNames=[...names].sort((a,b)=>(b[3]?1:0)-(a[3]?1:0));
      for(const [label,lon,lat,type] of labelNames) {
        const [x,y]=pos(lon,mercator(lat));if(!visible(x,y,5)||(!type&&scale<7)||(type==='nation'&&scale>37))continue;
        if(activeEnds.some(([a,b])=>Math.abs(x-a)<57&&Math.abs(y-b)<27))continue;
        ctx.font=type==='nation'?'600 13px "Segoe UI",Arial,sans-serif':type==='sea'?'italic 14px Georgia,serif':'11px "Segoe UI",Arial,sans-serif';
        ctx.letterSpacing=type==='nation'?'2.4px':type==='sea'?'1.1px':'.3px';
        const tw=ctx.measureText(label).width+7;if(placed.some(p=>Math.abs(x-p.x)<(p.w+tw)/2&&Math.abs(y-p.y)<15))continue;
        ctx.fillStyle=type==='nation'?colors.nationLabel:type==='sea'?colors.waterLabel:colors.landLabel;ctx.fillText(label,x,y);placed.push({x,y,w:tw});
      }
      ctx.letterSpacing='0px';
      ctx.save();ctx.strokeStyle=colors.network;ctx.lineWidth=1.15;ctx.globalAlpha=.73;ctx.setLineDash([3,4]);
      for(const path of routes)line(ctx,routePoints(path));ctx.restore();
      for(const code of codes){if(!airports[code])continue;const [x,y]=cityPoint(code);if(visible(x,y))circle(ctx,x,y,2.25,colors.airport,colors.airportEdge,.8);}
      drawFlight();
    }
    function activeLabel(code,at,left) {
      const label=airports[code].city||code;
      anim.font='600 13px "Segoe UI",Arial,sans-serif';const cityWidth=anim.measureText(label).width;
      const size=Math.ceil(cityWidth+47), height=27;
      let x=clamp(at[0]+(left?-size+2:-3),5,Math.max(5,w-size-5));
      let y=at[1]+12;if(y+height>h-4)y=at[1]-39;
      anim.beginPath();anim.roundRect(x,y,size,height,5);anim.fillStyle=colors.labelBackground;anim.fill();anim.strokeStyle=colors.labelBorder;anim.lineWidth=.8;anim.stroke();
      anim.textBaseline='middle';anim.textAlign='left';anim.fillStyle=colors.labelCity;anim.fillText(label,x+7,y+13.5);
      anim.fillStyle=colors.labelCode;anim.font='600 10px Consolas,monospace';anim.fillText(code,x+cityWidth+14,y+14);
    }
    function drawFlight() {
      if(!w||!h)return;
      anim.clearRect(0,0,w,h);
      if(transition){
        const {outgoing,eased}=transition;
        drawRoute(outgoing.path,outgoing.flight,outgoing.position,1-eased);
      }
      drawRoute(selected,flights[index],progress,transition?.eased ?? 1);
    }
    function drawRoute(path,f,position,opacity) {
      if(!path||opacity<=0)return;
      anim.save();
      anim.globalAlpha=opacity;
      const pts=routePoints(path), t=position*(pts.length-1), i=Math.min(pts.length-2,Math.floor(t)), part=t-i;
      const p=[pts[i][0]+(pts[i+1][0]-pts[i][0])*part,pts[i][1]+(pts[i+1][1]-pts[i][1])*part];
      anim.lineCap='round';anim.setLineDash([]);anim.lineWidth=4.2;anim.strokeStyle=colors.routeHalo;line(anim,pts);
      anim.strokeStyle=colors.route;anim.lineWidth=2.1;anim.setLineDash([5,4]);line(anim,pts);anim.setLineDash([]);anim.lineWidth=2.6;line(anim,[...pts.slice(0,i+1),p]);
      const start=pts[0], end=pts.at(-1);
      for(const at of [start,end]){circle(anim,...at,9,colors.endpointHalo);circle(anim,...at,4.6,colors.endpoint,colors.endpointEdge,1.8);}
      if(visible(...start))activeLabel(f.from,start,start[0]<end[0]);
      if(visible(...end))activeLabel(f.to,end,end[0]<start[0]);
      anim.save();anim.translate(...p);anim.rotate(Math.atan2(pts[i+1][1]-pts[i][1],pts[i+1][0]-pts[i][0])+Math.PI/2);
      anim.shadowColor=colors.planeShadow;anim.shadowBlur=3;anim.shadowOffsetY=1.5;anim.scale(.92,.92);
      anim.strokeStyle=colors.planeOutline;anim.lineJoin='round';anim.lineWidth=3;anim.stroke(aircraft);anim.shadowColor='transparent';anim.fillStyle=colors.plane;anim.fill(aircraft);anim.restore();
      anim.restore();
    }
    function fittedView() {
      const f=flights[index];
      if(!selected)return {cx:-97,cy:mercator(36),scale:w/110};
      if((f.from==='SFO'&&f.to==='ORD')||(f.from==='ORD'&&f.to==='SFO')){
        return {cx:-104,cy:mercator(39.65),scale:Math.min(w/67,h/31)};
      }
      const xs=selected.map(p=>p[0]),ys=selected.map(p=>p[1]);
      const x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);
      const aspect=w/h, minSpan=Math.max(7,Math.min(22,Math.hypot(x2-x1,y2-y1)*.64));
      return {cx:(x1+x2)/2,cy:(y1+y2)/2,
        scale:clamp(Math.min(w/(Math.max(minSpan,x2-x1)*1.53+4),h/(Math.max(minSpan/aspect,y2-y1)*1.65+4)),1,95)};
    }
    function fit() {
      transition=null;
      if(!w||!h)return;
      ({cx,cy,scale}=fittedView());
      drawBase();
    }
    function resize() {
      const box=host.getBoundingClientRect();if(!box.width||!box.height)return;
      w=box.width;h=box.height;dpr=Math.min(window.devicePixelRatio||1,2);
      for(const c of [base,layer]){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);c.getContext('2d').setTransform(dpr,0,0,dpr,0,0);}
      fit();
    }
    function setFlights(list,chosen,{position=progress,duration=0}={}) {
      const outgoing={path:selected,flight:flights[index],position:progress};
      const changed=flights!==list;flights=list;index=chosen;
      if(changed){const pairs=new Set();routes=[];codes=[...new Set(list.flatMap(f=>[f.from,f.to]))];
        for(const f of list){const k=[f.from,f.to].sort().join(':');if(pairs.has(k)||!airports[f.from]||!airports[f.to])continue;pairs.add(k);routes.push(arc(airports[f.from],airports[f.to]));}}
      const f=list[chosen];
      selected=f&&airports[f.from]&&airports[f.to]?arc(airports[f.from],airports[f.to]):null;
      progress=position;
      if(!duration||!outgoing.path||!selected||!w||!h){fit();return;}
      const destination=fittedView();
      destination.cx=near(destination.cx,cx);
      const commonScale=Math.min(scale,destination.scale);
      const travel=Math.hypot((destination.cx-cx)*commonScale/w,(destination.cy-cy)*commonScale/h);
      transition={outgoing,start:{cx,cy,scale},destination,duration,elapsed:0,eased:0,
        pullback:Math.log1p(Math.max(0,travel-.35))};
      drawBase();
    }
    function advanceTransition(delta) {
      if(!transition)return false;
      if(!delta)return true;
      const {start,destination,duration,pullback}=transition;
      transition.elapsed+=delta;
      const t=Math.min(1,transition.elapsed/duration);
      if(t===1){
        ({cx,cy,scale}=destination);
        transition=null;
      } else {
        const eased=t*t*(3-2*t);
        transition.eased=eased;
        cx=start.cx+(destination.cx-start.cx)*eased;
        cy=start.cy+(destination.cy-start.cy)*eased;
        // Zoom out along longer pans so the camera can cover the gap without rushing.
        scale=start.scale*(destination.scale/start.scale)**eased * Math.exp(-Math.sin(Math.PI*eased)*pullback);
      }
      drawBase();
      return true;
    }
    function setProgress(t,{seek=false}={}) {
      progress=clamp(t,0,1);
      if(seek&&transition)fit();
      else drawFlight();
    }
    function zoom(factor,x=w/2,y=h/2) {
      const nextScale=clamp(scale*factor,Math.max(1,w/365),170);
      if(nextScale===scale&&!transition)return;
      transition=null;
      const offset=1/scale-1/nextScale;
      cx+=(x-w/2)*offset;
      cy=clamp(cy-(y-h/2)*offset,-140,140);
      scale=nextScale;
      drawBase();
    }
    host.addEventListener('wheel',e=>{
      const unit=e.deltaMode;
      if(!e.deltaY||e.ctrlKey||e.metaKey)return;
      e.preventDefault();
      const pixels=e.deltaY*(unit===1?16:unit===2?h:1);
      const {left,top}=host.getBoundingClientRect();
      zoom(Math.exp(-clamp(pixels,-200,200)*.0025),e.clientX-left,e.clientY-top);
    },{passive:false});
    host.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      if(transition){transition=null;drawBase();}
      drag=[e.clientX,e.clientY,cx,cy];host.setPointerCapture(e.pointerId);host.style.cursor='grabbing';
    });
    host.addEventListener('pointermove',e=>{if(!drag)return;cx=drag[2]-(e.clientX-drag[0])/scale;cy=clamp(drag[3]+(e.clientY-drag[1])/scale,-140,140);drawBase();});
    const release=()=>{drag=null;host.style.cursor='grab';};host.addEventListener('pointerup',release);host.addEventListener('pointercancel',release);
    function setTheme(theme) {
      const next=palette(theme);
      if(next===colors)return;
      colors=next;
      drawBase();
    }
    new ResizeObserver(resize).observe(host);resize();
    return{setFlights,setProgress,advanceTransition,zoom,fit,setTheme};
  }
  window.AtlasMap={create};
})();
