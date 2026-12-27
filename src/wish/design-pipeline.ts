import type {AiDesign, DesignBlock, DesignNet, DesignTest} from "./design.ts";

/** The four engineering views intentionally consume one immutable model state. */
export type DesignViews = {
  concept:{title:string,purpose:string,blocks:DesignBlock[],rails:AiDesign["rails"],board:AiDesign["board"],components:AiDesign["components"],decisions:AiDesign["decisions"],assumptions:AiDesign["assumptions"]};
  schematic:{blocks:DesignBlock[],rails:AiDesign["rails"],nets:DesignNet[],components:AiDesign["components"],constraints:AiDesign["constraints"]};
  simulation:{tests:DesignTest[],assumptions:AiDesign["assumptions"],constraints:AiDesign["constraints"]};
  pcb:{board:AiDesign["board"],nets:DesignNet[],constraints:AiDesign["constraints"],actions:AiDesign["actions"]};
};

export function conceptFromDesign(design:AiDesign):DesignViews["concept"] {
  return {title:design.title,purpose:design.purpose,blocks:structuredClone(design.blocks),rails:structuredClone(design.rails),
    board:design.board?structuredClone(design.board):undefined,components:structuredClone(design.components),
    decisions:structuredClone(design.decisions),assumptions:structuredClone(design.assumptions)};
}

export function schematicFromDesign(design:AiDesign):DesignViews["schematic"] {
  return {blocks:structuredClone(design.blocks),rails:structuredClone(design.rails),nets:structuredClone(design.nets),
    components:structuredClone(design.components),constraints:structuredClone(design.constraints)};
}

export function simulationFromDesign(design:AiDesign):DesignViews["simulation"] {
  return {tests:structuredClone(design.tests),assumptions:structuredClone(design.assumptions),constraints:structuredClone(design.constraints)};
}

export function pcbFromDesign(design:AiDesign):DesignViews["pcb"] {
  return {board:design.board?structuredClone(design.board):undefined,nets:structuredClone(design.nets),
    constraints:structuredClone(design.constraints),actions:structuredClone(design.actions)};
}

export function designViews(design:AiDesign):DesignViews {
  return {concept:conceptFromDesign(design),schematic:schematicFromDesign(design),
    simulation:simulationFromDesign(design),pcb:pcbFromDesign(design)};
}
