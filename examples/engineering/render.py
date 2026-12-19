"""Optional Blender 5.3 preview. The STL and the authored PCB share a millimetre frame."""
import bpy
import bmesh
import math
import sys
import json
from mathutils import Vector
from pathlib import Path

root = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
design = json.loads((root / "design.json").read_text(encoding="utf-8"))
scale = .0254
pcb = design["pcb"]
width, height = (design["board"][key] * scale for key in ("width", "height"))
if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Use a new --background --factory-startup process")
scene = bpy.context.scene
for obj in list(scene.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = .001
scene.unit_settings.length_unit = "MILLIMETERS"

def material(name, rgb, metal=0, rough=.36):
    m = bpy.data.materials.new(name)
    shader = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*rgb,1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    return m

housing = material("Deep pine",(.018,.135,.122),.04,.28)
lid = material("Mineral",(.65,.75,.73))
solder = material("Mask",(.005,.14,.073),.17,.27)
cu = material("Trace",(.018,.24,.108),.42)
metal = material("Nickel",(.5,.55,.57),.78,.25)
gold = material("Gold",(.84,.44,.092),.71,.26)
chip = material("Package",(.013,.018,.021),0,.31)
cap = material("Ceramic",(.42,.27,.16))
led = material("Lens",(.85,.16,.02))
floor = material("Studio",(.80,.85,.855))
def finish(obj, mat, bevel):
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new("Edge highlights", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.limit_method = "ANGLE"
        mod.harden_normals = True
    return obj

def box(name, x, y, z, sx, sy, sz, mat, bevel=0, angle=0):
    geo = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector((sx,sy,sz)), verts=bm.verts)
    bm.to_mesh(geo)
    bm.free()
    obj = bpy.data.objects.new(name, geo)
    scene.collection.objects.link(obj)
    obj.location = x,y,z
    obj.rotation_euler.z = angle
    return finish(obj,mat,bevel)

def mesh_check(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bad = sum(not e.is_manifold or not e.is_contiguous for e in bm.edges)
    vol = bm.calc_volume(signed=True)
    triangles = sum(len(f.verts)-2 for f in bm.faces)
    bm.free()
    if bad or vol <= 0 or min(obj.scale) <= 0:
        raise ValueError((obj.name,bad,vol))
    return dict(dimensions=[round(x,3) for x in obj.dimensions],tris=triangles,volume=round(vol,3),badEdges=bad)

report = {}
for name,lift,mat in [("base",0,housing),("lid",35,lid)]:
    bpy.ops.wm.stl_import(filepath=str(root/(name+".stl")), use_scene_unit=False, global_scale=1.0)
    obj = bpy.context.object
    obj.name = name
    report[name] = mesh_check(obj)
    obj.location.z += lift
    finish(obj,mat,.18)
top = 26
box("FR4",width/2,height/2,top-.8,width,height,1.6,solder,.09)
for trace in pcb["tracks"]:
    if trace["layer"]!=1:
        continue
    for a,b in zip(trace["points"],trace["points"][1:]):
        x,y = [(a[i]+b[i])*scale/2 for i in (0,1)]
        dx,dy = [(b[i]-a[i])*scale for i in (0,1)]
        box(trace["net"],x,y,top+.009,math.hypot(dx,dy),trace["width"]*scale,.018,cu,0,math.atan2(dy,dx))

for ref,(x,y,deg) in pcb["place"].items():
    x,y = x*scale,y*scale
    ang = math.radians(deg)
    def add(dx,dy,z,w,h,d,m,edge=.04):
        return box(ref,x+dx*math.cos(ang)-dy*math.sin(ang),y+dx*math.sin(ang)+dy*math.cos(ang),top+z,w,h,d,m,edge,ang)
    if ref=="J1":
        add(0,-1.25,1.65,8.95,7.64,3.2,metal,.6)
        add(0,-5.08,1.63,7.94,.18,2.23,chip,.08)
        add(0,-5.19,1.57,5.92,.14,.45,lid)
    elif ref=="J2":
        add(0,0,1.3,7.62,2.5,2.52,chip,.16)
        for d in [-2.54,0,2.54]:
            add(d,0,2.6,.64,.64,11.5,gold,.06)
    elif ref=="U3":
        for j in range(10):
            for k in [-1,1]:
                add((j-4.5)*.65,k*2.76,.24,.28,1.72,.38,metal,.06)
        add(0,0,.85,6.5,4.45,1.46,chip,.15)
        add(-2.4,-1.48,1.585,.35,.35,.025,metal,0)
    elif ref=="U4":
        add(0,0,.68,2.92,1.6,1.16,chip,.13)
        for j in [-1,0,1]:
            for k in [-1,1]:
                if j or k<0:
                    add(j*.95,k*1.14,.2,.37,1.04,.3,metal)
    elif ref.startswith("U"):
        add(0,0,.53,2.98,2.98,.98,chip,.11)
        add(0,.12,1.03,1.17,1.05,.09,metal)
        add(0,.12,1.09,.73,.62,.07,chip)
    else:
        add(0,0,.34,1.14,.8,.55,cap if ref[0]=="C" else led if ref=="D1" else chip)
        for d in [-.69,.69]:
            add(d,0,.32,.38,.85,.6,metal)
box("Studio",0,0,-1,1500,1500,2,floor)
target = Vector((width/2,height/2,25))
def light(name,pos,power,size):
    data = bpy.data.lights.new(name,"AREA")
    data.energy = power
    data.shape = "DISK"
    data.size = size
    obj = bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    obj.location = target+Vector(pos)
    obj.rotation_euler = (target-obj.location).to_track_quat("-Z","Y").to_euler()
light("Softbox",(-67,-60,82),128000,86)
light("Fill",(64,-65,28),68000,70)
light("Rim",(27,77,66),112000,62)
world = scene.world
world.use_nodes = True
next(n for n in world.node_tree.nodes if n.type=="BACKGROUND").inputs["Strength"].default_value = .65
camera = bpy.data.objects.new("Camera",bpy.data.cameras.new("Camera"))
scene.collection.objects.link(camera)
scene.camera = camera
camera.location = target+Vector((80,-139,115))
camera.rotation_euler = (target-camera.location).to_track_quat("-Z","Y").to_euler()
camera.data.type = "ORTHO"
camera.data.ortho_scale = max(104, width*.91+height*.55+16, (height*.8+width*.47)*.85+59)
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x,scene.render.resolution_y = 1120,1000
scene.render.resolution_percentage = 100
scene.render.filepath = str(root/"assembly.png")
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
bpy.context.view_layer.update()
meshes = [o for o in scene.objects if o.type=="MESH"]
report.update(objects=len(meshes), materials=len({o.data.materials[0].name for o in meshes}),
              totalTris=sum(mesh_check(o)["tris"] for o in meshes))
print("@@JSON@@",json.dumps(report))
(root/"mesh-check.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
bpy.ops.wm.save_as_mainfile(filepath=str(root/"assembly.blend"))
bpy.ops.render.render(write_still=True)
