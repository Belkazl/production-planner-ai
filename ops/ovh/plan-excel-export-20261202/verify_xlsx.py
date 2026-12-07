import datetime
import json
import math
import sys
import zipfile
from openpyxl import load_workbook

path, expected_file, mode, language = sys.argv[1:]
with open(expected_file, encoding="utf-8") as f:
    expected = json.load(f)
plan, model = expected["plan"], expected["model"]
with zipfile.ZipFile(path) as z:
    assert z.testzip() is None, "ZIP CRC validation failed"
    assert "[Content_Types].xml" in z.namelist()
    assert "xl/styles.xml" in z.namelist()
w = load_workbook(path, data_only=False)
names = ["Summary", "Operations", "Equipment", "Employees", "Resource totals", "Orders", "Materials", "Material events"]
ru_names = ["Сводка", "Операции", "Оборудование", "Сотрудники", "Загрузка ресурсов", "Заказы", "Материалы", "Движение материалов"]
expected_names = (names + ["Input model", "Material shortages", "Work intervals"]) if language == "en" else (ru_names + ["Входная модель", "Дефицит материалов", "Рабочие интервалы"])
if plan.get("blocked_orders"):
    expected_names.append("Blocked orders" if language == "en" else "Заблокированные заказы")
assert w.sheetnames == expected_names, w.sheetnames
for s in w:
    assert s.freeze_panes == "A2", s.title
    assert s["A1"].font.bold is True, s.title
    assert s["A1"].fill.fgColor.rgb == "FF252525"
    if s != w.worksheets[0]:
        assert s.auto_filter.ref is not None, s.title
    for row in s:
        for cell in row:
            assert cell.data_type != "f", "Untrusted user text must never become an Excel formula"

summary, operations, equipment, employees, totals, orders, materials, events = w.worksheets[:8]
assert summary["B2"].value == expected["name"]
assert summary["B5"].value == plan.get("duration_minutes")
assert summary["B6"].value == plan.get("batch_count")
assert summary["B7"].value == plan.get("operator_wait_minutes")
assert summary["B8"].value == plan.get("machine_idle_minutes")
assert isinstance(summary["B3"].value, datetime.datetime)
a, b = plan.get("operations") or [], plan.get("generic_operations") or []
source = a if any(o.get("is_setup") is True for o in a) else b or a
assert operations.max_row == len(source)+1, (operations.max_row, len(source))
actual = list(operations.iter_rows(min_row=2, values_only=True))
by_index = {r[0]:r for r in actual}
assert len(by_index) == len(source)
for i, op in enumerate(source,1):
    r = by_index[i]
    assert r[3] == (str(op.get("operation_id")) if op.get("operation_id") is not None else None), (i,r,op.get("operation_id"))
    for j,k in [(8,"start_min"),(9,"end_min")]:
        if op.get(k) is not None:
            assert math.isclose(r[j], float(op[k]), abs_tol=1e-8), (i,k,r[j],op[k])
    if op.get("start_min") is not None and op.get("end_min") is not None:
        assert math.isclose(r[10],float(op["end_min"])-float(op["start_min"]),abs_tol=1e-8)
        assert isinstance(r[6],datetime.datetime) and isinstance(r[7],datetime.datetime)
assert orders.max_row == len(model.get("orders") or [])+1
assert materials.max_row == len(model.get("materials") or [])+1
input_sheet, shortages, intervals = w.worksheets[8:11]
recovered = json.loads("".join(row[1] for row in input_sheet.iter_rows(min_row=2,values_only=True)))
assert recovered == (plan.get("model_snapshot") or plan.get("input_model") or model), "Input model JSON must round-trip exactly"
assert intervals.max_row == 1+sum(len(r.get("work_intervals") or []) for r in source)
for i,op in enumerate(source,1):
    if op.get("work_duration_min") is not None:
        assert math.isclose(by_index[i][11],float(op["work_duration_min"]),abs_tol=1e-8)
by_order={r[0]:r for r in orders.iter_rows(min_row=2,values_only=True)}
for o in model.get("orders") or []:
    if o.get("ship_by"):
        assert by_order[str(o["id"])][9] == datetime.datetime.fromisoformat(o["ship_by"])
for d in plan.get("order_deadlines") or []:
    r=by_order[str(d.get("order_id",d.get("order")))]
    statuses={"on_time":("On time","Вовремя"),"late":("Late","Просрочен"),"not_planned":("Not planned","Не запланирован")}
    if d.get("status") in statuses:
        assert r[11] == statuses[d["status"]][language=="ru"], (r,d)
    if d.get("status") in ("on_time","late"):
        assert math.isclose(r[12],float(d.get("late_minutes") or 0),abs_tol=1e-8), (r,d)
if mode == "fixture":
    assert operations.max_row == 6
    row = by_index[1]
    assert row[1] == "2601" and row[2] == "2601.1"
    assert row[4] == "=literal text & <test>"
    assert row[6] == datetime.datetime(2026,11,17,8,0)
    assert row[7] == datetime.datetime(2026,11,17,8,30)
    assert row[10] == 30 and row[11] == 25
    assert row[14] == 35.25 and row[15] == "m2"
    assert equipment.max_row == 6 and employees.max_row == 6
    assert by_index[3][5] == ("Changeover" if language=="en" else "Переналадка")
    assert by_index[5][5] == ("Break" if language=="en" else "Перерыв")
    total = next(r for r in totals.values if r[1]=="EQ-0")
    assert total[6:9] == (70,15,5), total
    mat = next(r for r in materials.values if r[0]=="MAT-0")
    assert mat[1] == "Глазурь & pigment"
    assert mat[3] == 1000 and mat[4] == 25.5 and math.isclose(mat[5],18)
    assert mat[6] == 2
    assert events.max_row == 6
    assert next(r for r in orders.values if r[0]=="2601")[9] == datetime.datetime(2026,11,18,16,0)
    assert w.worksheets[-1]["A2"].value == "2606"
    assert shortages["A2"].value == "2606" and shortages["D2"].value == "Unused"
    assert shortages["J2"].value is None and shortages["K2"].value is None
    assert shortages["L2"].value in ("Blocked — no confirmed delivery date","Заблокировано — нет подтверждённой даты поставки")
print("EXCEL_WORKBOOK_OPENPYXL_PASS",json.dumps({"mode":mode,"language":language,"sheets":len(w.sheetnames),"operations":len(source),"numericAndDateTypes":True,"formulaInjectionProtected":True},ensure_ascii=False))
