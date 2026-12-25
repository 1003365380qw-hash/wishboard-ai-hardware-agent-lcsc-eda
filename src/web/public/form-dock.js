// Coordinates of sockets, printable seats and external devices are shared.
export function flushDock(c,x,y,r,id,name,kind){
 const {p,holes,rounded,disk,cut,part,feature}=c
 const z=p.height,fit=p.clearance
 const buds=kind==="buds",w=buds?62:2*r+5,d=buds?49:w
 const face=(inset,a,h)=>buds?rounded(x,y,a,w-2*inset,d-2*inset,h,13-inset):disk(x,y,a,r+2.5-inset,h,96)
 holes.push(face(-fit,z-4,6),disk(x,y,z-9,12,9,56))
 const seat=cut(face(0,z-4,4),face(2.5-fit,z-3,6),disk(x,y,z-6,8,5,48))
 part(id,name,seat,"trim",26)
 feature(kind,x,y,z-3,{a:0,r,flush:true})
}

// Vertical pin, annular track with physical stops, and a single rotating cradle.
// The slot is swept by the guide post. Angle is measured about Z, never pitch.
export function swivelStand(c,y){
 const {M,p,i,move,rotate,join,cut,keep,rounded,disk,block,part,feature,holes,fillet}=c
 const {height:z,post,slot,clearance:g}=p,top=z+post
 const sweep=i.rotate?p.sweep:0
 const socket=rounded(0,y,z-3.3,30+g*2,18+g*2,5,5+g)
 holes.push(socket)
 const screwHoles=[]
 for(const x of [-10,10]){
   holes.push(disk(x,y,z-8,1.8,8))
   screwHoles.push(disk(x,y,z-4,1.32,11))
 }
 const bottom=i.local?.column?.axis==="base",two=i.local?.column?.segments===2
 const foot=bottom?disk(0,y,z,21,6,96):rounded(0,y,z,53,34,5,13)
 const tongue=rounded(0,y,z-3,30,18,4,5)
 const plane=bottom?z+6:top,pivot=[0,y,plane]
 const stop=disk(0,y+13,plane-.25,1.9,3.25,40)
 const track=[],r=1.9+g,step=Math.max(1,Math.ceil(sweep/4))
 for(let k=0;k<=step;k++){
   const a=(k/step-.5)*sweep*Math.PI/180
   track.push(disk(Math.sin(a)*13,y+Math.cos(a)*13,plane-1,r,4.35,32))
 }
 const widthStem=i.local?.column?.stem??(two?17:26),depthStem=Math.min(widthStem,17)
 const start=bottom?plane+5:z+3,mid=Math.round((start+top)*.5)
 const stem=(lo,hi,w,d)=>rounded(0,y,lo,w,d,hi-lo,Math.min(8,d/2))
 const end=bottom?join(disk(0,y,top-3,12,3,72),rounded(0,y,top-1,11,9,8,2)):
   join(disk(0,y,top-5,18,5,96),disk(0,y,top-.6,6.5,10,72),stop)
 let mount
 if(bottom){
   // The original lid, locating pocket and two fixing holes stay unchanged.
   // Insert the captive screw from underneath before mounting the foot.
   const shoe=cut(join(tongue,foot,stop),...screwHoles,disk(0,y,z-4,6+g,11,72),disk(0,y,z-4,8,4,72))
   part("swivel-foot","固定轴座与限位销",shoe,"trim",24)
   const rotor=join(disk(0,y,plane,19,6,96),disk(0,y,z+.4,6,7,72))
   mount=cut(rotor,...track,disk(0,y,z-1,1.35,12,40))
 }else mount=join(foot,tongue)
 const lower=bottom?stem(start,two?mid:top-2,widthStem,depthStem):join(mount,stem(start,two?mid:top-2,widthStem,depthStem))
 const upper=two?join(end,stem(mid,top-2,widthStem-3,depthStem-3)):end
 const topBore=disk(0,y,bottom?top-9:top-5,1.3,bottom?20:16,32)
 if(two){
   // A keyed slip joint with a transverse through bolt. Both ends have shoulders.
   const key=rounded(0,y,mid,9,7,14,2)
   const pocket=rounded(0,y,mid,9+2*g,7+2*g,14+g,2+g)
   const cross=move(rotate(disk(0,0,-24,1.55,48,32),[90,0,0]),0,y,mid+7)
   const cuff=disk(0,y,mid-2,Math.max(widthStem/2,depthStem/2)+.6,2,72)
   part("column","下段立柱"+(bottom?"与转盘":""),cut(join(lower,cuff),cross,...bottom?[]:screwHoles),"trim",42,"z",bottom?{pivot}:{})
   part("mast-upper","上段立柱",cut(upper,pocket,cross,topBore),"metal",70,"z",bottom?{pivot}:{})
   part("locating-key","定位榫",cut(key,cross),"metal",74,"z",bottom?{pivot}:undefined)
   feature("crossBolt",0,y,mid+7,{rise:54,span:depthStem+1,pivot:bottom?pivot:undefined})
 }else part("column",bottom?"立柱与旋转盘":"支架立柱与限位轴",cut(join(lower,upper),topBore,...bottom?[]:screwHoles),"trim",bottom?42:30,"z",bottom?{pivot}:{})
 const hub=disk(0,y,top,18,10,96)
 const a=slot+g*2
 const width=i.local?.cradle?.back??108
 const core=fillet(0,0,38,width,6,66,2.95)
 const wings=[-1,1].map(sign=>join(
   fillet(sign*36,-a/2-3,7,32,a+15,7,3),
   fillet(sign*36,-a-6,12,32,6,16,2.9)))
 const bridge=rounded(0,1.6,3,96,8.8,10,4)
 const tray=move(rotate(join(core,bridge,...wings),[-(90-p.angle),0,0]),0,y+1,top+7)
 // Bearing connects to the back via a rib, leaving space in front for the tablet.
 const neck=rounded(0,y+11,top+6,22,11,17,4)
 const cradle=bottom?cut(join(hub,neck,tray),rounded(0,y,top-1,11+2*g,9+2*g,8+g,2+g),disk(0,y,top-1,1.8,12,40)):
   cut(join(hub,neck,tray),disk(0,y,top-1,6.5+g,12,72),...track)
 const rise=two?98:bottom?68:65
 part("cradle","平板托架",cradle,"lid",rise,"z",{pivot})
 feature("pivot",0,y,bottom?z:top+10,{sweep,post,slot,angle:p.angle,bottom,rise:bottom?14:rise+18})
 if(bottom)feature("topBolt",0,y,top+10,{rise:rise+16})
}
