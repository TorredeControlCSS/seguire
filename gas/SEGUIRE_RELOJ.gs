/**
 * ============================================================================
 *  SEGUIRE_RELOJ.gs · Reloj por etapa y correo diario por responsable (pieza 9)
 *  Diego Bethancourth · Torre de Control · DINALOG · CSS · 2-ene-2027
 *  Proyecto: SIGUELO Backend (mismo proyecto que SEGUIRE_REGISTRO.gs)
 * ----------------------------------------------------------------------------
 *  Archivo GENERADO con scripts/armar_reloj_gs.py a partir de reloj.js (el mismo
 *  código que usa el panel) y gas/partes/SEGUIRE_RELOJ_correo.gs. No se edita a
 *  mano: se cambian esas dos fuentes y se vuelve a armar.
 * ============================================================================
 */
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


/* ============================================================================
 *  CORREO DIARIO POR RESPONSABLE
 *  Un correo por unidad, en días hábiles, solo si la unidad tiene pasos en ámbar
 *  o pasados de plazo. Usa los mismos JSON publicados que ve el panel de Control y
 *  Seguimiento (registro.json, solicitudes_2027.json, bitacora.json), así el correo
 *  y la pantalla dicen siempre lo mismo.
 *
 *  HOJAS (en el libro «SEGUIRE · Registro Maestro»):
 *    REG_PLAZOS        HITO | PLAZO_DIAS | EMPIEZA_CON | UNIDAD | FUENTE
 *                      Se publica como data/plazos.json: el panel y la página del
 *                      QR lo leen, así que cambiar un plazo aquí lo cambia en todo.
 *    REG_CORREO_DIARIO UNIDAD | NOMBRE | CORREO | ENVIO (PARA / CC / NO)
 *
 *  INTERRUPTOR: propiedad del script SEG_CORREO_ACTIVO. Vacía o NO = no se envía
 *  nada a las unidades (el disparador diario corre y no manda). SI = envío real.
 *
 *  FUNCIONES PARA EJECUTAR DESDE EL EDITOR
 *    segCorreoInstalar         crea las dos hojas y el disparador diario (una vez)
 *    segCorreoEnviarmePrueba   todos los correos del día SOLO a quien ejecuta
 *    segCorreoActivar          enciende el envío real (solo con el visto bueno)
 *    segCorreoDesactivar       lo apaga
 * ============================================================================ */

var SEG_CD = {
  HOJA_PLAZOS: 'REG_PLAZOS',
  HOJA_DEST: 'REG_CORREO_DIARIO',
  PROP_ACTIVO: 'SEG_CORREO_ACTIVO',
  PROP_PREVIO: 'SEG_CORREO_PREVIO',
  HORA: 7,                                  // 7:00 a. m. de Panamá, lunes a viernes
  TOPE: 12,                                 // filas por correo; el Excel lleva todo
  /* Rezago 2026: líneas del histórico que ya venían atrasadas antes de SEGUIRE. No llenan el correo
     de cada día: van en su propia hoja del Excel y se recuerdan los lunes, hasta depurarlas una vez. */
  REZAGO_INTERNO: 30,                       // paso interno de 2026 pasado por más de 30 días
  REZAGO_VENCIDA: 7,                        // entrega de 2026 vencida hace más de 7 días
  BASE: 'https://torrecontrolcss.org/seguire/',
  LOGO: 'https://raw.githubusercontent.com/TorredeControlCSS/SIGUELO/main/icons/icon-192.png',
  UNIDADES: ['Control y Seguimiento', 'Análisis y Control Presupuestario', 'Kardex', 'Estadística y Proyección de Gestión'],
  QUE: {
    'Control y Seguimiento': 'Avisar al proveedor, registrar el retiro, registrar el informe de recepción y vigilar las entregas que vencen en 5 días o menos.',
    'Análisis y Control Presupuestario': 'Certificar la partida de cada solicitud emitida.',
    'Kardex': 'Dar entrada en SAP a lo recibido, contra el pedido de la orden.',
    'Estadística y Proyección de Gestión': 'Entregas vencidas sin recibir completas: abrir o actualizar el expediente de incumplimiento (Ley 419 de 2024).'
  }
};

/* ------------------------------ plazos ------------------------------ */
/* Lee REG_PLAZOS y reemplaza los valores por defecto de SEG_PLAZOS. Si la hoja no existe, la crea con ellos. */
function segLeerPlazos_() {
  var enc = ['HITO', 'PLAZO_DIAS', 'EMPIEZA_CON', 'UNIDAD', 'FUENTE'];
  var sh = regHoja_(SEG_CD.HOJA_PLAZOS, enc);
  if (sh.getLastRow() < 2) {
    var filas = Object.keys(SEG_PLAZOS).map(function (k) { var p = SEG_PLAZOS[k]; return [k, p[0], p[1], p[2], p[3]]; });
    sh.getRange(2, 1, filas.length, enc.length).setValues(filas);
    return;
  }
  var v = sh.getDataRange().getValues(), c = regIdx_(v[0]);
  for (var i = 1; i < v.length; i++) {
    var k = String(v[i][c.HITO]).trim(), n = Number(v[i][c.PLAZO_DIAS]);
    if (!SEG_PLAZOS[k] || !(n > 0)) continue;
    SEG_PLAZOS[k] = [n, String(v[i][c.EMPIEZA_CON] || SEG_PLAZOS[k][1]).trim(), String(v[i][c.UNIDAD] || SEG_PLAZOS[k][2]).trim(), String(v[i][c.FUENTE] || SEG_PLAZOS[k][3]).trim()];
  }
}
/* Publica data/plazos.json solo si cambió algún plazo (el panel y la página del QR lo leen). */
function segPublicarPlazos_() {
  try {
    var props = PropertiesService.getScriptProperties(), token = props.getProperty('GH_TOKEN');
    if (!token) return;
    var cuerpo = JSON.stringify(SEG_PLAZOS);
    if (props.getProperty('SEG_PLAZOS_HUELLA') === cuerpo) return;
    var ok = regSubir_('data/plazos.json', { _meta: { fuente: 'REG_PLAZOS · SEGUIRE', generado: Utilities.formatDate(new Date(), 'America/Panama', 'yyyy-MM-dd HH:mm') + ' PTY' }, plazos: SEG_PLAZOS }, token);
    if (ok) props.setProperty('SEG_PLAZOS_HUELLA', cuerpo);
  } catch (e) { Logger.log('plazos.json no se publicó: ' + e); }
}

/* ------------------------------ destinatarios ------------------------------ */
function segDestinatarios_() {
  var sh = regHoja_(SEG_CD.HOJA_DEST, ['UNIDAD', 'NOMBRE', 'CORREO', 'ENVIO']), v = sh.getDataRange().getValues(), c = regIdx_(v[0]), D = {};
  SEG_CD.UNIDADES.forEach(function (u) { D[u] = { para: [], cc: [] }; });
  for (var i = 1; i < v.length; i++) {
    var u = String(v[i][c.UNIDAD]).trim(), m = String(v[i][c.CORREO]).trim().toLowerCase(), t = String(v[i][c.ENVIO]).trim().toUpperCase();
    if (!D[u] || !/@/.test(m)) continue;
    if (t === 'PARA') D[u].para.push(m); else if (t === 'CC') D[u].cc.push(m);
  }
  return D;
}
/* Siembra la hoja con las personas que tienen correo en TRZ_USUARIOS y en REG_USUARIOS, por unidad de SEGUIRE.
   Quedan en PARA; la Torre de Control revisa la hoja antes de encender el envío. */
function segSembrarDestinatarios_() {
  var sh = regHoja_(SEG_CD.HOJA_DEST, ['UNIDAD', 'NOMBRE', 'CORREO', 'ENVIO']);
  if (sh.getLastRow() > 1) return 0;
  var filas = [], ya = {};
  var add = function (un, nom, mail) {
    mail = String(mail || '').trim().toLowerCase(); if (!/@/.test(mail) || SEG_CD.UNIDADES.indexOf(un) < 0 || ya[un + mail]) return;
    ya[un + mail] = 1; filas.push([un, nom, mail, 'PARA']);
  };
  try {
    var t = trzHoja_(TRZ_HOJA_USUARIOS, ['PIN', 'NOMBRE', 'AREA', 'ROL', 'ACTIVO', 'CORREO', 'NOTA']).getDataRange().getValues(), tc = trzIdx_(t[0]);
    for (var i = 1; i < t.length; i++) {
      if (String(t[i][tc.ACTIVO] || 'SI').toUpperCase() === 'NO') continue;
      var na = regNorm_(t[i][tc.AREA]), un = REG_AREA_TRZ[na] || '';
      SEG_CD.UNIDADES.forEach(function (x) { if (regNorm_(x) === na) un = x; });
      add(un, String(t[i][tc.NOMBRE]).trim(), t[i][tc.CORREO]);
    }
  } catch (e) { Logger.log('TRZ_USUARIOS no se pudo leer: ' + e); }
  var r = regHoja_('REG_USUARIOS', REG_COLS_USUARIOS).getDataRange().getValues(), rc = regIdx_(r[0]);
  for (var j = 1; j < r.length; j++) {
    if (String(r[j][rc.ACTIVO] || 'SI').toUpperCase() === 'NO' || String(r[j][rc.NOTA]).toUpperCase() === 'PRUEBA') continue;
    add(String(r[j][rc.UNIDAD]).trim(), String(r[j][rc.NOMBRE]).trim(), r[j][rc.CORREO]);
  }
  if (filas.length) sh.getRange(2, 1, filas.length, 4).setValues(filas);
  return filas.length;
}

/* ------------------------------ cálculo ------------------------------ */
function segTraerJson_(ruta) {
  var r = UrlFetchApp.fetch(SEG_CD.BASE + ruta + '?_=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('No se pudo leer ' + ruta + ' (' + r.getResponseCode() + ')');
  return JSON.parse(r.getContentText());
}
/* Lista de pendientes por unidad: cada elemento es un paso abierto de una línea, con su reloj. */
function segPendientesPorUnidad_() {
  segLeerPlazos_();
  var hoy = regHoy_();
  try { (segTraerJson_('data/lugares.json').lugares || []).forEach(function (x) { SEG_LUGARES[x.p] = x.n; }); } catch (e) {}
  var L = segLineas(segTraerJson_('data/registro.json'), segTraerJson_('data/solicitudes_2027.json'), segTraerJson_('data/bitacora.json'), hoy);
  var U = {}; SEG_CD.UNIDADES.forEach(function (u) { U[u] = []; });
  L.forEach(function (x) {
    (x.etapas || []).forEach(function (e) {
      var r = segResponsable(e); if (!U[r]) return;
      if (e.sem === 'ok') return;   // en verde no se avisa
      var pas = e.vencida ? (e.atraso || 0) : (e.dias == null ? 0 : e.dias - e.plazo);
      U[r].push({ x: x, e: e, pasado: pas, rezago: !x.nuevo && pas > (e.vencida ? SEG_CD.REZAGO_VENCIDA : SEG_CD.REZAGO_INTERNO) });
    });
  });
  Object.keys(U).forEach(function (u) { U[u].sort(function (a, b) { return b.pasado - a.pasado; }); });
  return { hoy: hoy, U: U };
}

/* ------------------------------ correo ------------------------------ */
function segrEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function segrNf_(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function segFecha_(f) { if (!f) return '—'; var p = String(f).slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(f); }
var SEG_LUGARES = {};   // se llena con data/lugares.json
function segLugar_(p) { if (!p || /SIN/i.test(p)) return 'Lugar no indicado'; return SEG_LUGARES[p] || ({ CDPA: 'CEDIS Panamá', CDCH: 'CEDIS Chiriquí', CDDI: 'CEDIS Divisa' })[p] || ('UE ' + p); }
function segCifras_(items) {
  var rj = 0, am = 0, rz = 0;
  items.forEach(function (it) { if (it.rezago) rz++; else if (it.e.sem === 'rj') rj++; else am++; });
  return { total: rj + am, rj: rj, am: am, rz: rz };
}
function segFolio_(x) { return x.folio || 'Sin número de nota'; }

function segCorreoHtml_(unidad, items, hoy, prev, prueba, dst) {
  var e = segrEsc_, nf = segrNf_, k = segCifras_(items);
  var S = { ok: ['#E1F5EE', '#0F6E56'], am: ['#FAEEDA', '#854F0B'], rj: ['#FCEBEB', '#791F1F'], n: ['#E6F1FB', '#185FA5'] };
  var vs = function (campo) {
    if (!prev || prev[campo] === undefined) return '';
    var d = k[campo] - prev[campo];
    return '<div style="font-size:10.5px;margin-top:2px;font-weight:bold">' + (d === 0 ? 'igual que el correo anterior' : (d > 0 ? '▲ sube ' : '▼ baja ') + nf(Math.abs(d)) + ' desde el correo anterior') + '</div>';
  };
  var kpi = function (l, v, s, tono, campo) {
    var c = S[tono];
    return '<td style="padding:4px;vertical-align:top;width:33%"><div style="background:' + c[0] + ';border-radius:6px;padding:9px 11px;color:' + c[1] + '">' +
      '<div style="font-size:10px;text-transform:uppercase;letter-spacing:.04em;font-weight:bold">' + l + '</div>' +
      '<div style="font-size:22px;font-weight:bold;font-family:Consolas,monospace">' + v + '</div><div style="font-size:10.5px">' + s + '</div>' + (campo ? vs(campo) : '') + '</div></td>';
  };
  var th = function (x, al) { return '<th style="background:#1E5A9E;color:#fff;font-size:10.5px;padding:6px 7px;text-align:' + (al || 'left') + '">' + x + '</th>'; };
  var td = function (x, al, ex) { return '<td style="padding:5px 7px;border-bottom:1px solid #E5EAF0;font-size:12px;text-align:' + (al || 'left') + ';vertical-align:top;' + (ex || '') + '">' + x + '</td>'; };
  var chip = function (t, tono) { var c = S[tono] || S.n; return '<span style="background:' + c[0] + ';color:' + c[1] + ';font-weight:bold;border-radius:4px;padding:2px 7px;display:inline-block;white-space:nowrap">' + t + '</span>'; };

  var html = '<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;max-width:980px">' +
    (prueba ? '<div style="background:#FAEEDA;color:#854F0B;border-radius:6px;padding:6px 10px;font-size:12px;margin-bottom:8px">PRUEBA · solo se envió a usted. Lista real de ' + e(unidad) + ': ' +
      e(dst && dst.para.length ? dst.para.join(', ') + (dst.cc.length ? ' · CC ' + dst.cc.join(', ') : '') : 'sin destinatario PARA en REG_CORREO_DIARIO') + '</div>' : '') +
    '<table role="presentation" width="100%" style="border-collapse:collapse;margin-bottom:12px;border-bottom:2px solid #1E5A9E"><tr>' +
      '<td style="width:54px;vertical-align:middle;padding:0 10px 8px 0"><img src="' + SEG_CD.LOGO + '" alt="CSS" width="46" height="46" style="display:block"></td>' +
      '<td style="vertical-align:middle;padding-bottom:8px"><div style="font-size:15px;font-weight:bold;color:#1E5A9E">Caja de Seguro Social</div><div style="font-size:12px;color:#555">Dirección Nacional de Logística · Torre de Control</div></td>' +
      '<td style="text-align:right;vertical-align:middle;padding-bottom:8px;font-size:11px;color:#666">Corte del<br><b>' + segFecha_(hoy) + '</b></td></tr></table>' +
    '<div style="font-size:18px;font-weight:bold;color:#1E5A9E;margin-bottom:2px">SEGUIRE · lo que le toca hoy a ' + e(unidad) + '</div>' +
    '<div style="font-size:12.5px;color:#444;margin-bottom:10px;line-height:1.45">' + e(SEG_CD.QUE[unidad] || '') + ' Cada paso tiene un plazo en días calendario que empieza el día en que se registró el paso anterior. Aquí van solo los que están en ámbar (70 % del plazo o más) o pasados de plazo.' +
      ' Lo que ya venía atrasado de 2026 (pasos internos con más de ' + SEG_CD.REZAGO_INTERNO + ' días de atraso y entregas vencidas hace más de ' + SEG_CD.REZAGO_VENCIDA + ' días) va aparte, en la hoja «Rezago 2026».</div>' +
    '<table role="presentation" width="100%" style="border-collapse:collapse;table-layout:fixed"><tr>' +
      kpi('Pasados de plazo', nf(k.rj), 'pasos que ya debieron registrarse', k.rj ? 'rj' : 'ok', 'rj') +
      kpi('Por vencer', nf(k.am), 'en ámbar: a punto de pasar su plazo', k.am ? 'am' : 'ok', 'am') +
      kpi('Rezago 2026', nf(k.rz), 'venían atrasadas de 2026: hoja «Rezago 2026» del Excel', k.rz ? 'n' : 'ok', 'rz') +
    '</tr></table>';

  var dia = items.filter(function (it) { return !it.rezago; });
  var filas = dia.slice(0, SEG_CD.TOPE).map(function (it, i) {
    var x = it.x, p = it.e;
    var reloj = p.vencida ? chip((it.pasado > 0 ? 'vencida hace ' + nf(it.pasado) + ' d' : 'vencida'), 'rj')
      : p.dias > p.plazo ? chip('pasado por ' + nf(p.dias - p.plazo) + ' d', 'rj') : chip('día ' + p.dias + ' de ' + p.plazo, 'am');
    var url = SEG_CD.BASE + 'q.html?s=' + encodeURIComponent(x.folio) + '&e=' + encodeURIComponent(x.entrega) + '&oc=' + encodeURIComponent(x.oc || '');
    return '<tr style="background:' + (i % 2 ? '#F8FAFC' : '#fff') + '">' +
      td('<b style="font-family:Consolas,monospace;white-space:nowrap">' + e(segFolio_(x)) + '</b><br><span style="color:#666">entrega ' + e(x.entrega || '—') + '</span>') +
      td(e(String(x.desc || '').slice(0, 70)) + '<br><span style="color:#666">' + e(x.prov || '') + '</span>') +
      td(e(segLugar_(x.punto))) +
      td('<b>' + e(p.nombre) + '</b><br><span style="color:#666">' + (p.vencida ? 'venció el ' + segFecha_(x.venc) : 'desde ' + segFecha_(p.desde) + ' · plazo ' + p.plazo + ' d') + '</span>') +
      td(reloj, 'center') +
      td(x.folio ? '<a href="' + url + '" style="color:#1E5A9E;font-weight:bold">Abrir</a>' : '', 'center') + '</tr>';
  });
  var cinta = function (t) { return '<div style="background:#FFE9A8;color:#5C4400;border-radius:6px;padding:8px 11px;margin-top:6px;font-size:12.5px;font-weight:bold">' + t + '</div>'; };
  html += '<div style="font-size:14px;font-weight:bold;color:#0C447C;margin:16px 0 6px">Lo de hoy, primero lo más atrasado</div>';
  html += dia.length ? '<table style="border-collapse:collapse;width:100%"><tr>' + th('Solicitud') + th('Producto y proveedor') + th('Lugar') + th('Paso') + th('Reloj', 'center') + th('', 'center') + '</tr>' + filas.join('') + '</table>'
    : '<div style="background:#E1F5EE;color:#0F6E56;border-radius:6px;padding:8px 11px;font-size:12.5px">Hoy no hay pasos nuevos en ámbar ni pasados de plazo.</div>';
  if (dia.length > SEG_CD.TOPE) html += cinta('Aquí se muestran ' + SEG_CD.TOPE + ' de ' + nf(dia.length) + '. Abra el Excel adjunto, hoja «Del día», para ver y trabajar la lista completa de ' + nf(dia.length) + '.');
  if (k.rz) html += cinta('Además hay ' + nf(k.rz) + ' líneas de rezago 2026 en la hoja «Rezago 2026» del Excel. Se revisan una sola vez: registre el paso que falte o, si ya no aplica, avise a la Torre de Control para cerrarla. Este recordatorio sale los lunes.');
  html += '<div style="margin-top:14px;font-size:12.5px"><a href="' + SEG_CD.BASE + 'control.html" style="color:#1E5A9E;font-weight:bold">Abrir el panel de Control y Seguimiento</a> · registre cada paso con su clave de SIGUELO (los 4 últimos dígitos de su cédula).</div>' +
    '<div style="font-size:11px;color:#666;margin-top:10px;border-top:1px solid #E5EAF0;padding-top:6px">Cómo se calcula: días calendario entre el paso anterior registrado en la bitácora única de SEGUIRE y hoy, contra el plazo del paso (hoja REG_PLAZOS, el mismo que muestra el panel en «Cómo se calcula el reloj de cada paso»). ' +
    'Verde hasta 70 % del plazo, ámbar de 70 % al plazo, rojo pasado el plazo. Torre de Control · DINALOG.</div></div>';
  return html;
}

/* Excel con la lista completa de la unidad (hoja temporal exportada a .xlsx, como el correo de Kardex). */
function segCorreoExcel_(unidad, items, hoy) {
  var tmp = SpreadsheetApp.create('SEGUIRE_tmp_' + Date.now());
  try {
    var H = ['Solicitud', 'Entrega', 'Orden de compra', 'Producto', 'Proveedor', 'Planificador', 'Lugar', 'Paso', 'Desde', 'Plazo (días)', 'Días en el paso', 'Pasado por (días)', 'Semáforo', 'Enlace'];
    var hoja = function (sh, nombre, lista, nota) {
      sh.setName(nombre);
      sh.getRange(1, 1).setValue('CAJA DE SEGURO SOCIAL · DIRECCIÓN NACIONAL DE LOGÍSTICA').setFontWeight('bold').setFontColor('#0C447C').setFontSize(13);
      sh.getRange(2, 1).setValue('SEGUIRE · ' + unidad + ' · ' + nota + ' · ' + segFecha_(hoy)).setFontWeight('bold');
      sh.getRange(4, 1, 1, H.length).setValues([H]).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#0C447C').setWrap(true);
      var filas = lista.map(function (it) {
        var x = it.x, p = it.e;
        return [segFolio_(x), x.entrega || '', x.oc || '', String(x.desc || '').replace(/\s+/g, ' ').trim(), x.prov || '', x.plan || '', segLugar_(x.punto), p.nombre,
          p.vencida ? 'venció ' + segFecha_(x.venc) : segFecha_(p.desde), p.plazo, p.dias == null ? '' : p.dias, it.pasado > 0 ? it.pasado : 0,
          it.rezago ? 'Rezago 2026' : p.sem === 'rj' ? 'Pasado de plazo' : 'Por vencer',
          x.folio ? SEG_CD.BASE + 'q.html?s=' + encodeURIComponent(x.folio) + '&e=' + encodeURIComponent(x.entrega) + '&oc=' + encodeURIComponent(x.oc || '') : ''];
      });
      if (filas.length) {
        sh.getRange(5, 1, filas.length, 3).setNumberFormat('@');   // folio, entrega y orden como texto
        sh.getRange(5, 9, filas.length, 1).setNumberFormat('@');
        sh.getRange(5, 1, filas.length, H.length).setValues(filas);
      } else sh.getRange(5, 1).setValue('Sin líneas.');
      [14, 8, 14, 44, 30, 20, 18, 22, 16, 10, 10, 10, 15, 40].forEach(function (w, i) { sh.setColumnWidth(i + 1, w * 7); });
      sh.setFrozenRows(4);
    };
    hoja(tmp.getSheets()[0], 'Del día', items.filter(function (it) { return !it.rezago; }), 'pasos en ámbar o pasados de plazo');
    var rz = items.filter(function (it) { return it.rezago; });
    if (rz.length) hoja(tmp.insertSheet(), 'Rezago 2026', rz, 'rezago 2026 por depurar una vez');
    SpreadsheetApp.flush();
    var blob = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx',
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }).getBlob();
    blob.setName('SEGUIRE ' + unidad + ' ' + hoy + '.xlsx');
    return blob;
  } finally { try { DriveApp.getFileById(tmp.getId()).setTrashed(true); } catch (e) {} }
}

/* prueba = true: todo a quien ejecuta, con la lista real en la cinta. false: envío real por unidad. */
function segCorreoDiario_(prueba) {
  var P = segPendientesPorUnidad_(), D = segDestinatarios_(), props = PropertiesService.getScriptProperties();
  var prev = {}; try { prev = JSON.parse(props.getProperty(SEG_CD.PROP_PREVIO) || '{}'); } catch (e) {}
  var yo = prueba ? (Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail()) : '';
  var log = [], cifras = {};
  SEG_CD.UNIDADES.forEach(function (u) {
    var items = P.U[u]; cifras[u] = segCifras_(items);
    var lunes = Utilities.formatDate(new Date(), 'America/Panama', 'u') === '1';
    if (!cifras[u].total && !(cifras[u].rz && (lunes || prueba))) { log.push(u + ': sin pendientes del día' + (cifras[u].rz ? ' (rezago ' + cifras[u].rz + ', se recuerda el lunes)' : '') + ', no se envía.'); return; }
    var dst = D[u];
    if (!prueba && !dst.para.length) { log.push(u + ': sin destinatario PARA en ' + SEG_CD.HOJA_DEST + ', no se envía.'); return; }
    var k = cifras[u];
    correoEnviar_({
      to: prueba ? yo : dst.para.join(','), cc: prueba ? '' : dst.cc.join(','),
      subject: (prueba ? '[PRUEBA] ' : '') + 'SEGUIRE · ' + u + ' · ' + k.rj + ' pasados de plazo y ' + k.am + ' por vencer' + (k.rz ? ' · rezago 2026: ' + k.rz : '') + ' · ' + segFecha_(P.hoy),
      htmlBody: segCorreoHtml_(u, items, P.hoy, prev[u], prueba, dst),
      attachments: [segCorreoExcel_(u, items, P.hoy)],
      name: 'Torre de Control - CSS'
    });
    log.push(u + ': ' + k.total + ' del día (' + k.rj + ' pasados, ' + k.am + ' por vencer), rezago ' + k.rz + ' → ' + (prueba ? yo + ' (prueba)' : dst.para.join(', ')));
  });
  if (!prueba) props.setProperty(SEG_CD.PROP_PREVIO, JSON.stringify(cifras));
  segPublicarPlazos_();
  Logger.log('SEGUIRE correo diario · ' + P.hoy + '\n' + log.join('\n'));
  return log;
}

/* ------------------------------ disparo y editor ------------------------------ */
function segCorreoDisparo() {
  var d = Number(Utilities.formatDate(new Date(), 'America/Panama', 'u'));   // 1 = lunes … 7 = domingo
  if (d > 5) return;
  if (String(PropertiesService.getScriptProperties().getProperty(SEG_CD.PROP_ACTIVO) || '').toUpperCase() !== 'SI') { Logger.log('SEGUIRE correo diario apagado (SEG_CORREO_ACTIVO).'); return; }
  segCorreoDiario_(false);
}
function segCorreoInstalar() {
  segLeerPlazos_();
  var n = segSembrarDestinatarios_();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'segCorreoDisparo') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('segCorreoDisparo').timeBased().everyDays(1).atHour(SEG_CD.HORA).inTimezone('America/Panama').create();
  segPublicarPlazos_();
  Logger.log('Listo: hojas ' + SEG_CD.HOJA_PLAZOS + ' y ' + SEG_CD.HOJA_DEST + ' (' + n + ' destinatarios sembrados), disparador diario a las ' + SEG_CD.HORA +
    ':00. El envío real sigue APAGADO hasta ejecutar segCorreoActivar.');
}
function segCorreoEnviarmePrueba() { segCorreoDiario_(true); }
function segCorreoActivar() { PropertiesService.getScriptProperties().setProperty(SEG_CD.PROP_ACTIVO, 'SI'); Logger.log('Correo diario de SEGUIRE ENCENDIDO.'); }
function segCorreoDesactivar() { PropertiesService.getScriptProperties().setProperty(SEG_CD.PROP_ACTIVO, 'NO'); Logger.log('Correo diario de SEGUIRE apagado.'); }
