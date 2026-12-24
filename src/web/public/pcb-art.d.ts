import type {Layout,Footprint} from "../../engineering/layout.ts";
import type {readBoardArt} from "../../engineering/board-art.ts";
export function connectorRole(value:string,pads:Footprint["pads"]):string;
export function renderPcb(f:{
 layout:{board:Layout["board"],place:Layout["pcb"]["place"],pads:Footprint[]},
 copper:({via:Layout["pcb"]["vias"][number]}|{track:Layout["pcb"]["tracks"][number]})[],
 layer:number,plan:{parts:{id:string,value:string}[]},artwork:ReturnType<typeof readBoardArt>
},live:boolean):string;
