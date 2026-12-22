"""
SEGUIRE · Registro maestro de solicitudes (histórico 2026)
Un solo motor de empate. Llave de la línea: orden de compra (10 dígitos) + código de abastos
+ punto de entrega + número de nota de la solicitud.

Fuentes:
  T  Panel de tránsitos de los planificadores (SIGUELO transitos_panel.json)
  L  Libro de incumplimientos de Control y Seguimiento (seguire data/cumplimiento_entregas.json)
  E  Informes de entrada de los tres CEDIS (SIGUELO entradas_recepcion.json)
  A  Excel de seguimiento de solicitudes de adelanto 2026 (Control y Seguimiento)
  S  Extractos de SisCOMP de entregas parciales o no realizadas (Dirección de Compras)
  K  Entradas 561 sin regularizar por orden (kardex de CEDIS Panamá)

Uso:
  python3 scripts/registro_maestro.py --siguelo ../SIGUELO --adelantos ADELANTOS.xlsx \
      --siscomp ext1.xlsx ext2.xlsx ... --k561 oc561.json --corte 2026-12-21
Salida: data/registro.json (líneas) y data/ordenes.json (órdenes de compra).
"""
import argparse, json, re, datetime as dt, collections, os, glob

def norm_oc(x):
    m = re.search(r'(10[01]\d{7})', str(x or ''))
    return m.group(1) if m else ''

def norm_cod(x):
    s = re.sub(r'\D', '', str(x or ''))
    return s.lstrip('0') if s else ''

PUNTOS = {'PANAMA': 'CDPA', 'PANAMÁ': 'CDPA', 'CDPA': 'CDPA', 'DIVISA': 'CDDI', 'CDDI': 'CDDI',
          'CHIRIQUI': 'CDCH', 'CHIRIQUÍ': 'CDCH', 'CDCH': 'CDCH', 'CDH': 'CDCH'}
def norm_punto(x):
    s = str(x or '').strip().upper()
    if s in PUNTOS: return PUNTOS[s]
    if 'PANAM' in s: return 'CDPA'
    if 'DIVISA' in s: return 'CDDI'
    if 'CHIRIQ' in s: return 'CDCH'
    m = re.search(r'(\d{4})', s)
    if m: return 'UE ' + m.group(1)
    return s or 'SIN PUNTO'

def nota_de(s):
    """('1451', '2026') desde 'DINALOG-P. de S. MED. N° 1451-2026' o 'DINALOG- N° 1606-10-2026'."""
    s = str(s or '')
    m = re.search(r'N\W*\s*(\d{2,5})\s*-\s*(?:\d{1,2}\s*-\s*)?(20\d\d)', s)
    if m: return m.group(1), m.group(2)
    m = re.search(r'(\d{2,5})', s)
    return (m.group(1), '') if m else ('', '')

MESES = {m: i+1 for i, m in enumerate(['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])}
def fecha(x):
    if x is None or x == '': return ''
    if isinstance(x, (dt.date, dt.datetime)): return x.strftime('%Y-%m-%d')
    s = str(x).strip()
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})', s)
    if m: return m.group(0)
    m = re.match(r'(\d{1,2})\s+de\s+([a-záéíóú]+)\s+(?:de\s+)?(\d{4})', s.lower())
    if m and m.group(2) in MESES: return f'{m.group(3)}-{MESES[m.group(2)]:02d}-{int(m.group(1)):02d}'
    return ''

def num(x):
    try: return float(str(x).replace(',', ''))
    except Exception: return 0.0

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--siguelo', required=True)
    ap.add_argument('--seguire', default=os.path.join(os.path.dirname(__file__), '..'))
    ap.add_argument('--adelantos')
    ap.add_argument('--siscomp', nargs='*', default=[])
    ap.add_argument('--k561')
    ap.add_argument('--corte', default=dt.date.today().isoformat())
    a = ap.parse_args()
    corte = a.corte
    L = {}            # llave -> línea
    def linea(oc, cod, punto, nota, anio):
        k = (oc, cod, punto, nota)
        if k not in L:
            L[k] = dict(oc=oc, cod=cod, punto=punto, nota=nota, anio=anio, folio='', tipo='SE', entrega=None, desc='', prov='',
                        plan='', qty=0.0, recib_libro=None, emit='', venc='', libro='', notif='', retiro='', aviso='',
                        fuentes=set(), rec=[], obs='', provs={})
        return L[k]

    # T · tránsitos
    for x in json.load(open(os.path.join(a.siguelo, 'transitos_panel.json')))['transitos']:
        if x['tipo'] == 'ORDEN_COMPRA': continue
        oc = norm_oc(x.get('n_orden_compra')) or norm_oc(x.get('n_requisicion'))
        nota, anio = nota_de(x['n_documento'])
        l = linea(oc, norm_cod(x['cod_abasto']), norm_punto(x['cedi']), nota, anio)
        l['fuentes'].add('T'); l['folio'] = x['n_documento']; l['tipo'] = 'ADELANTO' if x['tipo'] == 'ADELANTO' else 'SE'
        l['entrega'] = x.get('n_entrega') or l['entrega']; l['desc'] = l['desc'] or x['descripcion']; l['provs']['T'] = x['proveedor']
        l['plan'] = x['planificador'] or l['plan']; l['qty'] = max(l['qty'], num(x['cantidad']))
        l['emit'] = x['fecha_emision'] or l['emit']; l['venc'] = x.get('vencimiento_entrega') or l['venc']
        l['notif'] = (x.get('notificado_en') or '')[:10] or l['notif']

    # L · libro de incumplimientos
    c = json.load(open(os.path.join(a.seguire, 'data', 'cumplimiento_entregas.json'))); C = c['cols']
    for r in c['rows']:
        x = dict(zip(C, r)); oc = norm_oc(x['req'])
        venc = fecha(x['venc']); anio = venc[:4] if venc else ''
        nl = re.sub(r'\.\d+$', '', str(x['nota'] or '').strip())   # 1451.1 / 1451.2 = misma nota, otro CEDIS
        l = linea(oc, norm_cod(x['cod']), norm_punto(x['cedis']), nl, anio)
        l['fuentes'].add('L'); l['desc'] = l['desc'] or x['desc']; l['provs']['L'] = x['prov']; l['plan'] = l['plan'] or x['plan']
        l['qty'] = max(l['qty'], num(x['qty'])); l['recib_libro'] = num(x['recib']); l['venc'] = l['venc'] or venc
        l['libro'] = x['estHoja'] or ''; l['aviso'] = fecha(x['fAviso'])

    # A · adelantos
    if a.adelantos:
        import openpyxl
        wb = openpyxl.load_workbook(a.adelantos, data_only=True); ws = wb['SEGUIMIENTO Y ACUSE']
        for r in ws.iter_rows(min_row=8, values_only=True):
            if not r[1] or not str(r[1]).strip(): continue
            nota, anio = nota_de(r[1]); oc = norm_oc(r[6])
            pts = [('CDPA', r[14]), ('CDDI', r[15]), ('CDCH', r[17])]
            pts = [(p, num(q)) for p, q in pts if num(q) > 0] or [(norm_punto(r[7]), num(r[5]))]
            for p, q in pts:
                l = linea(oc, norm_cod(r[3]), p, nota, anio)
                l['fuentes'].add('A'); l['tipo'] = 'ADELANTO'; l['folio'] = l['folio'] or str(r[1]).strip()
                l['desc'] = l['desc'] or r[4]; l['provs']['A'] = r[8]; l['qty'] = max(l['qty'], q)
                l['emit'] = l['emit'] or fecha(r[2]); l['notif'] = l['notif'] or fecha(r[10]); l['retiro'] = fecha(r[11]) or l['retiro']
                l['obs'] = str(r[19] or '').strip()
                if r[12]: l['rec'].append({'f': fecha(r[12]), 'q': q, 'src': 'A'})

    # E · recepciones de los tres CEDIS: se asignan a la línea con la misma orden, código y punto
    idx = collections.defaultdict(list)
    for k, l in L.items(): idx[(l['oc'], l['cod'], l['punto'])].append(l)
    sin_linea = []
    for r in json.load(open(os.path.join(a.siguelo, 'entradas_recepcion.json')))['rows']:
        oc = norm_oc(r['oc']); k = (oc, norm_cod(r['cod']), norm_punto(r['cedis']))
        cands = idx.get(k, [])
        if not cands: sin_linea.append(r); continue
        nota, _ = nota_de(r.get('nota')) if r.get('nota') else ('', '')
        pick = [l for l in cands if nota and l['nota'] == nota] or [l for l in cands if r.get('nent') and l['entrega'] == r['nent']]
        if not pick:  # la más antigua con saldo
            cands = sorted(cands, key=lambda l: l['venc'] or '9999')
            pick = [next((l for l in cands if l['qty'] - sum(x['q'] for x in l['rec']) > 0), cands[0])]
        l = pick[0]; l['fuentes'].add('E'); l['provs']['E'] = r['prov']; l['rec'].append({'f': r['fRec'], 'q': num(r['cant']), 'src': 'E'})

    # S · SisCOMP (marca por orden)
    sis = set()
    for f in a.siscomp:
        import openpyxl
        wb = openpyxl.load_workbook(f, read_only=True, data_only=True)
        for ws in wb:
            for row in ws.iter_rows(values_only=True):
                for v in row:
                    o = norm_oc(v)
                    if o: sis.add(o)
    # K · 561 por orden
    k561 = {}
    if a.k561:
        for x in json.load(open(a.k561)):
            if x['oc']: k561[x['oc']] = x

    # Proveedor: manda el informe de entrada, luego el libro, el Excel de adelantos y por último el tránsito
    def nprov(p): return re.sub(r'[^A-Z]', '', str(p or '').upper().replace('Á','A').replace('É','E').replace('Í','I').replace('Ó','O').replace('Ú','U'))[:10]
    for l in L.values():
        for src in 'ELAT':
            if l['provs'].get(src): l['prov'] = l['provs'][src]; break
        t = l['provs'].get('T')
        if t and l['prov'] and nprov(t) != nprov(l['prov']):
            l['obs'] = (l['obs'] + ' · ' if l['obs'] else '') + 'Proveedor distinto en el panel de tránsitos: ' + t
    # Filas vacías o de totales de las fuentes (sin orden, sin nota numérica y sin código, o nota «*»): no son líneas
    vacias = [k for k, l in L.items() if (not l['oc'] and not re.fullmatch(r'\d+', str(l['nota'] or '')) and not l['cod']) or l['nota'] == '*']
    for k in vacias: del L[k]
    # Estado de cada línea
    out = []
    for l in L.values():
        rec_e = sum(x['q'] for x in l['rec'])
        recib = max(rec_e, l['recib_libro'] or 0)
        saldo = max(0.0, l['qty'] - recib)
        ult = max([x['f'] for x in l['rec'] if x['f']] or [''])
        if l['qty'] > 0 and saldo <= 0.5:
            est = 'RECIBIDA'
            tarde = bool(l['venc'] and ult and ult > l['venc'])
        else:
            tarde = False
            est = 'VENCIDA' if (l['venc'] and l['venc'] < corte) else ('PARCIAL' if recib > 0 else 'EN PLAZO')
        dias_atraso = (dt.date.fromisoformat(ult) - dt.date.fromisoformat(l['venc'])).days if (est == 'RECIBIDA' and tarde) else \
            ((dt.date.fromisoformat(corte) - dt.date.fromisoformat(l['venc'])).days if est == 'VENCIDA' else 0)
        if not l['anio']: l['anio'] = (l['emit'] or l['venc'] or '')[:4]
        out.append([l['oc'], l['folio'] or (('N° ' + l['nota'] + ('-' + l['anio'] if l['anio'] else '')) if l['nota'] else ''), l['nota'], l['anio'],
                    l['tipo'], l['entrega'], l['cod'], l['desc'], l['prov'], l['plan'], l['punto'], round(l['qty'], 2), round(recib, 2),
                    round(saldo, 2), l['emit'], l['venc'], l['notif'], l['retiro'], ult, est, dias_atraso, l['libro'],
                    ''.join(sorted(l['fuentes'])) + ('S' if l['oc'] in sis else '') + ('K' if l['oc'] in k561 else ''), l['obs']])
    cols = ['oc', 'folio', 'nota', 'anio', 'tipo', 'entrega', 'cod', 'desc', 'prov', 'plan', 'punto', 'qty', 'recib', 'saldo',
            'emit', 'venc', 'notif', 'retiro', 'ultRec', 'estado', 'diasAtraso', 'libro', 'fuentes', 'obs']
    from normalizar import normalizar   # lugares y planificadores con su nombre canónico
    out, _norm = normalizar(cols, out)
    out.sort(key=lambda r: tuple(str(r[i] or '') for i in (0, 6, 10, 2)))
    # Órdenes
    O = collections.OrderedDict()
    for r in out:
        if not r[0]: continue
        o = O.setdefault(r[0], dict(oc=r[0], prov=r[8], lineas=0, vencidas=0, adelantos=0, siscomp=r[0] in sis, m561=0.0, sit561=''))
        o['lineas'] += 1; o['vencidas'] += r[19] == 'VENCIDA'; o['adelantos'] += r[4] == 'ADELANTO'
    for oc, x in k561.items():
        o = O.setdefault(oc, dict(oc=oc, prov=x.get('prov', ''), lineas=0, vencidas=0, adelantos=0, siscomp=oc in sis, m561=0.0, sit561=''))
        o['m561'] = round(x['v'], 2); o['sit561'] = x['sit']
    meta = dict(fuente='Registro maestro SEGUIRE · histórico 2026 · un solo motor de empate (orden + código + punto + nota)',
                corte=corte, generado=dt.datetime.now().strftime('%Y-%m-%d %H:%M'), lineas=len(out), ordenes=len(O),
                recepcionesSinLinea=len(sin_linea), filasVaciasDescartadas=len(vacias), normalizacion=_norm, estados=dict(collections.Counter(r[19] for r in out)),
                fuentes={'T': 'Panel de tránsitos', 'L': 'Libro de incumplimientos', 'E': 'Informes de entrada de los CEDIS',
                         'A': 'Excel de adelantos', 'S': 'SisCOMP', 'K': 'Entradas 561 sin regularizar'})
    os.makedirs(os.path.join(a.seguire, 'data'), exist_ok=True)
    json.dump(dict(_meta=meta, cols=cols, rows=out), open(os.path.join(a.seguire, 'data', 'registro.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(dict(_meta=meta, ordenes=list(O.values())), open(os.path.join(a.seguire, 'data', 'ordenes.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(meta, ensure_ascii=False, indent=1))

if __name__ == '__main__':
    main()
