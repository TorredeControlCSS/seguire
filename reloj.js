/* ============================================================================
 *  SEGUIRE · Reloj por etapa (pieza 9)
 *  Un solo cálculo para todo: lo usan Control y Seguimiento, la página del QR
 *  y el correo diario del servidor (se copia igual en SEGUIRE_REGISTRO.gs).
 *
 *  segLineas(reg, sol, bit, hoy) arma una línea por solicitud + entrega + lugar,
 *  con el histórico 2026 (registro.json), las solicitudes 2027 (solicitudes_2027.json)
 *  y los hitos vigentes de la bitácora única (bitacora.json).
 *  Cada línea trae .est (estado) y .etapas: los pasos abiertos con su reloj.
 * ============================================================================ */
var SEG_PLAZOS = {
  /* hito: [días calendario, cuenta desde, unidad que lo registra, de dónde sale el plazo] */
  PARTIDA:     [15, 'EMITIDA',    'Análisis y Control Presupuestario', 'Regla del seguimiento del Precio Único: partida certificada en 15 días'],
  NOTIFICADA:  [5,  'EMITIDA',    'Control y Seguimiento',             'Propuesto: avisar al proveedor en la primera semana'],
  RETIRADA:    [5,  'NOTIFICADA', 'Control y Seguimiento',             'Propuesto: en 2026 el 75 % de los retiros se dio en 4 días o menos después del aviso'],
  RECIBIDA:    [30, 'RETIRADA',   'Proveedor',                         'Plazo de entrega de la solicitud: 30 días calendario desde el retiro'],
  ENTRADA_SAP: [3,  'RECIBIDA',   'Kardex',                            'Regla del seguimiento del Precio Único: registro en 3 días'],
  INFORME:     [5,  'RECIBIDA',   'Control y Seguimiento',             'Propuesto: informe de recepción en la semana de la entrega']
};
var SEG_NOMBRE = { PARTIDA: 'Certificar la partida', NOTIFICADA: 'Avisar al proveedor', RETIRADA: 'Registrar el retiro',
  RECIBIDA: 'Entrega del proveedor', ENTRADA_SAP: 'Entrada en SAP', INFORME: 'Informe de recepción' };

/* data/plazos.json (publicado desde la hoja REG_PLAZOS) reemplaza los plazos por defecto. */
function segAplicarPlazos(pj) {
  if (!pj || !pj.plazos) return;
  for (var k in pj.plazos) if (SEG_PLAZOS[k] && pj.plazos[k] && pj.plazos[k][0] > 0) SEG_PLAZOS[k] = pj.plazos[k];
}
function segDias(a, b) {
  if (!a || !b) return null;
  return Math.round((new Date(String(b).slice(0, 10) + 'T00:00:00') - new Date(String(a).slice(0, 10) + 'T00:00:00')) / 864e5);
}
/* fechas del histórico: alguna viene como 2026/10/05 */
function segF(v) { if (!v) return ''; var t = String(v).slice(0, 10); return /^\d{4}\/\d{2}\/\d{2}$/.test(t) ? t.replace(/\//g, '-') : t; }
function segMasDias(a, n) { var d = new Date(String(a).slice(0, 10) + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
/* semáforo del reloj: verde por debajo de 70 % del plazo, ámbar hasta el plazo, rojo pasado el plazo */
function segSemaforo(dias, plazo) { if (dias == null) return 'gr'; var p = dias / plazo; return p > 1 ? 'rj' : p >= 0.7 ? 'am' : 'ok'; }

function segLineas(reg, sol, bit, hoy) {
  var ev = {};
  ((bit && bit.eventos) || []).forEach(function (o) {
    if (o.ESTADO === 'ANULADO') return;
    var k = o.FOLIO + '|' + o.ENTREGA + '|' + o.PUNTO, h = ev[k] = ev[k] || {};
    if (!h[o.HITO] || String(o.FECHA_HITO) > h[o.HITO]) h[o.HITO] = String(o.FECHA_HITO).slice(0, 10);
  });
  var out = [];
  if (reg) {
    var C = reg.cols;
    reg.rows.forEach(function (r) {
      var x = {}; C.forEach(function (k, i) { x[k] = r[i]; });
      var folio = /^\d/.test(String(x.nota || '')) ? (x.nota + '-' + (x.anio || '2026')) : '', ent = x.entrega == null ? '' : String(x.entrega);
      var h = ev[folio + '|' + ent + '|' + x.punto] || {};
      out.push({ folio: folio, nota: x.nota, anio: String(x.anio || '2026'), entrega: ent, tipo: x.tipo, oc: x.oc, desc: x.desc, prov: x.prov, plan: x.plan, punto: x.punto,
        qty: x.qty, saldo: x.saldo, emit: h.EMITIDA || segF(x.emit), notif: h.NOTIFICADA || segF(x.notif), retiro: h.RETIRADA || segF(x.retiro), recib: h.RECIBIDA || segF(x.ultRec),
        partida: h.PARTIDA || '', sap: h.ENTRADA_SAP || '', inf: h.INFORME || '', venc: segF(x.venc), histEst: x.estado, obs: x.obs, nuevo: false });
    });
  }
  ((sol && sol.solicitudes) || []).forEach(function (s) {
    if (s.ESTADO === 'ANULADA') return;
    var lug = []; try { lug = JSON.parse(s.LUGARES_JSON || '[]'); } catch (e) {}
    lug.forEach(function (l) {
      var h = ev[s.FOLIO + '|' + s.ENTREGA + '|' + l.punto] || {};
      out.push({ folio: String(s.FOLIO), nota: String(s.NOTA), anio: String(s.ANIO), entrega: String(s.ENTREGA), tipo: s.TIPO, oc: String(s.OC), desc: s.DESCRIPCION, prov: s.PROVEEDOR,
        plan: s.EMITIDA_POR, punto: l.punto, qty: Number(l.q || 0), saldo: h.RECIBIDA ? 0 : Number(l.q || 0), emit: h.EMITIDA || String(s.TS_SERVIDOR).slice(0, 10),
        notif: h.NOTIFICADA || '', retiro: h.RETIRADA || '', recib: h.RECIBIDA || '', partida: h.PARTIDA || '', sap: h.ENTRADA_SAP || '', inf: h.INFORME || '',
        venc: '', histEst: '', obs: '', nuevo: true });
    });
  });
  out.forEach(function (x) {
    if (x.retiro) { x.dias = segDias(x.retiro, x.recib || hoy); x.venc = x.venc || segMasDias(x.retiro, 30); }
    else { x.dias = null; x.atraso = x.venc && x.venc < hoy && !(x.saldo <= 0) && x.histEst !== 'RECIBIDA' ? segDias(x.venc, hoy) : null; }
    x.est = (x.saldo <= 0 || x.histEst === 'RECIBIDA') ? 'recibida' : (x.venc && x.venc < hoy) ? 'vencida' : x.retiro ? 'plazo' : x.notif ? 'retirar' : 'notificar';
    x.etapas = segEtapas(x, hoy);
  });
  return out;
}

/* Pasos abiertos de una línea con su reloj. Las líneas de 2027 llevan además partida, entrada en SAP e informe. */
function segEtapas(x, hoy) {
  var E = [], abre = function (hito, desde, extra) {
    var p = SEG_PLAZOS[hito], d = desde ? segDias(desde, hoy) : null;
    var o = { hito: hito, nombre: SEG_NOMBRE[hito], unidad: p[2], desde: desde || '', plazo: p[0], dias: d, resta: d == null ? null : p[0] - d, sem: segSemaforo(d, p[0]) };
    if (extra) for (var k in extra) o[k] = extra[k];
    E.push(o);
  };
  if (x.est === 'recibida') {
    if (x.nuevo && x.recib) { if (!x.sap) abre('ENTRADA_SAP', x.recib); if (!x.inf) abre('INFORME', x.recib); }
  } else {
    if (x.nuevo && !x.partida) abre('PARTIDA', x.emit);
    if (x.est === 'notificar') abre('NOTIFICADA', x.emit);
    else if (x.est === 'retirar') abre('RETIRADA', x.notif);
    else if (x.est === 'plazo') abre('RECIBIDA', x.retiro);
    else if (x.est === 'vencida') abre('RECIBIDA', x.retiro || '', { vencida: true, atraso: x.retiro ? x.dias - 30 : x.atraso, sem: 'rj' });
  }
  return E;
}

/* Quién responde por cada paso abierto en el correo diario:
   el aviso, el retiro, el informe y las entregas por vencer (5 días o menos) → Control y Seguimiento;
   las entregas vencidas → Estadística y Proyección de Gestión (expediente de incumplimiento);
   la partida → Análisis y Control Presupuestario; la entrada en SAP → Kardex. */
function segResponsable(e) {
  if (e.hito === 'RECIBIDA') return e.vencida ? 'Estadística y Proyección de Gestión' : (e.resta != null && e.resta <= 5 ? 'Control y Seguimiento' : '');
  return e.unidad;
}

if (typeof module !== 'undefined') module.exports = { segLineas: segLineas, segEtapas: segEtapas, segResponsable: segResponsable, SEG_PLAZOS: SEG_PLAZOS };
