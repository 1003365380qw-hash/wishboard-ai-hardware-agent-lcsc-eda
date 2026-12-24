"""Read the delivered ZIP and challenge the independent fabrication verifier."""
import io
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZIP_DEFLATED

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fabrication import check

def inspect(path):
    with ZipFile(path) as bundle:
        if bundle.testzip():
            raise ValueError("ZIP CRC")
        base="WishBoard-M4/"
        design=json.loads(bundle.read("design.json"))
        required={base+"WishBoard-M4.eprj3",base+"sch/Schematic1/"+design["sheetNames"][0]+".esch2",
                  base+"pcb/PCB1.epcb2","BOM.csv","native.png","waveforms.csv","simulation.json",
                  "routed-drc.json","board-readback.json","Gerber.zip","summary.json","fabrication.json"}
        if design["sheetNames"]==["01_ENVIRONMENT"]:
            required.update(["placement.csv","base.stl","lid.stl","enclosure.scad","bus.cir"])
        required.update("inner-"+str(i)+".svg" for i in range(1,design["board"]["layers"]-1))
        if required-set(bundle.namelist()):
            raise ValueError(required-set(bundle.namelist()))
        original=bundle.read("Gerber.zip")
        report=json.loads(bundle.read("fabrication.json"))
        ports={}
        if "portSilkStrokeEnds" in report:
            ports=json.loads(bundle.read("native-pcb.json"))["portSilk"]
            for name in ["routing.svg","populated.svg","top.svg","bottom.svg"]:
                if b"<svg" not in bundle.read(name):
                    raise ValueError("工程包缺图 "+name)
        clean=check(design,io.BytesIO(original),ports)
        if "portSilkStrokeEnds" not in report:
            clean.pop("portSilkStrokeEnds")
        if clean!=report:
            raise ValueError("制造复核与重读结果不符")
        with ZipFile(io.BytesIO(original)) as source:
            entries={k:source.read(k) for k in source.namelist()}
    def missing(items):
        del items["Gerber_BottomLayer.GBL"]
    def blankPorts(items):
        items["Gerber_TopSilkscreenLayer.GTO"]=b"%FSLAX45Y45*%\n%MOMM*%\nM02*"
    def shifted(items):
        name="Gerber_TopLayer.GTL"
        header,lines=items[name].split(b"G04 Track Start*")
        lines=re.sub(rb"X(\d+)",lambda p:b"X"+str(int(p[1])+1000).encode(),lines,count=1)
        items[name]=header+b"G04 Track Start*"+lines
    def drill(items):
        name="Drill_PTH_Through_Via.DRL"
        items[name]=re.sub(rb"X[\d.]+Y",b"X0.01Y",items[name],count=1)
    def swapped(items):
        name="FlyingProbeTesting.json"
        data=json.loads(items[name])
        data["pins"]["rows"][0][6]="WrongNet"
        items[name]=json.dumps(data).encode()
    def missingInner(items):
        del items["Gerber_InnerLayer1.G1"]
    def noFill(items):
        f="Gerber_InnerLayer1.G1"
        items[f]=items[f].replace(b"G36*",b"G04 fill removed*")
    def extraLayer(items):
        items["Gerber_InnerLayer31.G31"]=items["Gerber_BottomLayer.GBL"]
    def extraVia(items):
        items["Drill_PTH_Through_Via.DRL"]=b"METRIC,LZ,0000.00000\nG90\nT1C0.4\nX0.01Y0.01\n"
    rejected=[]
    mutations=[missing,shifted,drill if design["pcb"]["vias"] else extraVia,swapped,extraLayer]
    if ports:
        mutations.append(blankPorts)
    if design["board"]["layers"]>2:
        mutations.extend([missingInner,noFill])
    for alter in mutations:
        modified=entries.copy()
        alter(modified)
        corrupt=io.BytesIO()
        with ZipFile(corrupt,"w",ZIP_DEFLATED) as out:
            for k,v in modified.items():
                out.writestr(k,v)
        try:
            check(design,corrupt,ports)
        except (ValueError,KeyError):
            rejected.append(alter.__name__)
        else:
            raise ValueError("漏检 "+alter.__name__)
    return {"clean":clean,"rejected":rejected}

if __name__=="__main__":
    print(json.dumps(inspect(io.BytesIO(sys.stdin.buffer.read())),ensure_ascii=False))
