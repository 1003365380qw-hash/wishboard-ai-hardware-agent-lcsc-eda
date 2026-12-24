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
 const foot=rounded(0,y,z,53,34,5,13)
 const tongue=rounded(0,y,z-3,30,18,4,5)
 const stem=rounded(0,y,z+3,i.local?.column?.stem??26,17,post-6,8)
 const bearing=disk(0,y,top-5,18,5,96)
 const pin=disk(0,y,top-.6,6.5,10,72)
 const stop=disk(0,y+13,top-.25,1.9,3.25,40)
 const column=cut(join(tongue,foot,stem,bearing,pin,stop),...screwHoles,disk(0,y,top-5,1.3,16,32))
 part("column","支架立柱与限位轴",column,"trim",30)
 const track=[],r=1.9+g,step=Math.max(1,Math.ceil(sweep/4))
 for(let k=0;k<=step;k++){
   const a=(k/step-.5)*sweep*Math.PI/180
   track.push(disk(Math.sin(a)*13,y+Math.cos(a)*13,top-1,r,4.35,32))
 }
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
 const cradle=cut(join(hub,neck,tray),disk(0,y,top-1,6.5+g,12,72),...track)
 part("cradle","平板托架",cradle,"lid",65,"z",{pivot:[0,y,top]})
 feature("pivot",0,y,top+10,{sweep,post,slot,angle:p.angle})
}
