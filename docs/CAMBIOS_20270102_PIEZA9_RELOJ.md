# SEGUIRE · Pieza 9 · Reloj por etapa y correo diario por responsable (2-ene-2027)

## Qué hace
- **Reloj por etapa**: cada paso abierto de una solicitud tiene un plazo en días calendario que empieza el día en que se registró el paso anterior. Semáforo: verde < 70 % del plazo, ámbar 70–100 %, rojo pasado el plazo.
- **Un solo cálculo** (`reloj.js`) para el panel de Control y Seguimiento, la página del QR y el correo diario del servidor (`gas/SEGUIRE_RELOJ.gs` se arma con `scripts/armar_reloj_gs.py` a partir de `reloj.js` + `gas/partes/SEGUIRE_RELOJ_correo.gs`).
- **Plazos configurables** en la hoja `REG_PLAZOS` del libro «SEGUIRE · Registro Maestro». Se publican como `data/plazos.json` (solo cuando cambian) y el panel y el QR los leen.

| Paso | Plazo | Empieza con | Lo registra | Fuente |
|---|---|---|---|---|
| Certificar la partida | 15 d | emisión | Análisis y Control Presupuestario | regla del seguimiento del Precio Único |
| Avisar al proveedor | 5 d | emisión | Control y Seguimiento | propuesto |
| Registrar el retiro | 5 d | aviso | Control y Seguimiento | propuesto (2026: 75 % en ≤ 4 días) |
| Entrega del proveedor | 30 d | retiro | Proveedor | plazo de la solicitud |
| Entrada en SAP | 3 d | recepción | Kardex | regla del seguimiento del Precio Único |
| Informe de recepción | 5 d | recepción | Control y Seguimiento | propuesto |

## Pantallas
- `control.html`: columna «Paso en curso» (etiqueta con días y plazo, y la unidad que responde), tarjeta «Detenidas fuera de plazo», orden por atraso del paso, Excel con paso/días/plazo/responsable y sección «Cómo se calcula el reloj de cada paso».
- `q.html`: el paso que toca muestra «Lleva X de Y días» con barra; la partida pendiente de 2027 también. En 2026 solo para líneas que seguían en plazo. La anulación del supervisor ahora usa un cuadro propio (ya no el `prompt` del navegador).

## Correo diario (`SEGUIRE_RELOJ.gs`)
- Lunes a viernes, 7:00 a. m. (disparador `segCorreoDisparo`). Un correo por unidad solo si tiene pasos en ámbar o rojo, con tarjetas (pasados de plazo, por vencer, total, variación contra el correo anterior), los 12 más atrasados, cinta amarilla y Excel adjunto con la lista completa.
- Quién responde: aviso, retiro, informe y entregas que vencen en ≤ 5 días → Control y Seguimiento; partida → Análisis y Control Presupuestario; entrada en SAP → Kardex; entregas vencidas → Estadística y Proyección de Gestión.
- Destinatarios: hoja `REG_CORREO_DIARIO` (UNIDAD | NOMBRE | CORREO | ENVIO PARA/CC/NO), sembrada con TRZ_USUARIOS y REG_USUARIOS.
- Interruptor: propiedad `SEG_CORREO_ACTIVO` (apagado). `segCorreoEnviarmePrueba` manda todo solo a quien ejecuta. `segCorreoActivar` solo con el visto bueno del Director/Torre de Control.
- Sale por `correoEnviar_` (Resend → Gmail, bitácora CORREO_BITACORA, pausa de correos internos).

## Pendiente
- Revisar la hoja `REG_CORREO_DIARIO` y los plazos propuestos en las capacitaciones del 4 al 8 de enero; encender el envío real.
- Nueva versión de la implementación (incluye la corrección de `regAnularSolicitud_` que anula todos los pasos de la solicitud).
