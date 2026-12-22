"""
SEGUIRE · Normalización del registro maestro (lugares de entrega y planificadores)

Lo llama registro_maestro.py antes de escribir data/registro.json, y también se puede correr
solo sobre el registro ya publicado:
    python3 scripts/normalizar.py data/registro.json

Qué hace:
  1. Las líneas con varios CEDIS en un mismo texto («CDPA (2,700) CDDI (2,700) CDCH (780)»)
     se separan en una línea por CEDIS con su cantidad.
  2. «UEJEC» (unidad ejecutora sin código) toma el código de la nota («719-8031» → UE 8031).
  3. Las abreviaturas del libro (POL JJ, HEP, POL SAM M, SM, POL AGUA) pasan a su unidad.
  4. Las iniciales y variantes del planificador pasan al nombre completo del personal.
  Lo que no se puede asegurar se deja como viene y se marca en «obs» para que se confirme.
"""
import json, re, sys

# Abreviaturas del libro de Control y Seguimiento → punto de entrega
ABREV = {'POL JJ': 'UE 8056', 'POL SAM M': 'UE 8039', 'SM': 'UE 8039', 'HEP': 'UE 8094',
         'POL AGUA': 'UE 2007', 'POL MANUEL ROJAS': 'UE 2007'}
POR_CONFIRMAR = {'POL SSANTIAGO'}

# Iniciales y variantes de nombre → nombre completo (lista de RH, TRZ_USUARIOS)
PLAN = {'EM': 'Edwin Macías', 'YV': 'Yarelis Vásquez', 'DH': 'Dayra Herrera', 'RG': 'Rubén González',
        'EB': 'Edilma Batista', 'YR': 'Yaricell Rivera', 'DD': 'Desiluz Doviaza', 'SF': 'Selene Fernández',
        'FM': 'Francisco Mora', 'LM': 'Lorena Montero', 'BS': 'Braulio Serrano', 'DC': 'Dax Castro',
        'ON': 'Orlando Navarro', 'OC': 'Orlando Cerrud', 'MF': 'Marisol Flores', 'NS': 'Nohelia Sánchez',
        'JL': 'Jenny López', 'EE': 'Elias Espinoza', 'WP': 'William Pui', 'JE': 'José Espinoza',
        'FC': 'Fernando Calderón', 'MR': 'Mario Ruiz', 'VD': 'Vladimir De León', 'SS': 'Simón Sotillo',
        'NOHELIA S.': 'Nohelia Sánchez', 'DAIRA HERRERA': 'Dayra Herrera', 'JOSE M. ESPINOSA': 'José Espinoza',
        'JOSÉ M. ESPINOSA': 'José Espinoza', 'ELIAS ESPINOSA': 'Elias Espinoza', 'MARIO RUIZ': 'Mario Ruiz',
        'SELENE ITZEL FERNANDEZ VEGA': 'Selene Fernández', 'NO ASIGNADO': ''}

def plan_canon(p):
    s = str(p or '').strip()
    return PLAN.get(s.upper(), s)

def normalizar(cols, rows):
    C = {k: i for i, k in enumerate(cols)}
    out, cambios = [], {'separadas': 0, 'uejec': 0, 'abrev': 0, 'plan': 0, 'porConfirmar': 0}
    for r in rows:
        r = list(r)
        p = str(r[C['punto']] or '').strip()
        # 4 · planificador
        pc = plan_canon(r[C['plan']])
        if pc != (r[C['plan']] or ''): cambios['plan'] += 1
        r[C['plan']] = pc
        # 1 · varios CEDIS en un mismo texto
        partes = re.findall(r'(CDPA|CDDI|CDCH)\s*\(\s*([\d,\.]+)\s*\)', p)
        if len(partes) > 1:
            qty, recib = r[C['qty']] or 0, r[C['recib']] or 0
            for pt, q in partes:
                q = float(q.replace(',', ''))
                n = list(r); n[C['punto']] = pt; n[C['qty']] = q
                share = q / qty if qty else 0
                n[C['recib']] = round(recib * share, 2); n[C['saldo']] = round(max(0, q - n[C['recib']]), 2)
                n[C['obs']] = ((n[C['obs']] + ' · ') if n[C['obs']] else '') + 'Separada de «' + re.sub(r'\s+', ' ', p) + '»'
                out.append(n)
            cambios['separadas'] += 1
            continue
        # 2 · unidad ejecutora sin código: el código viene en la nota
        if p == 'UEJEC':
            m = re.search(r'-(\d{4})$', str(r[C['nota']] or ''))
            if m: r[C['punto']] = 'UE ' + m.group(1); cambios['uejec'] += 1
        # 3 · abreviaturas
        elif p in ABREV:
            r[C['punto']] = ABREV[p]; cambios['abrev'] += 1
            r[C['obs']] = ((r[C['obs']] + ' · ') if r[C['obs']] else '') + 'Lugar en la fuente: «' + p + '»'
        elif p in POR_CONFIRMAR:
            cambios['porConfirmar'] += 1
            if 'por confirmar' not in (r[C['obs']] or ''):
                r[C['obs']] = ((r[C['obs']] + ' · ') if r[C['obs']] else '') + 'Lugar «' + p + '» por confirmar'
        out.append(r)
    return out, cambios

if __name__ == '__main__':
    f = sys.argv[1] if len(sys.argv) > 1 else 'data/registro.json'
    d = json.load(open(f))
    rows, cambios = normalizar(d['cols'], d['rows'])
    C = {k: i for i, k in enumerate(d['cols'])}
    rows.sort(key=lambda r: tuple(str(r[C[k]] or '') for k in ('oc', 'cod', 'punto', 'nota')))
    import collections
    d['rows'] = rows
    d['_meta']['lineas'] = len(rows)
    d['_meta']['estados'] = dict(collections.Counter(r[C['estado']] for r in rows))
    d['_meta']['normalizacion'] = cambios
    json.dump(d, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(cambios, ensure_ascii=False), len(rows))
