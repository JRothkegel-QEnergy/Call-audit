import collections as C
import json
import sqlite3
import sys

import yaml

db, rub, out = sys.argv[1:4]
r = yaml.safe_load(open(rub, encoding="utf-8"))
names = {int(c["id"][1:]): c["description"] for c in r["criteria"]}
blocks = [{"id": b["id"], "name": b["name"], "criteria": b["criteria"]} for b in r["blocks"]]
c = sqlite3.connect(db)
def ins_type(ps):
    n = json.loads(ps)[0]["name"].lower()
    if "sale seguro" in n: return "Sale Seguro"
    if "incendio" in n: return "Incendio Hogar"
    if "accident" in n or n.startswith("ap ") or "sonap" in n: return "Accidentes personales"
    return "Vida y salud"
rows = c.execute("""select c.id,c.agent_id,c.products,c.product_sheets,c.call_metadata,c.external_verdict,c.external_item_fails,m.findings,m.verdict
 from cases c join model_runs m on m.case_id=c.id and m.is_current=1""").fetchall()
SYN = ["Camila Reyes","Diego Soto","Francisca Muñoz","Javier Rojas","Valentina Díaz","Matías Pérez","Constanza Vera","Felipe Contreras","Catalina Silva","Ignacio Fuentes","Daniela Torres","Sebastián Araya","Josefa Morales","Tomás Espinoza","Antonia Castillo","Nicolás Herrera","Fernanda Núñez","Benjamín Tapia","Martina Vargas","Cristóbal Flores","Isidora Lagos","Vicente Bravo","Paula Sandoval","Rodrigo Cáceres","Carla Gallardo","Andrés Salinas","Javiera Pizarro","Gonzalo Riquelme","Bárbara Alvarado","Pablo Navarro","Macarena Ortiz","Joaquín Campos","Sofía Carrasco","Lucas Figueroa","Trinidad Saavedra","Martín Valenzuela","Florencia Aguilar","Agustín Peña","Emilia Ramírez","Maximiliano Guzmán","Renata Sepúlveda","Simón Vidal","Amanda Leiva","Bastián Medina"]
agents = sorted({x[1] for x in rows}); amap = {a: SYN[i % len(SYN)] for i, a in enumerate(agents)}
calls = []
for i, (cid, ag, prods, ps, md, ev, fails, fnd, verdict) in enumerate(rows):
    m = json.loads(md); f = json.loads(fnd)
    ia = {x["criterionId"]: x for x in f}
    ia_fail = [k for k, x in ia.items() if x["verdict"] == "non_compliant"]
    ev_t = {k: (x.get("evidence") or {}).get("startMs") for k, x in ia.items() if x["verdict"] == "non_compliant"}
    sheet_fail = [int(x) for x in json.loads(fails or "[]")]
    calls.append({"id": f"L-{i+1:04d}", "agent": amap[ag], "type": ins_type(ps),
                  "flow": (m.get("customer") or {}).get("flow", "—").capitalize(),
                  "date": m.get("date"), "dur": m.get("duration_sec"),
                  "iaVerdict": verdict, "sheetVerdict": ev, "ia": ia_fail, "sheet": sheet_fail,
                  "t": {str(k): (v // 1000 if v else None) for k, v in ev_t.items()}})
meta = {"run": "v2.10", "model": "gemini-3-8-flash", "n": len(calls), "sheetN": sum(1 for x in calls if x["sheetVerdict"]),
        "dates": [min(x["date"] for x in calls), max(x["date"] for x in calls)]}
json.dump({"meta": meta, "names": names, "blocks": blocks, "calls": calls}, open(out, "w", encoding="utf-8"), ensure_ascii=False)
print(meta, C.Counter(x["type"] for x in calls), C.Counter(x["flow"] for x in calls))
tot = C.Counter(); sh = C.Counter()
for x in calls: tot.update(x["ia"]); sh.update(x["sheet"])
print("IA", tot.most_common(10)); print("SH", sh.most_common(10))
