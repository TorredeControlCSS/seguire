/**
 * ============================================================================
 *  SEGUIRE · Registro maestro de solicitudes y bitácora única de hitos
 *  (SEGUimiento Inteligente de REquisiciones)
 *  Diego Bethancourth · DINALOG · CSS
 *  Proyecto: SIGUELO (mismo proyecto de Apps Script que TRAZABILIDAD_RB.gs)
 * ----------------------------------------------------------------------------
 *  Archivo NUEVO. No modifica ninguna función existente.
 *
 *  LIBRO PROPIO «SEGUIRE · Registro Maestro» (regInstalar lo crea y guarda su ID
 *  en REG_LIBRO_ID). Hojas:
 *    REG_USUARIOS     PIN | NOMBRE | UNIDAD | CARGO | ROL | ACTIVO | CORREO | NOTA
 *    REG_SOLICITUDES  cada solicitud emitida desde SEGUIRE (2027 en adelante)
 *    REG_BITACORA     bitácora inmutable de hitos (nunca se borra; se anula)
 *    REG_ACCESOS      auditoría de ingresos por PIN
 *
 *  Una línea se identifica por: FOLIO (nota-año) + ENTREGA + PUNTO, colgada de su OC.
 *  El código QR de la solicitud abre seguire/q.html?s=<nota-año>&e=<entrega>&oc=<oc>.
 *
 *  Reglas del servidor (no dependen del navegador):
 *    1. Cada unidad registra solo sus hitos (REG_HITOS).  ROL SUPERVISOR registra
 *       cualquiera y anula con motivo; ROL CONSULTA no registra.
 *    2. No se saltan hitos: cada uno exige su hito previo en la misma línea.
 *    3. Fecha del hito: no futura ni anterior al hito previo.
 *    4. El folio + entrega no se emite dos veces.
 *    5. Doble envío: el mismo ID_CLIENTE no se graba dos veces.
 *    6. Nada se borra: se anula con motivo.
 *
 *  INSTALACIÓN (una sola vez):
 *    a) Pegar este archivo en el proyecto de SIGUELO.
 *    b) En TRAZABILIDAD_RB.gs, dentro de trzRuta_(e), como PRIMERA línea:
 *         if (typeof regRuta_ === 'function') { var _reg = regRuta_(e); if (_reg) return _reg; }
 *       y dentro de trzPost_(payload), como PRIMERA línea:
 *         if (typeof regPost_ === 'function') { var _regp = regPost_(payload); if (_regp) return _regp; }
 *    c) Ejecutar regInstalar(). d) Nueva versión de la implementación (misma URL /exec).
 *    e) Ejecutar regPublicarAhora().
 * ============================================================================
 */

var REG_LIBRO_NOMBRE = 'SEGUIRE · Registro Maestro';
var REG_GH_REPO = 'seguire';
var REG_GH_BITACORA = 'data/bitacora.json';
var REG_GH_SOLICITUDES = 'data/solicitudes_2027.json';
var REG_GH_PARTIDAS = 'data/partidas.json';
var REG_MAX_FALLOS = 15, REG_VENTANA = 600;

var REG_COLS_USUARIOS = ['PIN', 'NOMBRE', 'UNIDAD', 'CARGO', 'ROL', 'ACTIVO', 'CORREO', 'NOTA'];
var REG_COLS_SOL = ['TS_SERVIDOR', 'FOLIO', 'NOTA', 'ANIO', 'ENTREGA', 'TIPO', 'VARIANTE', 'OC', 'ACTO', 'COD', 'RENGLON',
  'DESCRIPCION', 'PROVEEDOR', 'PRECIO', 'LUGARES_JSON', 'CANTIDAD', 'MONTO', 'PARTIDAS_JSON', 'EMITIDA_POR', 'ESTADO'];
var REG_COLS_BIT = ['TS_SERVIDOR', 'ID_EVENTO', 'ID_CLIENTE', 'FOLIO', 'ENTREGA', 'OC', 'PUNTO', 'HITO', 'FECHA_HITO',
  'CANTIDAD', 'USUARIO', 'UNIDAD', 'CANAL', 'OBSERVACION', 'ESTADO', 'ANULADO_POR', 'ANULADO_TS', 'ANULADO_MOTIVO'];
var REG_COLS_ACC = ['TS', 'PIN_TERMINA_EN', 'RESULTADO', 'USUARIO'];
/* Partidas presupuestarias (pieza 11): catálogo con su asignación, que custodia Análisis y Control Presupuestario.
   Comprometido = suma del importe de las solicitudes emitidas (no anuladas) cargado a cada partida. */
var REG_COLS_PAR = ['PARTIDA', 'DESCRIPCION', 'FAMILIA', 'ASIGNADO', 'FUENTE', 'ACTIVA', 'ACTUALIZADO_POR', 'TS'];
var REG_COLS_PARH = ['TS', 'PARTIDA', 'CAMPO', 'ANTES', 'DESPUES', 'USUARIO', 'MOTIVO'];
var REG_PAR_RX = /^\d-\d{2}-\d-\d-\d{3}-\d{2}-\d{2}-\d{3}-\d-\d-\d{2}-\d{2}$/;
var REG_UNIDAD_PRESUPUESTO = 'Análisis y Control Presupuestario';

/* Hitos de una línea: [clave, nombre, unidades que lo registran, hito previo exigido, nivel]
   nivel: 'linea' (folio+entrega+punto) u 'orden' (solo OC). */
var REG_HITOS = [
  ['EMITIDA', 'Solicitud emitida', ['Planificación'], '', 'linea'],
  ['PARTIDA', 'Partida certificada', ['Análisis y Control Presupuestario'], 'EMITIDA', 'linea'],
  ['NOTIFICADA', 'Proveedor notificado', ['Control y Seguimiento'], 'EMITIDA', 'linea'],
  ['RETIRADA', 'Retirada por el proveedor (inicia el plazo)', ['Control y Seguimiento'], 'NOTIFICADA', 'linea'],
  ['CITA', 'Cita agendada', ['CEDIS', 'Control y Seguimiento'], 'RETIRADA', 'linea'],
  ['RECIBIDA', 'Recepción confirmada', ['CEDIS', 'Regente de farmacia'], 'RETIRADA', 'linea'],
  ['ENTRADA_SAP', 'Entrada en SAP contra el pedido', ['Kardex'], 'RECIBIDA', 'linea'],
  ['INFORME', 'Informe de recepción', ['Control y Seguimiento'], 'RECIBIDA', 'linea'],
  ['ADELANTO_EMPATE', 'Nota de adelanto empatada con su orden', ['Control y Seguimiento', 'Compras y Fiscalización'], 'EMITIDA', 'linea'],
  ['OC_FIRMADA', 'Orden o contrato firmado', ['Compras y Fiscalización'], '', 'orden'],
  ['OC_PUBLICADA', 'Orden o contrato publicado', ['Compras y Fiscalización'], 'OC_FIRMADA', 'orden'],
  ['OC_REFRENDADA', 'Orden o contrato refrendado', ['Compras y Fiscalización'], 'OC_PUBLICADA', 'orden']
];
var REG_PLAZO_DIAS = 30;   // días calendario desde el retiro

/* ------------------------------ enrutadores ------------------------------ */

function regRuta_(e) {
  var p = (e && e.parameter) || {}, a = String(p.action || '');
  if (a.indexOf('reg') !== 0) return null;
  try {
    if (a === 'regLinea') return regLinea_(String(p.s || ''), String(p.e || ''), String(p.oc || ''));
    if (a === 'regHitos') return { success: true, hitos: REG_HITOS, plazo: REG_PLAZO_DIAS };
    return null;
  } catch (err) { return { success: false, error: 'Error interno: ' + String(err && err.message || err) }; }
}

function regPost_(payload) {
  var a = String((payload && payload.action) || '');
  if (a.indexOf('reg') !== 0) return null;
  try {
    var d = payload.data || {};
    if (a === 'regLogin') return regLogin_(d);
    if (a === 'regEmitir') return regEmitir_(d);
    if (a === 'regHito') return regHito_(d);
    if (a === 'regAnular') return regAnular_(d);
    if (a === 'regAnularSolicitud') return regAnularSolicitud_(d);
    if (a === 'regPartidaGuardar') return regPartidaGuardar_(d);
    return { success: false, error: 'Acción de SEGUIRE no reconocida.' };
  } catch (err) { return { success: false, error: 'Error interno: ' + String(err && err.message || err) }; }
}

/* ------------------------------ libro y hojas ------------------------------ */

function regLibro_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('REG_LIBRO_ID');
  if (id) {   // si el libro existe pero no se puede abrir, se detiene: nunca se crea otro y se pierde la bitácora
    try { return SpreadsheetApp.openById(id); } catch (e) { throw new Error('Sin acceso al libro «' + REG_LIBRO_NOMBRE + '» (' + id + '). Compártalo con la cuenta que ejecuta el script.'); }
  }
  var ss = SpreadsheetApp.create(REG_LIBRO_NOMBRE);
  props.setProperty('REG_LIBRO_ID', ss.getId());
  return ss;
}

function regHoja_(nombre, enc) {
  var ss = regLibro_(), sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    var sobra = sh.getMaxColumns() - enc.length; if (sobra > 0) sh.deleteColumns(enc.length + 1, sobra);
    if (sh.getMaxRows() > 200) sh.deleteRows(201, sh.getMaxRows() - 200);
  }
  if (sh.getLastColumn() === 0 || String(sh.getRange(1, 1).getValue()).trim() === '') {
    sh.getRange(1, 1, 1, enc.length).setValues([enc]).setFontWeight('bold'); sh.setFrozenRows(1);
  }
  return sh;
}

function regIdx_(h) { var m = {}; h.forEach(function (k, i) { m[String(k).trim().toUpperCase()] = i; }); return m; }
function regNorm_(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, ''); }
function regFmt_(d, hora) { return d instanceof Date ? Utilities.formatDate(d, 'America/Panama', hora ? "yyyy-MM-dd'T'HH:mm" : 'yyyy-MM-dd') : String(d || ''); }
function regHoy_() { return Utilities.formatDate(new Date(), 'America/Panama', 'yyyy-MM-dd'); }

/* ------------------------------ usuarios ------------------------------ */

/* Usuarios: una sola identidad en el ecosistema.
   1) Primero TRZ_USUARIOS (SIGUELO · Trazabilidad de informes, mismo proyecto): el equipo de
      Control Operativo entra con el mismo PIN que ya usa allí (últimos 4 dígitos de la cédula).
      Su área se traduce a la unidad de SEGUIRE con REG_AREA_TRZ.
   2) Después REG_USUARIOS: quien no está en Trazabilidad (planificadores, presupuesto, compras,
      estadística, regentes de farmacia...).
   Si el mismo PIN aparece en las dos hojas con personas distintas, no deja entrar: la Torre
   de Control le asigna a uno de ellos un PIN de 5 o 6 dígitos. */
var REG_AREA_TRZ = {
  COORDINADOR: 'Control y Seguimiento',      // Mónica Quintero
  SEGUIMIENTO: 'Control y Seguimiento',      // Karla Guevara: notifica, retiro y adelantos
  COMPUTO: 'Kardex',                         // Cómputo = Kardex (Ricaurte Núñez)
  EQUIPODECOMPRAS: 'Compras y Fiscalización'
};   // las demás unidades se escriben en AREA con su nombre de SEGUIRE: Planificación, Análisis y Control Presupuestario,
     // Compras y Fiscalización, Estadística y Proyección de Gestión, Dirección de Abastos, Regente de farmacia, CEDIS, Kardex   // el resto de áreas del flujo de informes (Control 1, 2 y 3, Ventanilla, Contabilidad, Archivo) entra a SEGUIRE solo a consultar

function regBuscarTrz_(pin) {
  if (typeof trzBuscarUsuario_ !== 'function') return null;
  var t = null; try { t = trzBuscarUsuario_(pin); } catch (e) { return null; }
  if (!t) return null;
  if (t.inactivo) return { inactivo: true };
  var na = regNorm_(t.area), un = REG_AREA_TRZ[na] || '';
  if (!un) REG_HITOS.forEach(function (h) { h[2].forEach(function (x) { if (regNorm_(x) === na) un = x; }); });   // área con el mismo nombre de una unidad de SEGUIRE (p. ej. «Planificación»)
  var rol = t.rol === 'SUPERVISOR' ? 'SUPERVISOR' : (un ? 'OPERADOR' : 'CONSULTA');
  return { nombre: t.nombre, unidad: un || t.area, cargo: t.area, rol: rol, fuente: 'SIGUELO' };
}

function regBuscarReg_(pin) {
  var v = regHoja_('REG_USUARIOS', REG_COLS_USUARIOS).getDataRange().getValues(); if (v.length < 2) return null;
  var c = regIdx_(v[0]);
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][c.PIN]).trim() !== pin) continue;
    if (String(v[i][c.ACTIVO] || 'SI').toUpperCase() === 'NO') return { inactivo: true };
    return { nombre: String(v[i][c.NOMBRE]).trim(), unidad: String(v[i][c.UNIDAD]).trim(), cargo: String(v[i][c.CARGO]).trim(),
      rol: String(v[i][c.ROL] || 'OPERADOR').trim().toUpperCase(), fuente: 'SEGUIRE' };
  }
  return null;
}

function regBuscar_(pin) {
  pin = String(pin || '').trim(); if (!/^\d{4,6}$/.test(pin)) return null;
  var a = regBuscarTrz_(pin), b = regBuscarReg_(pin);
  if (a && b && !a.inactivo && !b.inactivo && regNorm_(a.nombre) !== regNorm_(b.nombre)) return { repetido: true };
  return (a && !a.inactivo) ? a : (b || a);
}

function regAuditar_(pin, res, u) { try { regHoja_('REG_ACCESOS', REG_COLS_ACC).appendRow([new Date(), '…' + String(pin || '').slice(-2), res, u || '']); } catch (e) {} }

function regAutenticar_(pin) {
  var cache = CacheService.getScriptCache(), n = Number(cache.get('reg_fallos') || 0);
  if (n >= REG_MAX_FALLOS) return { error: 'Demasiados intentos fallidos. Espere 10 minutos.' };
  var u = regBuscar_(pin);
  if (!u) { cache.put('reg_fallos', String(n + 1), REG_VENTANA); regAuditar_(pin, 'PIN_INVALIDO', ''); return { error: 'Clave incorrecta.' }; }
  if (u.inactivo) return { error: 'Usuario inactivo. Consulte a la Torre de Control.' };
  if (u.repetido) { regAuditar_(pin, 'PIN_REPETIDO', ''); return { error: 'Esta clave está asignada a dos personas. Pida a la Torre de Control una clave nueva.' }; }
  return { usuario: u };
}

function regHitosDe_(u) {
  if (u.rol === 'SUPERVISOR') return REG_HITOS.map(function (h) { return h[0]; });
  if (u.rol === 'CONSULTA') return [];
  var un = regNorm_(u.unidad);
  return REG_HITOS.filter(function (h) { return h[2].some(function (x) { return regNorm_(x) === un; }); }).map(function (h) { return h[0]; });
}

function regLogin_(d) {
  var r = regAutenticar_(d.pin); if (r.error) return { success: false, error: r.error };
  regAuditar_(d.pin, 'INGRESO', r.usuario.nombre);
  return { success: true, nombre: r.usuario.nombre, unidad: r.usuario.unidad, cargo: r.usuario.cargo, rol: r.usuario.rol, fuente: r.usuario.fuente, hitos: regHitosDe_(r.usuario) };
}

/* ------------------------------ lectura ------------------------------ */

function regEventos_(filtro) {
  var sh = regHoja_('REG_BITACORA', REG_COLS_BIT), v = sh.getDataRange().getValues(); if (v.length < 2) return [];
  var c = regIdx_(v[0]), out = [];
  for (var i = 1; i < v.length; i++) {
    var r = v[i], o = {};
    REG_COLS_BIT.forEach(function (k) { o[k] = r[c[k]] instanceof Date ? regFmt_(r[c[k]], k === 'TS_SERVIDOR' || k === 'ANULADO_TS') : r[c[k]]; });
    if (filtro && !filtro(o)) continue;
    out.push(o);
  }
  return out;
}

function regSolicitud_(folio, entrega) {
  var v = regHoja_('REG_SOLICITUDES', REG_COLS_SOL).getDataRange().getValues(); if (v.length < 2) return null;
  var c = regIdx_(v[0]);
  for (var i = v.length - 1; i >= 1; i--) {
    if (String(v[i][c.FOLIO]) === folio && String(v[i][c.ENTREGA]) === String(entrega) && String(v[i][c.ESTADO]) !== 'ANULADA') {
      var o = {}; REG_COLS_SOL.forEach(function (k) { o[k] = v[i][c[k]] instanceof Date ? regFmt_(v[i][c[k]], true) : v[i][c[k]]; }); return o;
    }
  }
  return null;
}

function regLinea_(folio, entrega, oc) {
  var ev = regEventos_(function (o) {
    return (String(o.FOLIO) === folio && String(o.ENTREGA) === String(entrega)) || (oc && String(o.OC) === oc && !o.FOLIO);
  });
  return { success: true, solicitud: regSolicitud_(folio, entrega), eventos: ev, hitos: REG_HITOS, plazo: REG_PLAZO_DIAS };
}

/* ------------------------------ escritura ------------------------------ */

function regEmitir_(d) {
  var r = regAutenticar_(d.pin); if (r.error) return { success: false, error: r.error };
  var u = r.usuario; if (regHitosDe_(u).indexOf('EMITIDA') < 0) return { success: false, error: 'Su unidad no emite solicitudes.' };
  var s = d.sol || {};
  var nota = String(s.nota || '').trim(), anio = String(s.anio || '').trim(), entrega = String(s.entrega || '').trim();
  if (!/^\d{1,5}$/.test(nota) || !/^20\d\d$/.test(anio) || !entrega) return { success: false, error: 'Falta número de nota, año o entrega.' };
  var folio = nota + '-' + anio;
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    if (regSolicitud_(folio, entrega)) return { success: false, error: 'La solicitud ' + folio + ', entrega ' + entrega + ', ya fue emitida.' };
    var lugares = s.lugares || [], total = lugares.reduce(function (a, l) { return a + Number(l.q || 0); }, 0);
    var errPar = regRevisarPartidas_(s.partidas || [], Math.round(total * Number(s.precio || 0) * 100) / 100);
    if (errPar) return { success: false, error: errPar };
    var fila = { TS_SERVIDOR: new Date(), FOLIO: folio, NOTA: nota, ANIO: anio, ENTREGA: entrega, TIPO: s.tipo || 'SE', VARIANTE: s.variante || '',
      OC: String(s.oc || ''), ACTO: s.acto || '', COD: String(s.cod || ''), RENGLON: s.renglon || '', DESCRIPCION: s.desc || '', PROVEEDOR: s.prov || '',
      PRECIO: Number(s.precio || 0), LUGARES_JSON: JSON.stringify(lugares), CANTIDAD: total, MONTO: Math.round(total * Number(s.precio || 0) * 100) / 100,
      PARTIDAS_JSON: JSON.stringify(s.partidas || []), EMITIDA_POR: u.nombre, ESTADO: 'EMITIDA' };
    regHoja_('REG_SOLICITUDES', REG_COLS_SOL).appendRow(REG_COLS_SOL.map(function (k) { return fila[k] == null ? '' : fila[k]; }));
    var bit = regHoja_('REG_BITACORA', REG_COLS_BIT), hoy = regHoy_();
    lugares.forEach(function (l) {
      var e = { TS_SERVIDOR: new Date(), ID_EVENTO: Utilities.getUuid(), ID_CLIENTE: String(d.idCliente || '') + '-' + l.punto, FOLIO: folio, ENTREGA: entrega,
        OC: fila.OC, PUNTO: l.punto, HITO: 'EMITIDA', FECHA_HITO: hoy, CANTIDAD: Number(l.q || 0), USUARIO: u.nombre, UNIDAD: u.unidad, CANAL: 'GENERADOR',
        OBSERVACION: '', ESTADO: 'VIGENTE' };
      bit.appendRow(REG_COLS_BIT.map(function (k) { return e[k] == null ? '' : e[k]; }));
    });
  } finally { lock.releaseLock(); }
  regAgendarPublicacion_();
  return { success: true, folio: folio, entrega: entrega, nombre: u.nombre, unidad: u.unidad, rol: u.rol, hitos: regHitosDe_(u) };
}

function regHito_(d) {
  var r = regAutenticar_(d.pin); if (r.error) return { success: false, error: r.error };
  var u = r.usuario, hito = String(d.hito || '').toUpperCase();
  var def = REG_HITOS.filter(function (h) { return h[0] === hito; })[0];
  if (!def) return { success: false, error: 'Hito no reconocido.' };
  if (regHitosDe_(u).indexOf(hito) < 0) return { success: false, error: 'Su unidad (' + u.unidad + ') no registra «' + def[1] + '».' };
  var folio = String(d.folio || ''), entrega = String(d.entrega || ''), oc = String(d.oc || ''), punto = String(d.punto || '');
  if (def[4] === 'linea' && (!folio || !entrega)) return { success: false, error: 'Falta el folio o la entrega.' };
  if (def[4] === 'orden' && !oc) return { success: false, error: 'Falta la orden de compra.' };
  var f = String(d.fecha || regHoy_()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return { success: false, error: 'Fecha inválida.' };
  if (f > regHoy_()) return { success: false, error: 'La fecha no puede ser futura.' };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var ev = regEventos_(function (o) {
      if (o.ESTADO === 'ANULADO') return false;
      return def[4] === 'orden' ? (String(o.OC) === oc && !o.FOLIO) : (String(o.FOLIO) === folio && String(o.ENTREGA) === entrega);
    });
    if (d.idCliente && ev.some(function (o) { return String(o.ID_CLIENTE) === String(d.idCliente); })) return { success: true, duplicado: true };
    var mismoPunto = function (o) { return def[4] === 'orden' || !punto || !o.PUNTO || String(o.PUNTO) === punto; };
    if (def[3]) {
      var prev = ev.filter(function (o) { return o.HITO === def[3] && mismoPunto(o); });
      if (!prev.length && u.rol !== 'SUPERVISOR') {
        var nprev = REG_HITOS.filter(function (h) { return h[0] === def[3]; })[0][1];
        return { success: false, error: 'Falta el hito previo: «' + nprev + '».' };
      }
      var fprev = prev.map(function (o) { return String(o.FECHA_HITO); }).sort().pop();
      if (fprev && f < fprev) return { success: false, error: 'La fecha no puede ser anterior a ' + fprev + '.' };
    }
    if (hito !== 'RECIBIDA' && ev.some(function (o) { return o.HITO === hito && mismoPunto(o); })) return { success: false, error: 'Ese hito ya está registrado.' };
    var e = { TS_SERVIDOR: new Date(), ID_EVENTO: Utilities.getUuid(), ID_CLIENTE: String(d.idCliente || ''), FOLIO: folio, ENTREGA: entrega, OC: oc,
      PUNTO: punto, HITO: hito, FECHA_HITO: f, CANTIDAD: Number(d.cantidad || 0) || '', USUARIO: u.nombre, UNIDAD: u.unidad,
      CANAL: String(d.canal || 'PANEL'), OBSERVACION: String(d.obs || '').slice(0, 500), ESTADO: 'VIGENTE' };
    regHoja_('REG_BITACORA', REG_COLS_BIT).appendRow(REG_COLS_BIT.map(function (k) { return e[k] == null ? '' : e[k]; }));
  } finally { lock.releaseLock(); }
  regAgendarPublicacion_();
  return { success: true, id: e.ID_EVENTO };
}

function regAnular_(d) {
  var r = regAutenticar_(d.pin); if (r.error) return { success: false, error: r.error };
  if (r.usuario.rol !== 'SUPERVISOR') return { success: false, error: 'Solo un supervisor anula.' };
  if (!d.motivo || String(d.motivo).trim().length < 5) return { success: false, error: 'Escriba el motivo de la anulación.' };
  var sh = regHoja_('REG_BITACORA', REG_COLS_BIT), v = sh.getDataRange().getValues(), c = regIdx_(v[0]);
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][c.ID_EVENTO]) !== String(d.idEvento)) continue;
    sh.getRange(i + 1, c.ESTADO + 1).setValue('ANULADO');
    sh.getRange(i + 1, c.ANULADO_POR + 1).setValue(r.usuario.nombre);
    sh.getRange(i + 1, c.ANULADO_TS + 1).setValue(new Date());
    sh.getRange(i + 1, c.ANULADO_MOTIVO + 1).setValue(String(d.motivo).slice(0, 300));
    regAgendarPublicacion_();
    return { success: true };
  }
  return { success: false, error: 'Evento no encontrado.' };
}

/* Anula una solicitud emitida por error (solo supervisor, con motivo). La fila queda con ESTADO ANULADA
   y todos sus hitos vigentes (emitida, partida, aviso, retiro…) quedan anulados con el mismo motivo:
   el folio y la entrega se pueden volver a emitir. */
function regAnularSolicitud_(d) {
  var r = regAutenticar_(d.pin); if (r.error) return { success: false, error: r.error };
  if (r.usuario.rol !== 'SUPERVISOR') return { success: false, error: 'Solo un supervisor anula.' };
  var folio = String(d.folio || ''), entrega = String(d.entrega || ''), motivo = String(d.motivo || '').trim();
  if (motivo.length < 5) return { success: false, error: 'Escriba el motivo de la anulación.' };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var ss = regHoja_('REG_SOLICITUDES', REG_COLS_SOL), v = ss.getDataRange().getValues(), c = regIdx_(v[0]), n = 0;
    for (var i = 1; i < v.length; i++) {
      if (String(v[i][c.FOLIO]) === folio && String(v[i][c.ENTREGA]) === entrega && String(v[i][c.ESTADO]) !== 'ANULADA') { ss.getRange(i + 1, c.ESTADO + 1).setValue('ANULADA'); n++; }
    }
    if (!n) return { success: false, error: 'No hay una solicitud vigente ' + folio + ', entrega ' + entrega + '.' };
    var sb = regHoja_('REG_BITACORA', REG_COLS_BIT), vb = sb.getDataRange().getValues(), cb = regIdx_(vb[0]);
    for (var j = 1; j < vb.length; j++) {
      if (String(vb[j][cb.FOLIO]) === folio && String(vb[j][cb.ENTREGA]) === entrega && vb[j][cb.ESTADO] !== 'ANULADO') {
        sb.getRange(j + 1, cb.ESTADO + 1).setValue('ANULADO'); sb.getRange(j + 1, cb.ANULADO_POR + 1).setValue(r.usuario.nombre);
        sb.getRange(j + 1, cb.ANULADO_TS + 1).setValue(new Date()); sb.getRange(j + 1, cb.ANULADO_MOTIVO + 1).setValue('Solicitud anulada: ' + motivo.slice(0, 280));
      }
    }
  } finally { lock.releaseLock(); }
  regAgendarPublicacion_();
  return { success: true };
}

/* ------------------------------ partidas presupuestarias (pieza 11) ------------------------------ */

function regMoney_(n) { return 'B/. ' + Number(n || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

function regPartidas_() {
  var v = regHoja_('REG_PARTIDAS', REG_COLS_PAR).getDataRange().getValues(), c = regIdx_(v[0]), m = {};
  for (var i = 1; i < v.length; i++) {
    var k = String(v[i][c.PARTIDA] || '').trim(); if (!k) continue;
    m[k] = { fila: i + 1, partida: k, descripcion: String(v[i][c.DESCRIPCION] || ''), familia: String(v[i][c.FAMILIA] || ''),
      asignado: Number(v[i][c.ASIGNADO] || 0), fuente: String(v[i][c.FUENTE] || ''), activa: String(v[i][c.ACTIVA] || 'SI').toUpperCase() !== 'NO',
      actualizadoPor: String(v[i][c.ACTUALIZADO_POR] || ''), ts: regFmt_(v[i][c.TS], true) };
  }
  return m;
}

/* Importe comprometido por partida: MONTO de cada solicitud vigente × su porcentaje. */
function regComprometido_(sol) {
  var m = {};
  sol.forEach(function (o) {
    if (String(o.ESTADO) === 'ANULADA') return;
    var ps = []; try { ps = JSON.parse(o.PARTIDAS_JSON || '[]'); } catch (e) {}
    ps.forEach(function (x) { var k = String(x.p || '').trim(); if (!k) return; m[k] = (m[k] || 0) + Number(o.MONTO || 0) * Number(x.pc || 0) / 100; });
  });
  return m;
}

function regSolicitudesVigentes_() {
  var sv = regHoja_('REG_SOLICITUDES', REG_COLS_SOL).getDataRange().getValues(), sc = regIdx_(sv[0]), out = [];
  for (var i = 1; i < sv.length; i++) { var o = {}; REG_COLS_SOL.forEach(function (k) { o[k] = sv[i][sc[k]]; }); out.push(o); }
  return out;
}

/* Regla del servidor al emitir: cada partida existe en el catálogo, está activa, los porcentajes suman 100
   y el importe cabe en el disponible (asignado − comprometido). */
function regRevisarPartidas_(ps, monto) {
  if (!ps.length) return 'Falta la partida presupuestaria.';
  var cat = regPartidas_(), comp = regComprometido_(regSolicitudesVigentes_()), suma = 0, fmt = regMoney_;
  for (var i = 0; i < ps.length; i++) {
    var k = String(ps[i].p || '').trim(), pc = Number(ps[i].pc || 0); suma += pc;
    if (!REG_PAR_RX.test(k)) return 'La partida «' + k + '» no tiene el formato de 12 grupos.';
    var p = cat[k];
    if (!p) return 'La partida ' + k + ' no está en el catálogo de ' + REG_UNIDAD_PRESUPUESTO + '.';
    if (!p.activa) return 'La partida ' + k + ' está cerrada por ' + REG_UNIDAD_PRESUPUESTO + '.';
    var imp = monto * pc / 100, disp = p.asignado - (comp[k] || 0);
    if (imp > disp + 0.005) return 'La partida ' + k + ' no alcanza: esta solicitud le carga ' + fmt(imp) + ' y le quedan ' + fmt(Math.max(0, disp)) + '.';
  }
  if (Math.abs(suma - 100) > 0.01) return 'Los porcentajes de las partidas suman ' + suma + ' %; deben sumar 100 %.';
  return '';
}

/* Alta o ajuste de una partida: solo Análisis y Control Presupuestario o un supervisor. Todo cambio queda en REG_PARTIDAS_HIST. */
function regPartidaGuardar_(d) {
  var r = regAutenticar_(d.pin); if (r.error) return { success: false, error: r.error };
  var u = r.usuario;
  if (u.rol !== 'SUPERVISOR' && regNorm_(u.unidad) !== regNorm_(REG_UNIDAD_PRESUPUESTO)) return { success: false, error: 'Solo ' + REG_UNIDAD_PRESUPUESTO + ' ajusta las partidas.' };
  var k = String(d.partida || '').trim(), asig = Number(d.asignado), motivo = String(d.motivo || '').trim();
  if (!REG_PAR_RX.test(k)) return { success: false, error: 'La partida debe tener 12 grupos, como 1-10-0-2-001-08-12-244-4-0-00-02.' };
  if (!(asig >= 0)) return { success: false, error: 'El monto asignado debe ser un número mayor o igual a cero.' };
  if (motivo.length < 5) return { success: false, error: 'Escriba el motivo del cambio (queda en el historial).' };
  var sh = regHoja_('REG_PARTIDAS', REG_COLS_PAR), hist = regHoja_('REG_PARTIDAS_HIST', REG_COLS_PARH), cat = regPartidas_(), p = cat[k], ahora = new Date();
  var nuevo = { PARTIDA: k, DESCRIPCION: String(d.descripcion || (p && p.descripcion) || ''), FAMILIA: String(d.familia || (p && p.familia) || ''),
    ASIGNADO: asig, FUENTE: String(d.fuente || (p && p.fuente) || 'Ajuste de ' + REG_UNIDAD_PRESUPUESTO), ACTIVA: d.activa === false || d.activa === 'NO' ? 'NO' : 'SI',
    ACTUALIZADO_POR: u.nombre, TS: ahora };
  if (p) {
    var comp = regComprometido_(regSolicitudesVigentes_())[k] || 0;
    if (asig + 0.005 < comp) return { success: false, error: 'No se puede asignar menos de lo ya comprometido (' + regMoney_(comp) + ').' };
    [['DESCRIPCION', p.descripcion], ['FAMILIA', p.familia], ['ASIGNADO', p.asignado], ['ACTIVA', p.activa ? 'SI' : 'NO']].forEach(function (x) {
      if (String(x[1]) !== String(nuevo[x[0]])) hist.appendRow([ahora, k, x[0], x[1], nuevo[x[0]], u.nombre, motivo]);
    });
    sh.getRange(p.fila, 1, 1, REG_COLS_PAR.length).setValues([REG_COLS_PAR.map(function (c) { return nuevo[c]; })]);
  } else {
    sh.appendRow(REG_COLS_PAR.map(function (c) { return nuevo[c]; }));
    hist.appendRow([ahora, k, 'ALTA', '', asig, u.nombre, motivo]);
  }
  regAgendarPublicacion_();
  return { success: true };
}

/* Lo que publica partidas.json: por partida, asignado, comprometido, disponible y sus solicitudes
   con el estado de la certificación (hito «Partida certificada» en todos sus lugares). */
function regPartidasPublicas_(sol, ev) {
  var cat = regPartidas_(), comp = regComprometido_(sol), cert = {};
  ev.forEach(function (o) { if (o.HITO === 'PARTIDA' && o.ESTADO !== 'ANULADO') cert[o.FOLIO + '|' + o.ENTREGA + '|' + o.PUNTO] = o; });
  var lista = Object.keys(cat).map(function (k) { var p = cat[k]; delete p.fila; p.comprometido = Math.round((comp[k] || 0) * 100) / 100; p.disponible = Math.round((p.asignado - p.comprometido) * 100) / 100; p.solicitudes = []; return p; });
  var idx = {}; lista.forEach(function (p) { idx[p.partida] = p; });
  sol.forEach(function (o) {
    if (String(o.ESTADO) === 'ANULADA') return;
    var ps = [], lug = []; try { ps = JSON.parse(o.PARTIDAS_JSON || '[]'); lug = JSON.parse(o.LUGARES_JSON || '[]'); } catch (e) {}
    var puntos = lug.map(function (l) { return l.punto; }), hechos = puntos.filter(function (pt) { return cert[o.FOLIO + '|' + o.ENTREGA + '|' + pt]; });
    var c0 = hechos.length ? cert[o.FOLIO + '|' + o.ENTREGA + '|' + hechos[0]] : null;
    ps.forEach(function (x) {
      var p = idx[String(x.p || '').trim()]; if (!p) return;
      p.solicitudes.push({ folio: o.FOLIO, entrega: o.ENTREGA, oc: o.OC, desc: o.DESCRIPCION, prov: o.PROVEEDOR, emitida: o.TS_SERVIDOR, emitidaPor: o.EMITIDA_POR,
        monto: Number(o.MONTO || 0), pc: Number(x.pc || 0), importe: Math.round(Number(o.MONTO || 0) * Number(x.pc || 0)) / 100, puntos: puntos,
        certificada: puntos.length > 0 && hechos.length === puntos.length, certificadaPor: c0 ? c0.USUARIO : '', certificadaEl: c0 ? c0.FECHA_HITO : '' });
    });
  });
  var hv = regHoja_('REG_PARTIDAS_HIST', REG_COLS_PARH).getDataRange().getValues(), hc = regIdx_(hv[0]), historial = [];
  for (var i = hv.length - 1; i >= 1 && historial.length < 200; i--) historial.push({ ts: regFmt_(hv[i][hc.TS], true), partida: hv[i][hc.PARTIDA], campo: hv[i][hc.CAMPO], antes: hv[i][hc.ANTES], despues: hv[i][hc.DESPUES], usuario: hv[i][hc.USUARIO], motivo: hv[i][hc.MOTIVO] });
  return { partidas: lista, historial: historial };
}

/* Siembra inicial (una sola vez): las dos partidas de medicamentos que usan las solicitudes de 2026
   (85 % y 15 %), con la asignación del programa del Precio Único 2027 (B/. 129,151,793.98, 15-dic-2026)
   repartida igual. Análisis y Control Presupuestario la ajusta desde partidas.html. No toca lo que ya exista. */
function regSembrarPartidas() {
  var sh = regHoja_('REG_PARTIDAS', REG_COLS_PAR); regHoja_('REG_PARTIDAS_HIST', REG_COLS_PARH);
  var cat = regPartidas_(), total = 129151793.98, fuente = 'Programa del Precio Único 2027 (15-dic-2026), repartido 85 % / 15 % como en las solicitudes de 2026';
  [['1-10-0-2-001-08-12-244-4-0-00-02', 'Medicamentos · 85 % de cada solicitud', 0.85], ['1-10-0-4-001-08-12-244-4-0-00-02', 'Medicamentos · 15 % de cada solicitud', 0.15]].forEach(function (x) {
    if (cat[x[0]]) return;
    var asig = Math.round(total * x[2] * 100) / 100;
    sh.appendRow([x[0], x[1], 'Medicamentos', asig, fuente, 'SI', 'Torre de Control', new Date()]);
    regHoja_('REG_PARTIDAS_HIST', REG_COLS_PARH).appendRow([new Date(), x[0], 'ALTA', '', asig, 'Torre de Control', 'Siembra inicial desde el Precio Único 2027']);
  });
  regPublicar_(true);
}

/* ------------------------------ publicación a GitHub ------------------------------ */

function regSubir_(ruta, obj, token) {
  var api = 'https://api.github.com/repos/TorredeControlCSS/' + REG_GH_REPO + '/contents/' + ruta;
  var h = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, sha = null;
  var g = UrlFetchApp.fetch(api + '?ref=main', { method: 'get', headers: h, muteHttpExceptions: true });
  if (g.getResponseCode() === 200) sha = JSON.parse(g.getContentText()).sha;
  var p = { message: 'Actualizar ' + ruta + ' (' + obj._meta.generado + ')', content: Utilities.base64Encode(JSON.stringify(obj), Utilities.Charset.UTF_8), branch: 'main' };
  if (sha) p.sha = sha;
  var res = UrlFetchApp.fetch(api, { method: 'put', headers: h, contentType: 'application/json', payload: JSON.stringify(p), muteHttpExceptions: true });
  return res.getResponseCode() === 200 || res.getResponseCode() === 201;
}

function regPublicar_(forzar) {
  var props = PropertiesService.getScriptProperties(), token = props.getProperty('GH_TOKEN');
  if (!token) return { success: false, error: 'Falta GH_TOKEN.' };
  var ev = regEventos_(null).map(function (o) { delete o.ID_CLIENTE; return o; });
  var sv = regHoja_('REG_SOLICITUDES', REG_COLS_SOL).getDataRange().getValues(), sc = regIdx_(sv[0]), sol = [];
  for (var i = 1; i < sv.length; i++) { var o = {}; REG_COLS_SOL.forEach(function (k) { o[k] = sv[i][sc[k]] instanceof Date ? regFmt_(sv[i][sc[k]], true) : sv[i][sc[k]]; }); sol.push(o); }
  var par = regPartidasPublicas_(sol, ev);
  var cuerpo = JSON.stringify([ev, sol, par]);
  var huella = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, cuerpo, Utilities.Charset.UTF_8));
  if (!forzar && props.getProperty('REG_HUELLA') === huella) return { success: true, sinCambios: true };
  var gen = Utilities.formatDate(new Date(), 'America/Panama', 'yyyy-MM-dd HH:mm') + ' PTY';
  var ok1 = regSubir_(REG_GH_BITACORA, { _meta: { fuente: 'REG_BITACORA · SEGUIRE', filas: ev.length, generado: gen }, eventos: ev }, token);
  var ok2 = regSubir_(REG_GH_SOLICITUDES, { _meta: { fuente: 'REG_SOLICITUDES · SEGUIRE', filas: sol.length, generado: gen }, solicitudes: sol }, token);
  var ok3 = regSubir_(REG_GH_PARTIDAS, { _meta: { fuente: 'REG_PARTIDAS · SEGUIRE', filas: par.partidas.length, generado: gen }, partidas: par.partidas, historial: par.historial }, token);
  if (ok1 && ok2 && ok3) props.setProperty('REG_HUELLA', huella);
  return { success: ok1 && ok2 && ok3, eventos: ev.length, solicitudes: sol.length, partidas: par.partidas.length };
}

/* La publicación a Pages no se hace dentro del registro (el usuario no espera a GitHub):
   se agenda una sola vez 45 s después, igual que Trazabilidad (trzDisparoUnico). */
function regAgendarPublicacion_() {
  try {
    var ya = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'regDisparoUnico'; });
    if (!ya) ScriptApp.newTrigger('regDisparoUnico').timeBased().after(45 * 1000).create();
  } catch (e) { try { regPublicar_(false); } catch (e2) {} }
}
function regDisparoUnico() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'regDisparoUnico') ScriptApp.deleteTrigger(t); });
  regPublicar_(false);
}

function regPublicarAhora() { var r = regPublicar_(true); Logger.log(JSON.stringify(r)); return r; }


/* ------------------------------ empalme 2026 ------------------------------ */
/* Siembra en la bitácora las líneas abiertas del histórico 2026 (registro.json publicado),
   para que cada unidad continúe desde el hito donde quedó. Se puede correr varias veces:
   no duplica (usa ID_CLIENTE = H26|folio|entrega|punto|hito). */
function regSembrarHistorico() {
  var url = 'https://torrecontrolcss.org/seguire/data/registro.json?_=' + Date.now();
  var d = JSON.parse(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText());
  var C = {}; d.cols.forEach(function (k, i) { C[k] = i; });
  var ya = {}; regEventos_(null).forEach(function (o) { ya[String(o.ID_CLIENTE)] = 1; });
  var sh = regHoja_('REG_BITACORA', REG_COLS_BIT), filas = [], ahora = new Date();
  d.rows.forEach(function (r) {
    var est = r[C.estado]; if (est === 'RECIBIDA' || !r[C.nota]) return;
    var folio = r[C.nota] + '-' + (r[C.anio] || '2026'), ent = r[C.entrega] == null ? '' : String(r[C.entrega]);
    [['EMITIDA', r[C.emit] || r[C.venc]], ['NOTIFICADA', r[C.notif]], ['RETIRADA', r[C.retiro]]].forEach(function (h) {
      if (!h[1]) return;
      var idc = 'H26|' + folio + '|' + ent + '|' + r[C.punto] + '|' + h[0]; if (ya[idc]) return; ya[idc] = 1;
      var e = { TS_SERVIDOR: ahora, ID_EVENTO: Utilities.getUuid(), ID_CLIENTE: idc, FOLIO: folio, ENTREGA: ent, OC: r[C.oc], PUNTO: r[C.punto],
        HITO: h[0], FECHA_HITO: String(h[1]).slice(0, 10), CANTIDAD: h[0] === 'EMITIDA' ? r[C.qty] : '', USUARIO: 'Empalme 2026', UNIDAD: 'Torre de Control',
        CANAL: 'HISTORICO 2026', OBSERVACION: 'Fuentes: ' + r[C.fuentes], ESTADO: 'VIGENTE' };
      filas.push(REG_COLS_BIT.map(function (k) { return e[k] == null ? '' : e[k]; }));
    });
  });
  if (filas.length) sh.getRange(sh.getLastRow() + 1, 1, filas.length, REG_COLS_BIT.length).setValues(filas);
  Logger.log('Empalme 2026: ' + filas.length + ' hitos sembrados.');
  regPublicar_(true);
}

/* ------------------------------ instalación ------------------------------ */

function regInstalar() {
  var ss = regLibro_();
  var su = regHoja_('REG_USUARIOS', REG_COLS_USUARIOS);
  regHoja_('REG_SOLICITUDES', REG_COLS_SOL); regHoja_('REG_BITACORA', REG_COLS_BIT); regHoja_('REG_ACCESOS', REG_COLS_ACC);
  regHoja_('REG_PARTIDAS', REG_COLS_PAR); regHoja_('REG_PARTIDAS_HIST', REG_COLS_PARH);
  var h1 = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1'); if (h1 && ss.getSheets().length > 1) ss.deleteSheet(h1);
  // Un PIN de prueba por unidad (NOTA = PRUEBA). Se reemplazan por los titulares en cada capacitación.
  if (su.getLastRow() < 2) {
    var unidades = ['Planificación', 'Análisis y Control Presupuestario', 'Control y Seguimiento', 'CEDIS', 'Regente de farmacia', 'Kardex',
      'Compras y Fiscalización', 'Estadística y Proyección de Gestión', 'Dirección de Abastos'];
    var filas = unidades.map(function (un, i) { return [String(910001 + i), 'Prueba ' + un, un, 'Prueba', 'OPERADOR', 'SI', '', 'PRUEBA']; });
    filas.push(['919999', 'Torre de Control', 'Torre de Control', 'Supervisor', 'SUPERVISOR', 'SI', '', 'PRUEBA']);
    su.getRange(2, 1, filas.length, REG_COLS_USUARIOS.length).setValues(filas);
  }
  Logger.log('Listo. Libro: ' + ss.getUrl());
}
