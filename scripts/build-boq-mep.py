#!/usr/bin/env python3
"""Builds lib/portal/boq-mep.json, the MEP BOQs for Dream Signature, from the MEP consultant's (Trivarga) tender
BOQ workbooks in Drive (Site Plans > MEP > Good For Construction > BOQ). The consultant's BOQs carry quantities only:
rates are left blank for the contractors to quote, so the ERP shows quantities and fills values once rates come in.

  python3 scripts/build-boq-mep.py <folder with the workbooks> > lib/portal/boq-mep.json

Files expected in the folder (names as downloaded):
  phe_sale.xlsx, phe_rehab.xlsx   PHE SALE / REHAB BOQ BUILDING.xlsx (plumbing, R1, 23 Dec 2026)
  elec.xls, elv.xls               SIGNATURE- ELECTRICL / ELV BOQ-R0.xls (R0, 1 Dec 2026, Sale and Rehab together)
  ff_sale.xlsx, ff_rehab.xlsx     FIRE_FIGHTING_BOQ_R1-Sale / _Rehab.xlsx (R1, 2 Dec 2026)
  hvac.xlsx                       Goodluck HVAC BOQ.xlsx (29 Nov 2026, Sales and Rehab sheets)
"""
import json, re, sys
import pandas as pd

D = sys.argv[1]
UNITS = re.compile(r'^(no|nos|no\.|nos\.|mtr|mtr\.|rmt|m|mt|sqm|sq\.?m|sq\.?mt|cum|kg|kgs|set|sets|lot|ls|l\.s\.|job|each|pair|ltr|lit|cu\.?m|sqft|rm|r\.m\.|m2|m3|lump ?sum|pcs|point|points|pts|unit|units)$', re.I)


def clean(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ''
    return re.sub(r'\s+', ' ', str(v)).strip()


def num(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = clean(v).replace(',', '')
    try:
        return float(s)
    except ValueError:
        return None


def srs(v):
    """Item number as text: 1.1 stays 1.1, 1.2000000000000002 → 1.2."""
    if isinstance(v, float) and not pd.isna(v):
        return ('%g' % round(v, 3))
    return clean(v)


def parse(path, sheet, c, building, split_names=None):
    d = pd.read_excel(path, sheet, header=None)
    items, section, context = [], '', ''
    for _, r in d.iterrows():
        r = r.tolist()
        sr, desc, unit = srs(r[c['sr']]), clean(r[c['desc']]), clean(r[c['unit']])
        qv = r[c['qty']]
        if 'alt' in c and num(qv) is None and not clean(qv):
            qv = r[c['alt']]          # pump schedule: the quantity sits in the COMMON column, e.g. "1 ( 2W+1S)"
        if not desc and not unit:
            continue
        if unit.lower().rstrip('.') in ('unit', 'units') or clean(qv).lower() in ('qty', 'total qty', 'quantity'):
            continue                  # the table's own header row
        if re.match(r'^(part\s*-?\s*\d+|section\b|\[\s*[a-z]\s*\]|\d+(\.0+)?)$', sr, re.I) and not unit and desc and len(desc) < 90:
            section, context = desc, ''
            continue
        is_item = unit and UNITS.match(unit.rstrip('.').strip()) or (unit and (num(qv) is not None or clean(qv)))
        if not is_item:
            if sr and desc:           # a numbered heading: its text describes the sub-items below
                context = desc
            continue
        q = num(qv)
        qtext = '' if q is not None else clean(qv)
        if q is None and not qtext:
            continue
        if q == 0:
            continue
        item = {'sr': sr, 'section': section, 'desc': desc, 'unit': unit, 'qty': q if q is not None else None}
        if qtext:
            item['qtyNote'] = qtext
        if context and sr and '.' in sr and len(desc) < 70:
            item['parent'] = context[:500]
        if split_names:
            sp = {n: num(r[i]) for n, i in split_names if num(r[i])}
            if sp:
                item['split'] = sp
        item['building'] = building
        items.append(item)
    return items


T = []
phe_split = [('Common', 3), ('A wing', 4), ('B wing', 5), ('C wing (Rehab)', 6)]
ev_split = [('Sale commercial', 3), ('Sale A wing', 4), ('Sale B wing', 5), ('Rehab (C wing)', 6)]
T.append({'key': 'plumbing', 'name': 'Plumbing (PHE)', 'rev': 'R1', 'date': '2026-12-23',
          'files': ['PHE SALE BOQ BUILDING.xlsx', 'PHE REHAB BOQ BUILDING.xlsx'],
          'note': 'Sanitary fixtures and CP fittings are supplied by us; the contractor is paid installation only for those.',
          'items': parse(f'{D}/phe_sale.xlsx', 'BOQ', dict(sr=0, desc=1, unit=2, qty=7), 'Sale', phe_split)
          + parse(f'{D}/phe_sale.xlsx', 'PUMP BOQ', dict(sr=0, desc=1, unit=2, qty=5, alt=3), 'Sale')
          + parse(f'{D}/phe_rehab.xlsx', 'BOQ', dict(sr=0, desc=1, unit=2, qty=7), 'Rehab', phe_split)
          + parse(f'{D}/phe_rehab.xlsx', 'PUMP BOQ', dict(sr=0, desc=1, unit=2, qty=5, alt=3), 'Rehab')})
T.append({'key': 'electrical', 'name': 'Electrical', 'rev': 'R0', 'date': '2026-12-01',
          'files': ['SIGNATURE- ELECTRICL BOQ-R0.xls'],
          'items': parse(f'{D}/elec.xls', 'BOQ', dict(sr=0, desc=1, unit=2, qty=7), 'Sale and Rehab', ev_split)})
T.append({'key': 'elv', 'name': 'ELV (fire alarm, PA, CCTV)', 'rev': 'R0', 'date': '2026-12-01',
          'files': ['SIGNATURE- ELV BOQ-R0.xls'],
          'items': parse(f'{D}/elv.xls', 'BOQ', dict(sr=0, desc=1, unit=2, qty=7), 'Sale and Rehab', ev_split)})
T.append({'key': 'firefighting', 'name': 'Fire fighting', 'rev': 'R1', 'date': '2026-12-02',
          'files': ['FIRE_FIGHTING_BOQ_R1-Sale.xlsx', 'FIRE_FIGHTING_BOQ_R1_Rehab.xlsx'],
          'items': parse(f'{D}/ff_sale.xlsx', 'TOWER FIRE FIGHTING BOQ', dict(sr=1, desc=2, unit=3, qty=4), 'Sale')
          + parse(f'{D}/ff_rehab.xlsx', 'TOWER FIRE FIGHTING BOQ', dict(sr=1, desc=2, unit=3, qty=4), 'Rehab')})
T.append({'key': 'hvac', 'name': 'HVAC', 'rev': '', 'date': '2026-11-29',
          'files': ['Goodluck HVAC BOQ.xlsx'],
          'items': parse(f'{D}/hvac.xlsx', 'Sales Building', dict(sr=0, desc=1, unit=3, qty=2), 'Sale')
          + parse(f'{D}/hvac.xlsx', 'Rehab Building', dict(sr=0, desc=1, unit=3, qty=2), 'Rehab')})

for t in T:
    for i, it in enumerate(t['items']):
        it['id'] = f"{t['key']}-{i + 1}"
    t['count'] = len(t['items'])
    t['buildings'] = sorted({it['building'] for it in t['items']})

json.dump({'version': '2026-12-23', 'priced': False,
           'source': "MEP consultant (Trivarga) tender BOQs in Drive: Site Plans › MEP › Good For Construction › BOQ. Quantities only; the rates are for contractors to quote.",
           'folder': 'https://drive.google.com/drive/folders/1XcPNDHS7oVAiyxa1kT1nrK0JodR1Kj5l',
           'trades': T}, sys.stdout, ensure_ascii=False, separators=(',', ':'))
