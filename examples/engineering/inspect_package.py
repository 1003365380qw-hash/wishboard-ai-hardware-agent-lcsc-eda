"""Read the delivered ZIP and challenge the independent fabrication verifier."""
import io
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZIP_DEFLATED

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"src"/"engineering"))
from fabrication import check

def inspect(path):
    with ZipFile(path) as bundle:
        if bundle.testzip():
            raise ValueError("ZIP CRC")
        base="WishBoard-M4/"
        required={base+"WishBoard-M4.eprj3",base+"sch/Schematic1/01_ENVIRONMENT.esch2",
                  base+"pcb/PCB1.epcb2","BOM.csv","placement.csv","base.stl","lid.stl",
                  "enclosure.scad","native.png","waveforms.csv","simulation.json","bus.cir",
                  "routed-drc.json","board-readback.json","Gerber.zip","summary.json","fabrication.json"}
        if required-set(bundle.namelist()):
            raise ValueError(required-set(bundle.namelist()))
        design=json.loads(bundle.read("design.json"))
        original=bundle.read("Gerber.zip")
        clean=check(design,io.BytesIO(original))
        if clean!=json.loads(bundle.read("fabrication.json")):
            raise ValueError("制造复核与重读结果不符")
        with ZipFile(io.BytesIO(original)) as source:
            entries={k:source.read(k) for k in source.namelist()}
    def missing(items):
        del items["Gerber_BottomLayer.GBL"]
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
    rejected=[]
    for alter in (missing,shifted,drill,swapped):
        modified=entries.copy()
        alter(modified)
        corrupt=io.BytesIO()
        with ZipFile(corrupt,"w",ZIP_DEFLATED) as out:
            for k,v in modified.items():
                out.writestr(k,v)
        try:
            check(design,corrupt)
        except (ValueError,KeyError):
            rejected.append(alter.__name__)
        else:
            raise ValueError("漏检 "+alter.__name__)
    return {"clean":clean,"rejected":rejected}

if __name__=="__main__":
    for arg in sys.argv[1:]:
        print(arg,json.dumps(inspect(arg),ensure_ascii=False))
