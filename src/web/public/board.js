// Concept render from the selected BOM. Positions are illustrative, not a PCB layout.
// Board-space units are 1/15 mm at the default size. Height projects vertically on screen.
let instance = 0;
const boardMark = `<g transform="translate(58 47)" stroke-linecap="round" stroke-linejoin="round">
  <path d="M3 7 11 29 19.9 9 28.7 29 37 7M12 3 14 8M26 8l2-5" fill="none" stroke="#f2fae5" stroke-width="4.6"/>
  <g fill="#f2fae5"><circle cx="3.6" cy="7" r="3.6"/><circle cx="36.4" cy="7" r="3.6"/>
    <circle cx="11" cy="29" r="3.6"/><circle cx="28.7" cy="29" r="3.6"/></g>
  <g fill="#10784d"><circle cx="11" cy="29" r="1.5"/><circle cx="28.7" cy="29" r="1.5"/></g>
</g>`;
const round = value => +value.toFixed(2);
const repeat = (count,draw) => Array.from({length:count},(_,index)=>draw(index)).join("");
const group = (content,attributes="") => `<g ${attributes}>${content}</g>`;
const move = (x,y,content) => group(content,`transform="translate(${round(x)} ${round(y)})"`);
const rect = (x,y,w,h,r,fill,attributes="") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${attributes}/>`;
const dot = (x,y,r,fill,attributes="") =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${attributes}/>`;
const path = (d,fill,attributes="") => `<path d="${d}" fill="${fill}" ${attributes}/>`;
const line = (d,color,width,opacity=1) =>
  path(d,"none",`stroke="${color}" stroke-width="${width}" opacity="${opacity}"`);
const silk = (x,y,label,size=17,anchor="middle",fill="#f8fff0",weight=600) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${fill}">${label}</text>`;

function materials(id) {
  const metal = (name,colors,angle='x2="0" y2="100%"') =>
    `<linearGradient id="${id}${name}" ${angle}>${colors.split(" ").map((color,index,all)=>
      `<stop offset="${round(100*index/(all.length-1))}%" stop-color="#${color}"/>`).join("")}</linearGradient>`;
  const across = 'x2="100%" y2="0"';
  const diagonal = 'x2="78%" y2="90%"';
  return `<defs>
    ${metal("mask","29a36f 13865a 07794e 006342 004c35",diagonal)}
    ${metal("boardEdge","83b185 1a694d 134434 0d372e 051e1b")}
    ${metal("gold","a76920 f2be55 fff8ac ffc95f d48620",diagonal)}
    ${metal("brass","905116 fcca61 fffbb5 f4c159 ac6118 783c0e",across)}
    ${metal("chip","4b5351 333838 25282a 181c1e",diagonal)}
    ${metal("plastic","646a69 3d4043 212323 303333")}
    ${metal("ceramic","f4d29d eac18e c78b54 915632")}
    ${metal("red","ffb175 ff553b ef2d1b b60709")}
    ${metal("silver","686f71 e4e8e9 fffffa a8b5bf 5f666b b7c3cd f3f9ff 8b9292",diagonal)}
    ${metal("lead","656d73 f9ffff c7ccd1 676b74 464953 91999f f9ffff 9ba1a6")}
    ${metal("shell","4f545b 939da3 d4dee6 ffffff e4e9ed c1cace a1a8b1 7a848c 4e535b a4afb7",across)}
    ${metal("rim","fffffe d8dde0 858f9a 636974 adb3bc fffffe")}
    ${metal("cavity","080c0e 151820 333b42")}
    <filter id="${id}grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".59" numOctaves="3" stitchTiles="stitch"/>
      <feColorMatrix type="saturate" values="0"/>
    </filter>
    ${[3,9,21].map(r=>`<filter id="${id}blur${r}" x="-40%" y="-85%" width="180%" height="270%"><feGaussianBlur stdDeviation="${r}"/></filter>`).join("")}
  </defs>`;
}

export function boardSvg({choice,points,width=60,height=35,holes=0,view="iso"}={}) {
  const id = `wb-board-${++instance}-`;
  const paint = name => `url(#${id}${name})`;
  const top = view === "top";
  const stretch = Number(width) / Number(height) * 35 / 60;
  const aspect = Number.isFinite(stretch) ? Math.min(1.5,Math.max(.6,stretch)) : 1;
  const [a,b,c,d] = top ? [aspect,0,0,1] : [.927*aspect,-.231*aspect,.375,.571];
  const zx = top ? 0 : .788*c/(a*d-b*c), zy = top ? 0 : -.788*a/(a*d-b*c);
  const lift = (z,detail) => move(z*zx,z*zy,detail);
  const shape = (fill,...points) =>
    path("M"+points.map(([x,y,z])=>`${round(x+z*zx)} ${round(y+z*zy)}`).join("L")+"Z",fill);
  const blur = (r,opacity) => `filter="${paint("blur"+r)}" opacity="${opacity}"`;
  const outline = (x,y,w,h,r=3) => rect(x,y,w,h,r,"none",'stroke="#efffed" stroke-width="2.5"');
  const contact = (x,y,w,h) =>
    rect(x,y+3,w+8,h+5,3,"#011009",blur(3,.65)) + rect(x,y+2,w+2,h,2,"#031d12");
  // Two visible faces and a raised lid. Depth is in board space, z is height above the mask.
  function block(x,y,w,depth,z,fill,front="#141617",left="#343839",base=0) {
    const u=x+w, v=y+depth;
    return (top?"":shape(left,[x,y,base],[x,y,z],[x,v,z],[x,v,base])+
      shape(front,[x,v,base],[x,v,z],[u,v,z],[u,v,base]))+
      lift(z,rect(x,y,w,depth,1,fill));
  }

  const g030 = choice?.mcu==="C724040";
  const sensor = choice?.sensor==="C90161" ? "SHT35" : choice?.sensor==="C77361" ? "SHT30" : "SHT31";
  const codes = new Map();
  for (const row of choice?.rows ?? []) {
    if (/^C[0-9]+$/.test(row.part?.code)) {
      for (const ref of row.refs) codes.set(ref,row.part.code);
    }
  }
  const dual = Number(points ?? (codes.has("U2")?2:1)) === 2;
  const serial = !choice?.rows || codes.has("J2");
  const led = !choice?.rows || codes.has("D1");
  const part = (ref,name,detail) => group(`<title>${ref} · ${name}</title>${detail}`,
    `data-ref="${ref}" data-code="${codes.get(ref)??""}"`);
  const gold = paint("gold"), silver = paint("silver"), chip = paint("chip");

  // Hand-routed visual paths, grouped by stroke width to keep the DOM small.
  function copper() {
    const vias = [], traces = [], branches = [];
    function route(x,y,d) {
      vias.push([x,y]);
      traces.push(`M${x} ${y}${d}`);
    }
    // Signal fan-out and debug pads.
    for(let i=0;i<5;i++) {
      route(313+16*i,87-11*i,`v${26+6*i}l70 70v${26+5*i}`);
      const x=458+i*15, y=365-6*i, run=94-i*11;
      branches.push(`M${x} 310V${y}l${run} ${run}h${62+i*25}l${i*17} ${i*17}`);
      vias.push([x+58-i*7,y+58-i*7]);
    }
    for(let i=0;i<3;i++) {
      route(278+19*i,419-14*i,`h42l${63-i*4} -${63-i*4}v-48`);
      route(274+18*i,280+13*i,`h51l55 -55h45`);
      route(626+22*i,178-14*i,`h-28l-36 36h-42`);
    }
    const power = [
      "M122 418V277l13 -13v-52H82",
      "M179 418V214h53",
      "M157 249v39",
      "M458 214v-48l-6 -6V61",
      "M474 214V66l25 -25h26",
      "M415 129h29l30 -30",
      "M68 214h-25l-10 10v27"
    ];
    vias.push([157,288],[452,61],[525,41],[33,251]);
    // Voltage regulator and connector.
    route(33,312,"h42l28 28v76");
    route(32,415,"v-56l28 -28h22v-19");
    route(265,335,"h-48l-19 19v62");
    route(141,279,"v137");
    route(160,380,"v36");
    route(208,138,"l-29 29v28");
    route(209,166,"v61l37 37h47l23 23h21");
    route(248,137,"l56 56h42l50 50");
    route(228,117,"l35 35h60l34 34h25");
    route(112,155,"l23 23v19");
    route(51,163,"v10l17 17v24");
    route(43,118,"h128l29 29v52");
    route(36,277,"h38l26 -26v-37");
    if(led) {
      route(276,463,"h26l16 -16h21");
      branches.push("M363 451h32l10 -10","M431 450h-14l-12 -12");
    }
    route(405,459,"v-51l23 -23v-71");
    route(285,500,"h192l17 -17v-40l-51 -51v-75");
    branches.push("M205 310h42l15 -15h22V280","M230 214h20l28 28h64l56 56","M294 264h39l45 -45");
    // Upper-edge connector and sensor bus.
    route(538,67,"v62l-50 50v41");
    route(577,57,"v57l-74 74v30");
    route(750,56,"h-21l-43 43h-94l-74 74v41");
    route(813,57,"h-49l-41 41h-24l-50 50h-40l-48 48h-46");
    if(serial) branches.push("M631 67v40l-89 89h-32","M675 67v45l-149 149","M587 66v-32h-26l-23 23");
    route(849,78,dual?"v40l-40 40v21":"v40l-40 40v117");
    route(868,154,dual?"v183l-42 42h-36v-27":"v183l-36 36h-48l-74 -74h-76");
    route(719,372,"h-26l-30 -30h-74l-35 -35h-46");
    route(273,105,"v7l47 47v49h78");
    if(dual) {
      route(845,222,"v-18l-21 -21h-18");
      route(853,253,"h-26l-20 -20v-36");
      route(683,248,"h34l40 -40");
      route(700,265,"h26l22 -22v-29");
      branches.push("M516 222h111l37 -37h91","M600 237h69l38 -38h47",
        "M610 287h61l56 56h34","M582 302h77l57 57h41","M786 346h-119l-42 -42h-13");
    } else {
      route(844,216,"h-23l-28 28v38");
      route(852,329,"h-20l-50 -50v-24");
      route(800,357,"h-25l-70 -70h-85");
      route(678,324,"h-79l-50 -50h-40");
      branches.push("M517 222h118l43 43h68","M625 287h61l10 -10h60",
        "M755 244h-78l-54 -54h-50l-41 41","M754 256h-72l-49 -49h-52");
    }
    branches.push("M587 286h-45l-29 29v16","M600 270h-63l-32 32");
    const tracks = (list,w) => {
      const d=list.join("");
      return move(-1.4,2.2,line(d,"#99ffae",w+3,.23))+
        line(d,"#00422d",w+3,.71)+line(d,"#138052",w,.85);
    };
    const via = ([x,y]) => dot(x,y,7,"#003921")+dot(x,y,5.8,gold)+dot(x,y-1,3.8,"#132719");
    return group(tracks(power,10)+tracks(traces,4)+tracks(branches,4.5),
      'stroke-linejoin="round" stroke-linecap="round"')+
      vias.map(via).join("")+
      [[94,118],[108,118],[531,82],[252,249],[352,327],[238,360],[466,389],[542,255],[542,272],
        [677,300],[800,406],[816,406],[831,133],[726,73],[486,91],[789,247],[85,282],
        [48,424],[484,465],[346,125],[578,138],[126,308],[271,137],[528,492]]
        .map(([x,y])=>dot(x,y,5,"#2b9665")+dot(x,y-1,3.5,"#003b2b")).join("");
  }

  function microcontroller() {
    // Solder fillet, foot, bend and shoulder of the gull-wing leads.
    function leads(n,pitch,y,side) {
      const w=n>3?9:13, k=side;
      return repeat(n,i=>{
        const x=(i-(n-1)/2)*pitch-w/2, u=x+w;
        const pad = y+(k>0?2:-31);
        return rect(x-2,pad,w+4,29,2,"#ae762b") + rect(x-1,pad+1,w+2,27,1,silver) +
          shape(paint("lead"),[x,y-2*k,12],[u,y-2*k,12],[u,y+9*k,12],[x,y+9*k,12])+
          shape("#565c64",[x,y+9*k,12],[u,y+9*k,12],[u,y+14*k,3],[x,y+14*k,3])+
          shape(paint("rim"),[x,y+14*k,3],[u,y+14*k,3],[u,y+23*k,2],[x,y+23*k,2])+
          lift(12,line(`M${x} ${y+8*k}h${w}`,"#fafbff",2));
      });
    }
    const model = g030?"G030F6P6":"F030F4P6";
    const mcu = rect(-83,-39,179,108,5,"#010e09",blur(9,.7))+contact(-83,-43,166,96)+
      outline(-89,-54,178,108)+dot(-86,74,5,"#fbfcec")+
      leads(10,15,-48,-1)+leads(10,15,48,1)+
      block(-80,-48,160,96,18,"#0f1215","#151718","#191f20",3)+
      lift(18,rect(-79,-47,158,94,4,chip)+
        path("M-79 -45H78L73 -40H-74V42L-79 45Z","#677070")+
        path("M-79 45H78L73 40H-74Z","#454b4c")+
        rect(-77,-44,154,87,4,"#fff",`filter="${paint("grain")}" opacity=".06"`)+
        dot(-64,29,5,"#646969")+dot(-63,27,5,"#161a1b")+
        silk(0,-4,"STM32",29,"middle","#e4e9e4",700)+
        silk(0,19,model,18,"middle","#c3c8c4",500)+
        silk(0,35,"TSSOP 20",11,"middle","#abb1ad",500));
    const ldo = contact(-33,-16,66,35) + leads(2,44,-16,-1) + leads(3,22,16,1)+
      block(-34,-18,68,36,17,chip) + lift(17,dot(-26,10,3,"#131719")+
        silk(0,5,"6211",15,"middle","#d7d9da"));
    return part("U4","ME6211C33M5G-N",move(157,214,ldo))+
      part("U3","STM32"+model,move(450,256,mcu));
  }

  function sht(n,y) {
    const sensorChip = rect(-32,-30,75,77,6,"#031810",blur(9,.63))+contact(-34,-33,68,66)+
      outline(-46,-43,92,86)+
      repeat(4,i=>rect(-40,i*15-27,80,10,2,silver))+
      block(-33,-33,66,66,14,chip)+
      lift(14,rect(-31,-31,62,62,3,"none",'stroke="#656e6d" stroke-width="1.4"')+
        dot(-22,22,3.5,"#ced6d8")+
        dot(0,-4,13,"#6f7775")+dot(0,-5,12,"#030806")+
        dot(0,-3,8,"#151618")+dot(0,-2,4,"#10100c")+
        silk(3,24,sensor,11,"middle","#c6c8c9"));
    return part("U"+n,sensor,move(783,y,sensorChip));
  }

  function passive(ref,x,y,legend="") {
    const resistor=ref[0]==="R", light=ref==="D1";
    const w = light?46:39, side=w/2;
    const height=light?16:10;
    return part(ref,light?"LED":legend||"0603",move(x,y,
      contact(-side-4,-10,w+8,19)+
      rect(-side-5,-11,w+10,23,2,gold)+
      rect(-side-4,-10,w+8,21,2,silver)+
      block(-side+3,-9,w-6,18,height,paint(light?"red":resistor?"plastic":"ceramic"),
        light?"#a1150c":resistor?"#202324":"#814125")+
      [-side,side-8].map(u=>block(u,-9,8,18,height,silver,"#7e8c97","#a7b4bf")).join("")+
      lift(height,light?
        rect(-13,-8,26,16,3,paint("red"))+rect(-10,-7,20,3,1,"#ffcfa2")+dot(4,-4,2,"#fff3ce")+dot(-2,-2,4,"#ff573a"):
        silk(0,3.8,legend,11,"middle","#e8e9ec"))));
  }

  function header() {
    const body = repeat(3,i=>{
      const x=(i-1)*44;
      return move(x,0,
        dot(0,0,19,gold)+block(-21,-21,42,42,36,chip,"#0e1011","#26282c")+
        lift(36,path("M-21 -14L-14 -21H14L21 -14V14L14 21H-14L-21 14Z","#2d3035")+
          rect(-13,-13,26,26,1,"#484d4e")+rect(-11,-11,22,22,1,"#101112"))+
        block(-6,-6,12,12,116,gold,paint("brass"),"#a96516",36)+
        shape("#ffde82",[-6,6,116],[6,6,116],[4,4,120],[-4,4,120])+
        shape("#fff5b4",[-6,6,116],[-6,-6,116],[-4,-4,120],[-4,4,120])+
        lift(120,rect(-4,-4,8,8,1,"#fff8c7")));
    });
    return part("J2","UART · 3.3V",move(631,67,
      rect(-63,-18,163,55,8,"#031810",blur(9,.68))+
      contact(-67,-23,134,51)+outline(-73,-29,146,58)+body));
  }

  function typeC() {
    const qt = choice?.usb==="C7507407";
    const wall = `transform="matrix(1 0 ${round(-zx)} ${round(-zy)} ${round(55*zx)} ${round(55*zy+61)})"`;
    // The front of the socket is perpendicular to the board plane.
    const port = rect(-87,0,174,55,26,paint("rim"),'stroke="#74797d" stroke-width="1.4"')+
      rect(-81,5,162,45,22,paint("cavity"),'stroke="#e8eef1" stroke-width="2"')+
      rect(-77,8,154,39,19,"#08090c")+
      rect(-59,23,120,10,4,"#141d26")+rect(-59,22,120,7,3,"#464b50")+
      rect(-59,22,120,2,1,"#747f88")+
      repeat(6,i=>rect(-44+i*16,22,7,3,1,gold));
    const front = top?"":group(port,wall);
    const shell=lift(54,
      rect(-85,-56,170,117,10,paint("shell"),'stroke="#858f98" stroke-width="1.2"')+
      rect(-73,-56,146,5,1,"#e0e5e9")+
      rect(-66,57,132,4,1,"#ffffff")+
      line("M-66 -54V59M69 -54V59","#bfcbd1",2)+
      [-42,42].map(x=>move(x,0,
        rect(-12,-38,24,12,3,"#4f5359")+rect(-10,-34,20,9,2,"#212b2e")+
        rect(-9,qt?6:13,18,12,2,"#485053")+rect(-8,qt?10:17,16,8,2,"#222831")+
        path("M-8 5V-10H8V5L6 1V-8H-6V2Z","#707579")+
        line("M-6 4V-8H7","#ffffff",1.5))).join("")+
      rect(-84,-56,169,116,8,"#fff",`filter="${paint("grain")}" opacity=".09"`));
    const socket = rect(-80,-37,189,84,7,"#031810",blur(9,.7))+contact(-88,-57,176,105)+
      repeat(6,i=>rect(-53+i*19,-79,12,32,2,paint("lead")))+
      [-96,74].map(x=>rect(x,-39,23,23,4,silver)+rect(x,18,23,23,4,silver)).join("")+
      block(-79,-54,158,114,49,"#727a7e","#626970","#4d5861")+
      block(-86,-54,172,113,43,"#858991","#80888c",paint("rim"),10)+
      shape("#aeb8bf",[-86,-54,43],[-86,59,43],[-82,59,54],[-82,-54,54])+
      [-33,21].map(y=>shape("#393d42",[-86,y,20],[-86,y+12,20],[-86,y+12,29],[-86,y,29])).join("")+
      shell+front;
    return part("J1",qt?"TYPE-C 6P QTWT":"TYPE-C 6PIN DT",move(155,476,socket));
  }

  function substrate() {
    const layer = (z,color) => lift(z,rect(0,0,900,525,29,color));
    const edge = top?"":layer(-24,"#092b20")+layer(-22,"#0c4732")+
      layer(-19,"#516342")+layer(-17,"#0a3d2d")+layer(-8,"#617447")+
      layer(-6,"#11513c")+layer(-3,"#0d774d");
    const border = rect(1,1,898,523,28,"none",'stroke="#8ed297" stroke-width="2" opacity=".66"');
    const openings = [[37,36],[863,489],[863,36],[37,489]].slice(0,Math.min(4,Math.max(0,holes)));
    const drills = openings.map(([x,y])=>dot(x,y,24,"#073b29")+dot(x,y,22,gold)+
      dot(x,y,16,"#574523")+dot(x,y+2,14,"#fff")).join("");
    return edge+layer(0,paint("mask"))+border+rect(4,4,892,517,26,"#f1f8f5",
      `filter="${paint("grain")}" opacity=".105"`)+copper()+drills;
  }

  function surface() {
    const pieces = [
      ["C5",68,214], ["C6",246,214], ["R1",85,312,"512"], ["R2",222,312,"512"],
      ["C1",398,128], ["C8",493,128], ["C2",432,384], ["R3",600,221,"472"], ["R4",600,286,"472"],
      ["C3",688,dual?185:265],
    ];
    const labels = [
      [157,145,"U4"],[333,268,"U3"],[783,dual?127:207,"U1 · "+sensor,20],[153,315,"5V",19],[153,338,"USB-C",17],[46,391,"J1"]
    ];
    if(!g030) pieces.push(["C7",318,152],["C9",318,211],["R5",318,333,"103"]);
    if(dual) {
      pieces.push(["C4",688,342]);
      labels.push([783,288,"U2 · "+sensor,20]);
    }
    if(serial) labels.push([533,110,"J2"],[587,123,"GND",15],[631,123,"RX",15],[675,123,"TX",15]);
    if(led) pieces.push(["D1",343,450],["R6",445,450,"102"]);
    const legend = boardMark+silk(106,77,"WishBoard",37,"start","#f2fae5",700)+
      labels.map(args=>silk(...args)).join("")+
      pieces.map(([ref,x,y])=>silk(x,y+34,ref,15)).join("");
    const pads = ["3V3","SWD","CLK","RST","GND"].map((name,i)=>move(614+46*i,459,
      dot(0,0,17,"#053f28")+dot(0,0,15,gold)+dot(0,0,12,"none",'stroke="#ffe18d" stroke-width="1.5"')+
      silk(0,39,name,15))).join("");
    return legend+pads+(serial?header():"")+sht(1,dual?185:265)+
      (dual?sht(2,342):"")+microcontroller()+
      pieces.map(args=>passive(...args)).join("")+typeC();
  }

  const w=round(900*a+525*c), h=round(525*d-900*b);
  const matrix = `matrix(${a} ${b} ${c} ${d} 0 ${round(-900*b)})`;
  const shadow = (r,x,y,opacity)=>move(x,y,group(
    rect(4,3,893,520,26,"#063228",`transform="${matrix}"`),blur(r,opacity)));
  const shade = top ? shadow(9,1,9,.22) :
    shadow(21,10,41,.21)+shadow(9,2,27,.24)+shadow(3,0,21,.21);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-42 -40 ${w+92} ${h+(top?82:132)}" role="img" aria-label="WishBoard · ${sensor} · STM32${g030?"G030":"F030"}" font-family="Arial,sans-serif">
    ${materials(id)}${shade}${group(substrate()+surface(),`transform="${matrix}"`)}
  </svg>`;
}
