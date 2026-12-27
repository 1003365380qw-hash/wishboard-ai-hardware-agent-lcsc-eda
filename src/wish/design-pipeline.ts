import type {AiDesign, DesignBlock, DesignNet, DesignTest} from "./design.ts";

/** The four engineering views intentionally consume one immutable model state. */
export type DesignViews = {
  concept:{title:string,purpose:string,blocks:DesignBlock[],rails:AiDesign["rails"],board:AiDesign["board"]};
  schematic:{blocks:DesignBlock[],rails:AiDesign["rails"],nets:DesignNet[]};
  simulation:{tests:DesignTest[]};
  pcb:{board:AiDesign["board"],nets:DesignNet[],constraints:string[]};
};

export function conceptFromDesign(design:AiDesign):DesignViews["concept"] {
  return {title:design.title,purpose:design.purpose,blocks:structuredClone(design.blocks),rails:structuredClone(design.rails),
    board:design.board?structuredClone(design.board):undefined};
}

export function schematicFromDesign(design:AiDesign):DesignViews["schematic"] {
  return {blocks:structuredClone(design.blocks),rails:structuredClone(design.rails),nets:structuredClone(design.nets)};
}

export function simulationFromDesign(design:AiDesign):DesignViews["simulation"] {
  return {tests:structuredClone(design.tests)};
}

export function pcbFromDesign(design:AiDesign):DesignViews["pcb"] {
  return {board:design.board?structuredClone(design.board):undefined,nets:structuredClone(design.nets),
    constraints:structuredClone(design.board?.constraints??[])};
}

export function designViews(design:AiDesign):DesignViews {
  return {concept:conceptFromDesign(design),schematic:schematicFromDesign(design),
    simulation:simulationFromDesign(design),pcb:pcbFromDesign(design)};
}
