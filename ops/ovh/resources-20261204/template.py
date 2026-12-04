#!/usr/bin/env python3
"""Build a macro-free original LiftOrbit workbook with cached sample results."""
from pathlib import Path
from datetime import datetime
import sys, zipfile, xml.etree.ElementTree as ET
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule
from openpyxl.workbook.properties import CalcProperties
out=Path(sys.argv[1])
wb=Workbook(); intro=wb.active;intro.title='Start here';ops=wb.create_sheet('Operations');cap=wb.create_sheet('Capacity')
navy='153042'; muted='647A83'; blue='245EC2'; teal='176D70'; dark='1B303C'
def fill(c):return PatternFill('solid',fgColor=c)
def base(ws,title,sub,headers,widths):
 n=len(headers);ws.sheet_view.showGridLines=False
 for r,val,sz,color,bg in [(1,title,18,'FFFFFF',navy),(2,sub,11,muted,None)]:
  ws.merge_cells(start_row=r,start_column=1,end_row=r,end_column=n)
  c=ws.cell(r,1,val);c.font=Font(name='Calibri',size=sz,bold=r==1,color=color)
  c.alignment=Alignment(wrap_text=True,vertical='center')
  if bg:c.fill=fill(bg)
  ws.row_dimensions[r].height=37 if r==1 else 32
 for i,(h,w) in enumerate(zip(headers,widths),1):
  c=ws.cell(4,i,h);c.fill=fill(navy);c.font=Font(name='Calibri',bold=True,color='FFFFFF',size=11);c.alignment=Alignment(wrap_text=True,vertical='center')
  ws.column_dimensions[get_column_letter(i)].width=w
 ws.row_dimensions[4].height=31;ws.freeze_panes='A5'
def style(ws,r,n,editable):
 for i in range(1,n+1):
  c=ws.cell(r,i);c.font=Font(name='Calibri',color=blue if i in editable else dark,size=11);c.alignment=Alignment(vertical='center');c.fill=fill('F3F7F6' if r%2==0 else 'FFFFFF')
 ws.row_dimensions[r].height=20
base(intro,'LiftOrbit | Production planning template','Free Excel workbook · illustrative weekly load model · no macros · English',['STEP','INSTRUCTIONS'],[26,104])
steps=[
 ('1. Plan the horizon','Choose a single planning period. All quantities and capacity must refer to that period.'),
 ('2. Enter operations','Replace the sample rows with your own orders. Use one row per operation or batch, not one row per multi-stage order.'),
 ('3. Enter capacity','Add each work center once. Only group genuinely interchangeable machines. Do not count changeovers in both unavailable time and operation setup.'),
 ('4. Inspect the result','Capacity adds processing and setup hours by matching the exact work center name. Review overload, missing capacity and invalid inputs.'),
 ('5. Check every assumption','The workbook checks aggregate hours only. It does not sequence operations, validate simultaneous operator availability, check materials or prove shipping dates feasible.'),
 ('Blue text','Editable sample inputs. Replace the illustrative quantities and durations with actual measured values.'),
 ('Source','Original synthetic example by LiftOrbit. https://liftorbit.app/resources/ and https://liftorbit.app/tools/production-capacity-calculator/'),
 ('Capacity rows','Up to 200 operation rows (5–204), 20 work-center rows (5–24). For larger models, extend the ranges and formulas together.')]
for r,(a,b) in enumerate(steps,5):
 for i,v,c in [(1,a,teal),(2,b,dark)]:
  cell=intro.cell(r,i,v);cell.font=Font(name='Calibri',size=11,color=c,bold=i==1);cell.alignment=Alignment(wrap_text=True,vertical='center')
 intro.row_dimensions[r].height=43 if r in (6,7,9,12) else 32
base(ops,'01 | Operations','Editable synthetic sample. One row per operation/batch. Enter demand in the same time period as Capacity.',['Order ID','Product / operation','Work center','Quantity','Minutes / unit','Setups','Minutes / setup','Required hours','Due date','Notes'],[17,27,21,13,16,12,16,17,15,34])
sample=[('A-101','Cut panels','Cutting',120,2,1,20),('A-101','Finish panels','Finishing',120,3,1,15),('A-102','Cut frames','Cutting',80,3,1,30),('A-102','Finish frames','Finishing',80,4,1,25),('A-103','Pack components','Packing',200,1,2,10)]
cache_ops={}
for r in range(5,205):
 style(ops,r,10,{1,2,3,4,5,6,7,9,10})
 if r<10:
  row=sample[r-5]
  for i,v in enumerate(row,1):ops.cell(r,i,v)
  ops.cell(r,9,datetime(2027,1,8));ops.cell(r,10,'Illustrative');cache_ops['H'+str(r)]=(row[3]*row[4]+row[5]*row[6])/60
 else:cache_ops['H'+str(r)]=''
 ops.cell(r,8,f'=IF(OR(C{r}="",COUNT(D{r}:G{r})<4),"",(D{r}*E{r}+F{r}*G{r})/60)')
 ops.cell(r,8).number_format='0.00';ops.cell(r,9).number_format='yyyy-mm-dd'
 for c in [4,5,6,7]:ops.cell(r,c).number_format='0.00'
ops.auto_filter.ref='A4:J204'
def validation(ws,rg):
 d=DataValidation(type='decimal',operator='greaterThanOrEqual',formula1='0',allow_blank=True);d.showErrorMessage=True;d.error='Enter a nonnegative number.';ws.add_data_validation(d);d.add(rg)
validation(ops,'D5:G204')
base(cap,'02 | Capacity check','One row per work center. Use the same exact names as Operations; do not treat capacity as interchangeable across different centers.',['Work center','Machines','Scheduled h / machine','Unavailable h / machine','Available h','Required h','Load %','Status'],[21,13,21,23,17,17,16,23])
loads={}
for row in sample:loads[row[2]]=loads.get(row[2],0)+(row[3]*row[4]+row[5]*row[6])/60
cache_cap={}
for r in range(5,25):
 style(cap,r,8,{1,2,3,4})
 if r<8:
  name=list(loads)[r-5]
  for c,v in enumerate([name,1,40,4],1):cap.cell(r,c,v)
  values=[36,loads[name],loads[name]/36,'WITHIN HOURS']
 else:values=['']*4
 for col,v in zip('EFGH',values):cache_cap[col+str(r)]=v
 cap.cell(r,5,f'=IF(OR(A{r}="",COUNT(B{r}:D{r})<3),"",MAX(0,B{r}*(C{r}-D{r})))')
 cap.cell(r,6,f'=IF(A{r}="","",SUMIF(Operations!$C$5:$C$204,A{r},Operations!$H$5:$H$204))')
 cap.cell(r,7,f'=IF(OR(E{r}="",E{r}=0),"",F{r}/E{r})')
 cap.cell(r,8,f'=IF(A{r}="","",IF(COUNTIF($A$5:$A$24,A{r})>1,"DUPLICATE",IF(OR(E{r}="",D{r}>C{r}),"CHECK INPUT",IF(E{r}=0,IF(F{r}>0,"NO CAPACITY","NO LOAD"),IF(G{r}>1,"OVERLOAD","WITHIN HOURS")))))')
 for c in [3,4,5,6]:cap.cell(r,c).number_format='0.00'
 cap.cell(r,7).number_format='0.0%'
cap.auto_filter.ref='A4:H24';validation(cap,'B5:D24')
cap.conditional_formatting.add('G5:G24',CellIsRule(operator='greaterThan',formula=['1'],fill=fill('FDE9DB'),font=Font(color='9C3A10',bold=True)))
cap.merge_cells('A26:H26');cap['A26']='Check for operation work centers without a matching capacity row. This is not a feasible detailed schedule.';cap['A26'].font=Font(color='A65119',size=11,bold=True);cap['A26'].alignment=Alignment(wrap_text=True,vertical='center');cap.row_dimensions[26].height=30
wb.calculation=CalcProperties(calcMode='auto',fullCalcOnLoad=True)
out.parent.mkdir(parents=True,exist_ok=True);wb.save(out)
# Cache independently evaluated sample results without modifying formula expressions.
ns='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
ET.register_namespace('',ns[1:-1])
tmp=out.with_suffix('.tmp')
with zipfile.ZipFile(out) as src,zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED) as dst:
 for name in src.namelist():
  body=src.read(name)
  cache={'xl/worksheets/sheet2.xml':cache_ops,'xl/worksheets/sheet3.xml':cache_cap}.get(name)
  if cache is not None:
   root=ET.fromstring(body)
   for c in root.iter(ns+'c'):
    if c.attrib.get('r') in cache:
     val=cache[c.attrib['r']];assert c.find(ns+'f') is not None
     v=c.find(ns+'v')
     if v is None:v=ET.SubElement(c,ns+'v')
     if isinstance(val,str):c.set('t','str')
     else:c.set('t','n')
     v.text=str(val)
   body=ET.tostring(root,encoding='utf-8',xml_declaration=True)
  dst.writestr(name,body)
tmp.replace(out)
check=load_workbook(out,data_only=True)
assert abs(check['Capacity']['F5'].value-8.8333333333333)<1e-8
assert check['Capacity']['F6'].value==12
assert abs(check['Capacity']['F7'].value-3.6666666666667)<1e-8
assert [check['Capacity'][f'H{r}'].value for r in range(5,8)]==['WITHIN HOURS']*3
assert load_workbook(out,data_only=False)['Operations']['H204'].value.startswith('=IF(')
print('LIFTORBIT_TEMPLATE_PASS')
