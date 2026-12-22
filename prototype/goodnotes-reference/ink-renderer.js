/* 自作の手書き描画。座標・太さは紙のサイズに対する比率で保存する。 */
(() => {
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function makeLayer(width,height,ratio){
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
 const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);return {canvas,ctx};
}
function smoothClosed(ctx,points){
 if(!points.length)return;
 const last=points[points.length-1],first=points[0];ctx.moveTo((last.x+first.x)/2,(last.y+first.y)/2);
 for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];ctx.quadraticCurveTo(a.x,a.y,(a.x+b.x)/2,(a.y+b.y)/2)}ctx.closePath();
}
function centreLine(ctx,points,w,h){
 const a=points[0];ctx.beginPath();ctx.moveTo(a[0]*w,a[1]*h);
 if(points.length===1){ctx.lineTo(a[0]*w+.01,a[1]*h+.01);return;}
 for(let i=1;i<points.length-1;i++){const p=points[i],n=points[i+1];ctx.quadraticCurveTo(p[0]*w,p[1]*h,(p[0]+n[0])*w/2,(p[1]+n[1])*h/2)}
 const p=points[points.length-1];ctx.lineTo(p[0]*w,p[1]*h);
}
function outline(ctx,path,w,h){
 const points=path.points,base=path.width*w;if(points.length===1){ctx.beginPath();ctx.arc(points[0][0]*w,points[0][1]*h,Math.max(.55,base*.35),0,Math.PI*2);ctx.fill();return;}
 const coords=points.map(p=>({x:p[0]*w,y:p[1]*h})),dist=[0];
 for(let i=1;i<coords.length;i++)dist[i]=dist[i-1]+Math.hypot(coords[i].x-coords[i-1].x,coords[i].y-coords[i-1].y);
 const total=dist[dist.length-1];if(total<.3){ctx.beginPath();ctx.arc(coords[0].x,coords[0].y,Math.max(.55,base*.35),0,Math.PI*2);ctx.fill();return;}
 const variation=({fine:.12,round:.18,bold:.38,brush:.8,pencil:.35,colorpencil:.35,sparkle:.25,glitter:.2})[path.pen]??.25;
 const taper=path.pen==='brush'?Math.min(28,total*.3):Math.min(9,total*.18),left=[],right=[];let filtered=1;
 for(let i=0;i<coords.length;i++){
  const p=coords[i],prev=coords[Math.max(0,i-1)],next=coords[Math.min(coords.length-1,i+1)];let dx=next.x-prev.x,dy=next.y-prev.y,len=Math.hypot(dx,dy)||1;
  const before=points[Math.max(0,i-1)],after=points[i],dt=Math.max(.1,(after[2]??0)-(before[2]??0)),speed=i?Math.hypot(p.x-prev.x,p.y-prev.y)/dt:0;
  const speedWidth=clamp(1.15-speed*.45,.42,1.15),pressure=Number.isFinite(after[3])?clamp(after[3],.08,1):.5;
  const target=clamp((1-variation)+variation*speedWidth*(.55+.9*pressure),.2,1.5);filtered=i?filtered*.55+target*.45:target;
  const edge=Math.min(1,(dist[i]+1)/Math.max(1,taper),(total-dist[i]+1)/Math.max(1,taper));const radius=Math.max(.4,base*.5*filtered*(.3+.7*edge));
  left.push({x:p.x-dy/len*radius,y:p.y+dx/len*radius});right.push({x:p.x+dy/len*radius,y:p.y-dx/len*radius});
 }
 ctx.beginPath();smoothClosed(ctx,left.concat(right.reverse()));ctx.fill();
}
function marker(ctx,path,w,h){
 const pts=path.points,base=path.width*w,angle=-Math.PI/4,dx=Math.cos(angle)*base/2,dy=Math.sin(angle)*base/2;ctx.beginPath();
 // Quads use a consistent winding: overlapping pieces are filled once.
 for(let i=0;i<pts.length-1;i++){
  let ax=pts[i][0]*w,ay=pts[i][1]*h,bx=pts[i+1][0]*w,by=pts[i+1][1]*h;
  if((bx-ax)*dy-(by-ay)*dx<0){[ax,bx]=[bx,ax];[ay,by]=[by,ay]}
  ctx.moveTo(ax-dx,ay-dy);ctx.lineTo(bx-dx,by-dy);ctx.lineTo(bx+dx,by+dy);ctx.lineTo(ax+dx,ay+dy);ctx.closePath();
 }
 if(pts.length===1){const x=pts[0][0]*w,y=pts[0][1]*h;ctx.moveTo(x-dx-1,y-dy-1);ctx.lineTo(x+dx-1,y+dy-1);ctx.lineTo(x+dx+1,y+dy+1);ctx.lineTo(x-dx+1,y-dy+1);ctx.closePath()}
 ctx.fill();
 // Give the fixed-angle nib a narrow thickness even when travel is parallel to it.
 centreLine(ctx,pts,w,h);ctx.lineWidth=Math.max(.6,base*.12);ctx.lineCap='butt';ctx.stroke();
}
function noise(ctx,path,w,h,erase){
 let seed=2166136261;for(const p of path.points){seed=Math.imul(seed^(Math.round(p[0]*10000)+Math.round(p[1]*10000)*31),16777619)>>>0}
 const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 ctx.save();if(erase)ctx.globalCompositeOperation='destination-out';ctx.fillStyle=erase?'rgba(0,0,0,.55)':'rgba(255,255,255,.85)';
 const width=path.width*w,pts=path.points;
 for(let i=0;i<pts.length;i++){
  const a=pts[Math.max(0,i-1)],b=pts[i],ax=a[0]*w,ay=a[1]*h,bx=b[0]*w,by=b[1]*h,dist=Math.hypot(bx-ax,by-ay),count=Math.max(1,Math.ceil(dist*width/(erase?16:24)));
  for(let j=0;j<count;j++){const t=rnd(),x=ax+(bx-ax)*t+(rnd()-.5)*width,y=ay+(by-ay)*t+(rnd()-.5)*width;ctx.beginPath();ctx.arc(x,y,erase?.35+rnd()*.7:.35+rnd()*.8,0,Math.PI*2);ctx.fill()}
 }ctx.restore();
}
function drawStroke(ctx,path,w,h){
 if(!path.points?.length)return;ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.fillStyle=path.color||'#000';ctx.strokeStyle=path.color||'#000';ctx.lineWidth=path.width*w;ctx.globalAlpha=path.alpha??1;
 if(!path.version||path.erase||path.pen==='dash'||path.pen==='dots'){
  ctx.setLineDash((path.erase?[]:(path.dash||[])).map(n=>n*w));if(path.glow&&!path.erase){ctx.shadowColor=path.color;ctx.shadowBlur=12}centreLine(ctx,path.points,w,h);ctx.stroke();
 }else if(path.pen==='marker'||path.pen==='hi')marker(ctx,path,w,h);
 else if(path.pen==='glitter'){
  ctx.shadowColor=path.color;ctx.shadowBlur=Math.max(5,path.width*w*2.2);outline(ctx,path,w,h);ctx.shadowBlur=0;ctx.fillStyle='#fff';const core={...path,width:path.width*.32};outline(ctx,core,w,h);
 }else {outline(ctx,path,w,h);if(path.pen==='sparkle')noise(ctx,path,w,h,false)}
 ctx.restore();
}
// The two cached bitmaps contain only completed operations. Active strokes are
// composed onto the visible canvases and never mutate the cached bitmaps.
function createCache(width,height,ratio=1){
 const markers=makeLayer(width,height,ratio),ink=makeLayer(width,height,ratio),scratch=makeLayer(width,height,ratio);
 function clear(layer){layer.ctx.clearRect(0,0,width,height)}
 function apply(path,markerCtx,inkCtx){
  if(!path?.points?.length)return;
  if(path.erase){for(const ctx of [markerCtx,inkCtx]){ctx.save();ctx.globalCompositeOperation='destination-out';drawStroke(ctx,{...path,color:'#000',alpha:1},width,height);ctx.restore()}return;}
  const isMarker=path.version&&(path.pen==='marker'||path.pen==='hi');clear(scratch);drawStroke(scratch.ctx,isMarker?{...path,alpha:1}:path,width,height);
  if(path.version&&(path.pen==='pencil'||path.pen==='colorpencil'))noise(scratch.ctx,path,width,height,true);
  const target=isMarker?markerCtx:inkCtx;target.save();target.globalCompositeOperation=isMarker?'multiply':'source-over';target.globalAlpha=isMarker?(path.alpha??1):1;target.drawImage(scratch.canvas,0,0,width,height);target.restore();
 }
 function rebuild(paths){clear(markers);clear(ink);for(const path of paths)apply(path,markers.ctx,ink.ctx)}
 function commit(path){apply(path,markers.ctx,ink.ctx)}
 function paint(inkOutput,markerOutput,current=null){
  markerOutput.clearRect(0,0,width,height);markerOutput.drawImage(markers.canvas,0,0,width,height);
  inkOutput.clearRect(0,0,width,height);inkOutput.drawImage(ink.canvas,0,0,width,height);
  if(current)apply(current,markerOutput,inkOutput);
 }
 return {rebuild,commit,paint};
}
function render(ctx,width,height,paths,markerOutput=null){
 const transform=ctx.getTransform(),ratio=Math.max(1,Math.abs(transform.a)||1),cache=createCache(width,height,ratio);
 cache.rebuild(paths);
 if(markerOutput){cache.paint(ctx,markerOutput);return;}
 const temp=makeLayer(width,height,ratio);cache.paint(ctx,temp.ctx);
 const combined=makeLayer(width,height,ratio);combined.ctx.drawImage(temp.canvas,0,0,width,height);combined.ctx.drawImage(ctx.canvas,0,0,width,height);
 ctx.clearRect(0,0,width,height);ctx.drawImage(combined.canvas,0,0,width,height);
}
window.InkRenderer={render,createCache};
})();
