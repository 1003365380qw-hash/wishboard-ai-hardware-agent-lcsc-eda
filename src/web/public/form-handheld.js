// All solids are in assembly coordinates. The cable and electronics are purchased.
export function handheld(c){
 const {p,i,M,keep,move,rotate,block,disk,join,cut,part,feature,rounded,fillet}=c
 const {width:w,height:h,wall:t,clearance:g}=p
 if(h<w+3||w<5*t+8)throw Error("卵形长度或内腔不足，请加长或减薄壁厚")
 const lip=w/2-t,band=1.4,r=w/2
 // The two sides share a tangent through the waist. The upper crown is fuller.
 const revolve=profile=>keep(M.revolve([profile],112))
 function half(sign,inset){
   const pts=[[0,0]]
   for(let k=0;k<=40;k++){
     const a=k*Math.PI/80,frac=Math.sin(a)
     const radius=(r-inset)*Math.cos(a)*(1+sign*.22*frac*frac*frac)
     pts.push([k===40?0:radius,(h/2-band/2-inset)*frac])
   }
   const shape=revolve(pts)
   return move(sign>0?shape:rotate(shape,[180,0,0]),0,0,sign*band/2)
 }
 const tongue=revolve([[lip-1.18,-3],[lip+.38,-3],[lip+.38,2.4],[lip+.1,2.72],[lip-1.18,2.72]])
 const lower=join(cut(half(-1,0),half(-1,t)),tongue)
 const upper=cut(half(1,0),half(1,t),disk(0,0,0,lip+.38+g,3,112))
 const edge=revolve([[lip+.38+g,-.7],[r-.24,-.7],[r-.05,-.49],[r-.05,.49],[r-.24,.7],[lip+.38+g,.7]])
 const bore=x=>disk(x,0,-h/2-3,2.3,t+6,48)
 part("shell-a","下半壳",i.wired?cut(lower,bore(0)):lower,"body",-17,"-z")
 part("shell-b","上半壳",upper,"lid",19)
 part("seam","嵌饰腰环",edge,"metal",-6)
 feature("board",0,0,0,{r:lip*.78})
 if(i.motor)feature("motor",0,0,h*.218,{r:Math.min(6,lip*.46),height:h*.24})
 if(i.battery)feature("cell",0,0,-h*.218,{r:Math.min(5.7,lip*.45),height:h*.26})
 if(!i.wired)return
 const rx=r+23,sw=17.6,sd=12.8,sh=46,center=(sh-h)/2
 const skin=Math.min(t,2.3),face=-sd/2
 const outer=fillet(rx,0,center,sw,sd,sh,5)
 const inset=fillet(rx,0,center,sw-2*skin,sd-2*skin,sh-2*skin,5-skin)
 const hollow=cut(outer,inset,bore(rx))
 const front=cut(hollow,block(rx,15,center-30,30,30,60))
 const back=cut(hollow,block(rx,-15,center-30,30,30,60))
 // Each key passes through a real opening. The wider base stays inside the case.
 const forward=(o,z)=>move(rotate(o,[90,0,0]),rx,0,center+z)
 const tools=[]
 for(const [j,at] of [9,-1.7,-12.4].entries()){
   const radius=j===1?3.65:3.22
   tools.push(forward(disk(0,0,0,radius+g,10,64),at))
   const button=revolve([[0,5.78-skin],[radius+.85,5.78-skin],[radius+.85,6.25-skin],[radius,6.25-skin],
     [radius,6.98],[radius-.11,7.22],[radius-.38,7.4],[radius-.78,7.48],[0,7.48]])
   const mark=j===1?cut(disk(0,0,6.96,1.67,1,48),disk(0,0,6.85,1.1,1.5,48)):
     j===0?join(block(0,0,6.96,3.5,.57,1),block(0,0,6.96,.57,3.5,1)):block(0,0,6.96,3.5,.57,1)
   part(["plus","mode","minus"][j],["加键","模式键","减键"][j],forward(cut(button,mark),at),j===1?"metal":"trim",0,"-y",{pull:19})
 }
 if(i.levels){
   const pitch=Math.min(2.12,10/i.levels),hole=Math.min(.57,pitch*.32)
   for(let j=0;j<i.levels;j++){
     const x=(j-(i.levels-1)/2)*pitch
     tools.push(forward(disk(x,0,0,hole,9,32),17.05))
     feature("lightpipe",rx+x,face+.2,center+17.05,{r:hole*.9,lit:j<3,pull:10})
   }
 }
 part("remote-face","线控前壳",cut(front,...tools),"lid",0,"-y",{pull:10})
 part("remote-back","线控后壳",back,"body",0,"y",{pull:-12})
 for(const x of [0,rx]){
   const relief=revolve([[1.34,-6.65],[1.85,-6.65],[2.03,-6.32],[2.3,-3],[2.75,-1.5],[3.25,-1],[3.25,-.48],
     [2.3-g,-.48],[2.3-g,1.28],[1.34,1.28]])
   part(x?"remote-boot":"body-boot",x?"线控护套":"主机护套",move(relief,x,0,-h/2),"trim",x?-5:-22,"-z")
 }
 feature("cord",0,0,-h/2-6.65,{end:rx,r:1.22})
}
