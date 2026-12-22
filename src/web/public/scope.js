// First-order equivalent circuits with an ideal PWM source.
// Sample the exact exponential over each interval. Initial state is zero.
// The scale and units follow the selected net, never an unrelated demo.
export function studyNets(nets){
 const pairs=nets.includes("MOT_A")&&nets.includes("MOT_B")?["MOT_A − MOT_B"]:[]
 return pairs.concat(["KEY_IN","SDA","SCL","TEMP_DQ","LED_EN","VIB_EN","VIO","VCC","VIN"].filter(n=>nets.includes(n)))
}
export function sampleStudy(nets,level=3,settings={}){
 const available=studyNets(nets)
 const net=available.includes(settings.net)?settings.net:available[0]||"端口"
 const motor=net==="MOT_A − MOT_B"
 const {supply=motor?3.7:3.3,r=motor?30:10000,reactive=motor?3:22,frequency=500}=settings
 if(![r,supply,reactive,frequency,level].every(x=>Number.isFinite(x)&&x>0&&x<=1e7))throw Error("请检查激励及负载参数")
 const tau=motor?reactive*.001/r:r*reactive*1e-9
 const duty=Math.min(5,Math.max(1,Math.round(level)))/5,dt=1/frequency/200
 const target=motor?supply*1000/r:supply
 const data=[]
 let value=0,peak=0
 for(let j=0;j<=800;j++){
   const v=j%200<Math.round(duty*200)?supply:0
   data.push([j*dt*1000,v,value])
   peak=Math.max(value,peak)
   const goal=v?target:0
   value=goal+(value-goal)*Math.exp(-dt/tau)
 }
 return {motor,net,duty,supply,r,reactive,frequency,target,peak,data,tau,unit:motor?"mA":"V",
   detail:"假设 "+supply+" V · "+(r>=1000?r/1000+" kΩ":r+" Ω")+" · "+reactive+
    (motor?" mH，忽略反电动势和驱动损耗":" nF，未计走线与器件偏差")}
}

export function spiceDeck(s){
 const period=1/s.frequency
 const rise=period*1e-6
 const drive=s.duty===1?String(s.supply):"PULSE(0 "+s.supply+" 0 "+rise+" "+rise+" "+(period*s.duty-rise)+" "+period+")"
 return ["WishBoard - isolated "+(s.motor?"RL":"RC")+" equivalent, not the assembled product",
  "* "+s.net.replace(" − "," to ")+"  DC assumptions only, zero initial state",
  "Vdrive drive 0 "+drive,"Rload drive load "+s.r,s.motor?"Lwinding load 0 "+s.reactive+"m IC=0":"Cload load 0 "+s.reactive+"n IC=0",
  ".tran "+period/200+" "+period*4+" 0 "+period/500+" UIC",
  ".print tran V(drive) "+(s.motor?"I(Lwinding)":"V(load)"),".end",""].join("\n")
}
export function sampleCSV(s){
 return ["time_ms,drive_V,"+(s.motor?"winding_mA":"load_V"),...s.data.map(([ms,v,x])=>[Number(ms.toPrecision(9)),v,Number(x.toPrecision(9))].join(","))].join("\r\n")
}

function actuator(motor){
 if(!motor)return '<g stroke="#91b6c4" fill="none" stroke-width="3"><path d="M40 150H65l7 -12 10 24 10 -24 10 24 10 -24 10 24 7 -12H192V184M168 184H216M168 196H216M192 196V230H40V150"/><circle cx="192" cy="150" r="5" fill="#54ded6"/><rect x="128" y="78" width="38" height="44" rx="6"/><rect id="chargeBar" x="132" y="82" width="30" height="36" fill="#eab077" stroke="none"/></g>'
 return '<defs><linearGradient id="steel" x2=".9" y2=".5"><stop stop-color="#cedfe3"/><stop offset=".45" stop-color="#5f7f8e"/><stop offset="1" stop-color="#304757"/></linearGradient><linearGradient id="weight"><stop stop-color="#f1c994"/><stop offset="1" stop-color="#a0673f"/></linearGradient></defs>'+
 '<circle cx="150" cy="157" r="110" stroke="#2b4854" fill="none" stroke-dasharray="2 7" stroke-width="5"/>'+
 '<circle id="pulseRing" cx="150" cy="157" r="102" stroke="#59e4d4" stroke-width="2" fill="none"/>'+
 '<circle cx="150" cy="157" r="85" fill="url(#steel)"/><circle cx="150" cy="157" r="78" fill="#152c3a"/>'+
 Array.from({length:12},(_,i)=>'<rect x="139" y="86" width="22" height="33" rx="6" fill="#9f603d" stroke="#e7a678" transform="rotate('+30*i+' 150 157)"/>').join("")+
 '<circle cx="150" cy="157" r="53" fill="#466673"/><circle cx="150" cy="157" r="48" fill="#142733"/>'+
 '<g id="eccentric"><path d="M90 157A60 60 0 0 1 210 157Z" stroke="#efbe8c" stroke-width="2" fill="url(#weight)"/><circle cx="150" cy="117" r="5" fill="#755537"/></g>'+
 '<circle cx="150" cy="157" r="19" fill="url(#steel)"/><circle cx="150" cy="157" r="9" fill="#263d48"/>'
}

export function scopeDrawing(s){
 const {motor,net,unit,data,target,supply}=s
 const path=(n,base,max)=>data.map((p,j)=>(j?"L":"M")+(j*.75)+" "+(base-84*p[n]/max).toFixed(2)).join("")
 const axes=[0,1,2,3,4,5,6,7,8].map(t=>'<path d="M'+(340+t*75)+' 48v242"/><text x="'+(340+t*75)+'" y="318">'+Number(data[100*t][0].toPrecision(3))+'</text>').join("")
 const guides=[58,100,142,196,238,280].map(y=>'<path d="M340 '+y+'h600"/>').join("")
 return '<svg class="scope-svg" viewBox="0 0 1000 346" role="img" aria-label="'+net+' 输入与负载瞬态响应">'+
 '<text x="150" y="31" text-anchor="middle">'+(motor?"偏心电机 · 动作示意":"RC 负载 · 充放电示意")+'</text>'+actuator(motor)+
 '<text id="scopeTime" text-anchor="middle" x="150" y="309"></text><g class="gridlines" text-anchor="middle">'+axes+guides+'</g>'+
 '<text class="source" x="340" y="31">CH 1　'+(motor?net:"激励")+'</text><text id="driveValue" class="source" x="940" y="31" text-anchor="end"/>'+
 '<text class="response" x="340" y="174">CH 2　'+(motor?"绕组电流":net+" · 电容电压")+'</text><text class="response" id="loadValue" x="940" y="174" text-anchor="end"/>'+
 '<g class="traces" transform="translate(340 0)"><path stroke="#57e1db" d="'+path(1,142,supply)+'"/><path stroke="#ffb571" d="'+path(2,280,target)+'"/>'+
 '<path id="scopeCursor" stroke="#daeeee" stroke-dasharray="4 5" d="M0 44V293"/>'+
 '<circle id="driveDot" r="5" fill="#57e1db"/><circle id="loadDot" r="5" fill="#ffb571"/></g><text x="959" y="318">ms</text></svg>'
}

export function drawSample(root,s,ratio){
 const j=Math.round(800*ratio),[t,v,a]=s.data[j],x=j*.75
 const find=id=>root.querySelector("#"+id)
 find("driveValue").textContent=v.toFixed(2)+" V"
 find("loadValue").textContent=a.toFixed(s.motor?1:2)+" "+s.unit
 find("scopeTime").textContent="t = "+t.toFixed(2)+" ms"
 const move=(el,y)=>find(el).setAttribute("transform","translate("+x+" "+y+")")
 move("scopeCursor",0);move("driveDot",142-v*84/s.supply);move("loadDot",280-a*84/s.target)
 if(s.motor){
   find("pulseRing").setAttribute("opacity",(.15+.85*a/s.target).toFixed(2))
   find("eccentric").setAttribute("transform","rotate("+ratio*3600*s.duty+" 150 157)")
 }else find("chargeBar").setAttribute("transform","translate(0 "+(118*(1-a/s.target))+") scale(1 "+a/s.target+")")
}
