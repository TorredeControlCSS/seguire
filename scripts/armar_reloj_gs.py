"""Arma gas/SEGUIRE_RELOJ.gs: reloj.js (el mismo cálculo del panel) + el correo diario.
   Así el correo y la pantalla usan exactamente el mismo código."""
import pathlib,re
R=pathlib.Path(__file__).resolve().parent.parent
js=(R/'reloj.js').read_text(encoding='utf-8')
js=re.sub(r"\nif \(typeof module.*\n?","\n",js)
cab='''/**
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
'''
(R/'gas'/'SEGUIRE_RELOJ.gs').write_text(cab+js+'\n'+(R/'gas'/'partes'/'SEGUIRE_RELOJ_correo.gs').read_text(encoding='utf-8'),encoding='utf-8')
print('ok')
