"""
SEGUIRE · Catálogo para las listas de las páginas (generador, Control y Seguimiento, QR)

Arma data/catalogo.json con lo que el planificador elige de una lista en vez de escribirlo:
  lugares        CEDIS y Unidades Ejecutoras con nombre completo y el texto que va en la hoja
  planificadores nombres completos del personal de Planificación (lista de RH)
  renglones      código de abastos → SAP, descripción, presentación, categoría, proveedor,
                 precio, consumo de despacho y existencia (consolidado + maestro de proveedores)
  ordenes        orden de compra → proveedor y sus renglones, con lo solicitado por año,
                 la última entrega y las notas emitidas (registro maestro)
  partidas       partidas presupuestarias ya usadas (vacío hasta tener la fuente con disponible)

Uso: python3 scripts/catalogo.py --siguelo ../SIGUELO
"""
import argparse, json, os, re, collections, datetime as dt

CEDIS = [('CDPA', 'CEDIS Panamá', 'CEDI - PANAMÁ'), ('CDDI', 'CEDIS Divisa', 'CEDI - DIVISA'),
         ('CDCH', 'CEDIS Chiriquí', 'CEDI - CHIRIQUÍ')]

# Unidades Ejecutoras: código, nombre, región y CEDIS que la suple — data/ue_maestro.json
# (leído del Drive: ASIGNACIONES_F8_MAESTRO cruzado con MAESTROS_DINALOG)

PLANIFICADORES = ['Simón Sotillo', 'Vladimir De León', 'Fernando Calderón', 'William Pui', 'Nohelia Sánchez',
                  'Orlando Cerrud', 'Lorena Montero', 'Marisol Flores', 'Dax Castro', 'Yaricell Rivera',
                  'Orlando Navarro', 'Dayra Herrera', 'Elias Espinoza', 'Edilma Batista', 'Desiluz Doviaza',
                  'Edwin Macías', 'Francisco Mora', 'Rubén González', 'Selene Fernández', 'Yarelis Vásquez',
                  'Marcelino Rodríguez', 'Mario Ruiz', 'José Espinoza']

def ncod(x):
    s = re.sub(r'\D', '', str(x or '')); return s.lstrip('0')

def num(x):
    try: return float(str(x).replace(',', ''))
    except Exception: return 0.0

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--siguelo', required=True)
    ap.add_argument('--seguire', default=os.path.join(os.path.dirname(__file__), '..'))
    a = ap.parse_args()
    D = lambda *p: os.path.join(a.seguire, 'data', *p)

    reg = json.load(open(D('registro.json'))); RC = {k: i for i, k in enumerate(reg['cols'])}
    con = json.load(open(D('consolidado.json'))); CC = {k: i for i, k in enumerate(con['cols'])}
    mae = json.load(open(os.path.join(a.siguelo, 'maestro_renglones.json')))
    tra = json.load(open(os.path.join(a.siguelo, 'transitos_oc.json')))['rows']

    # Lugares: CEDIS, UE con código y lo que aparezca en el registro
    lug = [dict(p=p, n=n, h=h, t='CEDIS') for p, n, h in CEDIS]
    UE = json.load(open(D('ue_maestro.json')))['ue']
    for c, x in sorted(UE.items(), key=lambda x: x[1]['n']):
        lug.append(dict(p='UE ' + c, n=x['n'], h=x['n'].upper() + ' (UE ' + c + ')', t='UE', r=x['region'], ce=x['cedis']))
    vistos = {x['p'] for x in lug}
    for p in sorted({r[RC['punto']] for r in reg['rows']} - vistos):
        if p == 'SIN PUNTO': continue
        m = re.fullmatch(r'UE (\d{4})', p)
        lug.append(dict(p=p, n=('Unidad Ejecutora ' + m.group(1)) if m else p.title(), h=p, t='UE', confirmar=1))

    # Renglones
    R = {}
    for r in con['rows']:
        c = ncod(r[CC['cod']])
        if not c: continue
        R[c] = dict(s=r[CC['sap']] or '', d=r[CC['desc']] or '', pr='', cat=r[CC['tipo']] or '', pv=r[CC['prov']] or '',
                    p=num(r[CC['precio']]), co=num(r[CC['despacho']]), ex=num(r[CC['inv']]), a=r[CC['acto']] or '')
    for prov, items in mae['catalogo'].items():
        for x in items:
            c = ncod(x['cod_abasto'])
            if not c: continue
            o = R.setdefault(c, dict(s=x['cod_sap'] or '', d=x['desc'] or '', pr='', cat=x['categoria'] or '', pv=prov, p=0, co=0, ex=0, a=''))
            if x.get('presentacion') and x['presentacion'] not in ('-', ''): o['pr'] = o['pr'] or x['presentacion']
            o['s'] = o['s'] or x['cod_sap'] or ''
            o.setdefault('pvs', [])
            if prov not in o['pvs']: o['pvs'].append(prov)

    # Órdenes de compra desde el registro maestro (y precio desde los tránsitos)
    precio_oc = {}
    for t in tra:
        oc = re.search(r'(10[01]\d{7})', str(t.get('oc') or ''))
        if not oc or not t.get('cod'): continue
        cant, monto, pre = num(t.get('cant')), num(t.get('monto')), num(t.get('precio'))
        if cant and monto and pre and abs(cant * pre - monto) <= max(1, monto * 0.02):
            precio_oc[(oc.group(1), ncod(t['cod']))] = pre
    O = {}
    for r in reg['rows']:
        oc, c = r[RC['oc']], r[RC['cod']]
        if not oc or not c: continue
        o = O.setdefault(oc, dict(pv=r[RC['prov']] or '', it={}))
        it = o['it'].setdefault(c, dict(d=r[RC['desc']] or '', sol={}, ue=0, n=[], pl=''))
        anio = str(r[RC['anio']] or '')
        if r[RC['tipo']] == 'SE' and anio: it['sol'][anio] = round(it['sol'].get(anio, 0) + (r[RC['qty']] or 0), 2)
        if r[RC['entrega']]:
            try: it['ue'] = max(it['ue'], int(r[RC['entrega']]))
            except Exception: pass
        nota = r[RC['nota']]
        if nota and nota not in it['n']: it['n'].append(nota)
        it['pl'] = r[RC['plan']] or it['pl']
        if (oc, c) in precio_oc: it['p'] = precio_oc[(oc, c)]
    for o in O.values():
        for it in o['it'].values(): it['n'] = it['n'][-6:]

    out = dict(_meta=dict(generado=dt.datetime.now().strftime('%Y-%m-%d %H:%M'),
                          fuentes='Registro maestro SEGUIRE, consolidado de Planificación, maestro de proveedores (BASE DE DATOS DE CITAS), tránsitos de OC',
                          lugares=len(lug), renglones=len(R), ordenes=len(O),
                          partidas='Pendiente: fuente de partidas con disponible (Análisis y Control Presupuestario)'),
               lugares=lug, planificadores=PLANIFICADORES, renglones=R, ordenes=O, partidas=[])
    json.dump(out, open(D('catalogo.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    # Versión liviana para la página del QR y Control y Seguimiento (se abre en el teléfono)
    json.dump(dict(_meta=dict(generado=out['_meta']['generado']), lugares=lug, planificadores=PLANIFICADORES),
              open(D('lugares.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(out['_meta'], ensure_ascii=False), os.path.getsize(D('catalogo.json')))

if __name__ == '__main__':
    main()
