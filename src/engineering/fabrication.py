"""Compare all active copper layers with an LCEDA Pro 4.1.128 export.

This deliberately recognizes only the subset the client emits for these boards.
Unsupported commands in a track section prevent release of the fabrication ZIP.
"""
from collections import Counter
import json
import math
from pathlib import Path
import re
import sys
import zipfile

MM = 0.0254
EPS = 0.00002  # mm, allow rounding of five decimal coordinates


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def point(v):
    return tuple(n * MM for n in v)


def same(a, b):
    return math.dist(a, b) <= EPS


def take(items, predicate, reason):
    for i, item in enumerate(items):
        if predicate(item):
            items.pop(i)
            return
    raise ValueError(reason)


def segments(raw, plane=False):
    require("%FSLAX45Y45*%" in raw and "%MOMM*%" in raw, "Gerber 单位或精度不匹配")
    if plane:
        require(re.search(r"G04 Copper Start\*.*?G36\*.*?G37\*.*?G04 Copper End\*", raw, re.S), "缺少地铜区域")
    if not any(x in raw for x in ("G04 Track Start*", "G04 Track End*")) and plane:
        return []
    require(raw.count("G04 Track Start*") == raw.count("G04 Track End*") == 1, "缺少直线区")
    block = raw.split("G04 Track Start*")[1].split("G04 Track End*")[0]
    tools = dict(re.findall(r"%ADD(\d+)C,([\d.]+)\*%", raw))
    result, pos, width = [], None, None
    for line in block.strip().splitlines():
        aperture = re.fullmatch(r"G54D(\d+)\*", line)
        if aperture:
            width = float(tools[aperture[1]])
            continue
        cmd = re.fullmatch(r"G01X(-?\d+)Y(-?\d+)D0([12])\*", line)
        require(cmd and width, "无法确认走线指令或光圈")
        xy = int(cmd[1])/100000, int(cmd[2])/100000
        if cmd[3] == "1":
            require(pos is not None, "缺少起点")
            result.append((pos, xy, width))
        pos = xy
    return result


def check(design, path, ports=None):
    pcb, board = design["pcb"], design["board"]
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        require(len(set(names)) == len(names) and sum(i.file_size for i in archive.infolist()) < 32*1024**2,
                "压缩包有重名项或体积超出本板型范围")
        def text(name):
            return archive.read(name).decode("utf-8-sig")
        # Check stroke presence within the reserved label regions. This is not OCR.
        silk_hits = {}
        if ports:
            silk = text("Gerber_TopSilkscreenLayer.GTO")
            require("%FSLAX45Y45*%" in silk and "%MOMM*%" in silk, "丝印坐标格式变化")
            points = [(int(x)/2540, int(y)/2540) for x,y in re.findall(r"X(-?\d+)Y(-?\d+)D01\*",silk)]
            for ref, label in ports.items():
                x, y, size = label["x"], label["y"], label["fontSize"]
                hits = sum(x-3 <= u <= x+size*len(label["value"])+3 and y-3 <= v <= y+size+3 for u,v in points)
                require(hits >= len(label["value"]), "接口丝印区域缺少笔画 "+ref)
                silk_hits[ref] = hits
        outlines = text("Gerber_BoardOutlineLayer.GKO")
        require("%FSLAX45Y45*%" in outlines and "%MOMM*%" in outlines, "板框坐标格式变化")
        poly = [(int(a)/100000, int(b)/100000) for a, b in re.findall(r"G01X(-?\d+)Y(-?\d+)D0[12]\*", outlines)]
        w, h = point((board["width"], board["height"]))
        require(len(poly) == 5 and all(same(a, b) for a, b in zip(poly, [(0,0),(0,h),(w,h),(w,0),(0,0)])),
                "板框尺寸或原点不一致")
        counts = []
        n = board["layers"]
        require(n in range(2,33,2), "无效铜层数")
        layers = {1:"Gerber_TopLayer.GTL", 2:"Gerber_BottomLayer.GBL"}
        layers.update({14+i:f"Gerber_InnerLayer{i}.G{i}" for i in range(1,n-1)})
        require({name for name in names if re.search(r"\.G(TL|BL|\d+)$",name,re.I)}==set(layers.values()), "铜层集合不符")
        require(all(t["layer"] in layers for t in pcb["tracks"]), "布线层不在板叠内")
        for layer, name in layers.items():
            actual = segments(text(name), layer != 1)
            counts.append(len(actual))
            for track in pcb["tracks"]:
                if track["layer"] != layer:
                    continue
                pts = list(map(point, track["points"]))
                for a, b in zip(pts, pts[1:]):
                    take(actual, lambda s: abs(s[2]-track["width"]*MM) < EPS and
                         ((same(a,s[0]) and same(b,s[1])) or (same(a,s[1]) and same(b,s[0]))),
                         "L%d 走线坐标或线宽不符 %s" % (layer,track["net"]))
            require(not actual, "缺铜或多余走线")
        via_name = "Drill_PTH_Through_Via.DRL"
        via_file = text(via_name) if pcb["vias"] or via_name in names else ""
        if via_file:
            require("METRIC,LZ,0000.00000" in via_file and "G90" in via_file, "过孔坐标格式变化")
            require(len(re.findall(r"(?m)^T\d+C", via_file)) == 1, "过孔钻头定义有变化")
            drill = float(re.search(r"(?m)^T\d+C([\d.]+)",via_file)[1])
        hits = [(float(x),float(y)) for x,y in re.findall(r"(?m)^X([\d.]+)Y([\d.]+)\s*$",via_file)]
        require(len(hits) == len([s for s in via_file.splitlines() if s.startswith("X")]), "过孔文件有未知指令")
        for via in pcb["vias"]:
            take(hits, lambda p: same(p,point(via["at"])) and abs(via["drill"]*MM-drill)<EPS, "过孔坐标或孔径不符")
        require(not hits,"存在额外钻孔")
        probe = json.loads(text("FlyingProbeTesting.json"))
        rows = probe["components"]["rows"]
        require(probe["lengthUnit"] == "mil" and len(rows) == len(pcb["place"]), "飞针单位或元件数不符")
        for ref,(x,y,a) in pcb["place"].items():
            take(rows,lambda r:r[1]==ref and r[2]=="T" and same(point(r[3:5]),point([x,y])) and (a-r[5])%360==0,
                 "飞针位号或贴装坐标不符 "+ref)
        pins = {p["id"]+"_"+n:net for p in design["parts"] for n,net in p["pins"].items()}
        observed, islands = Counter(), set()
        for row in probe["pins"]["rows"]:
            pin, net = row[1],row[6]
            if pins[pin]=="NC":
                require(re.fullmatch(r"NET_\d+",net) and net not in islands, "未用引脚接入其他网络")
                islands.add(net)
            else:
                require(pins[pin]==net,"飞针网络不符 "+pin)
            observed[pin]+=1
        # 每只镀通脚有顶、底两个记录。四只固定脚使用同一编号。
        through = {p["id"]+"_"+n for p in design["parts"] if p.get("ic") in
                   ("KH-2.54PH180-1X3P-L11.5", "KH-2.54PH180-1X2P-L11.5") for n in p["pins"]}
        env = design["sheetNames"] == ["01_ENVIRONMENT"]
        for pin in pins:
            expected=8 if env and pin=="J1_7" else 2 if pin in through else 1
            require(observed[pin]==expected,"飞针引脚记录不完整 "+pin)
    return {"passed":True,"portSilkStrokeEnds":silk_hits,"segmentsByLayer":counts,"layerFiles":list(layers.values()),"vias":len(pcb["vias"]),
            "components":len(pcb["place"]),"connectedPins":len(pins)-len(islands),"isolatedPins":len(islands),
            "scope":"核对矩形板框、各铜层走线端点和线宽、地铜存在性、过孔、贴装位置、飞针网络。未比对全部填铜多边形、阻焊与钢网。"}


if __name__=="__main__":
    try:
        ports = json.loads(Path(sys.argv[3]).read_text(encoding="utf-8"))["portSilk"] if len(sys.argv)>3 else {}
        result = check(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")), Path(sys.argv[2]), ports)
    except (ValueError,TypeError,IndexError,KeyError,OSError,zipfile.BadZipFile) as exc:
        result = {"passed":False,"reason":str(exc)[:130]}
    print(json.dumps(result,ensure_ascii=False))
    sys.exit(0 if result["passed"] else 1)
