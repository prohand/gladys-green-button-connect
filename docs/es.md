# Green Button Connect

Importa en Gladys el consumo eléctrico que su compañía publica mediante **Green Button Connect My Data**, el estándar norteamericano (NAESB ESPI) que ofrecen PG&E, SCE, SDG&E, Toronto Hydro, Hydro One y muchas otras compañías en Estados Unidos y Canadá.

Cada contador de electricidad de su suscripción se convierte en un dispositivo en Gladys. Su consumo se guarda por franjas de 30 minutos (o por día, para los contadores leídos una vez al día), fechado con la hora de la lectura: Gladys calcula su coste con su contrato de energía y lo muestra en los paneles de energía.

## Antes de empezar

Green Button Connect My Data funciona **autorizando una aplicación** en su compañía. Cada compañía tiene su propio portal (el «Data Custodian»):

1. En el portal Green Button / «Share My Data» de su compañía, registre una aplicación de terceros para Gladys. Según la compañía, es un formulario de autoservicio o una solicitud a su equipo Green Button.
2. La compañía le da: un **ID de cliente**, un **secreto de cliente**, la **URL de autorización** y la **URL de token** de su servidor OAuth 2.0, y el **scope** de los datos (un texto como `FB=1_3_4_5_13_14_39;IntervalDuration=900;...`).
3. La compañía pide una **URI de redirección**: es la dirección de Gladys a la que le devuelve. Pulse una vez **Conectar** (ver abajo): la página de autorización de la compañía la muestra en el parámetro `redirect_uri` de su dirección. Registre esa.

Algunas compañías y agregadores Green Button le dan directamente un **token de acceso** y una **URL de suscripción**: entonces puede prescindir del botón Conectar (ver «Sin el botón Conectar»).

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Green Button Connect** y pulse **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

- **URL de autorización**, **URL de token**, **ID de cliente**, **Secreto de cliente**, **Scope**: los valores de su registro. Guarde.
- **Cuenta de la compañía**: pulse **Conectar**, identifíquese en el sitio de la compañía y autorice Gladys. De vuelta en Gladys, el estado pasa a conectado y empieza la primera sincronización.
- **Sin el botón Conectar**: rellene en su lugar la **URL de suscripción** (la dirección ESPI `Batch/Subscription`) y el **token de acceso**. La URL de suscripción también sustituye a la que devuelve la compañía al conectarse.
- **Historial a importar (días)**: hasta dónde lee la primera sincronización (30 días por defecto, 365 como máximo).
- **Intervalo de sincronización (horas)**: las compañías publican las lecturas con horas o días de retraso, cada 6 horas es suficiente.
- **Umbral de alerta diario (kWh)**: un día por encima activa el desencadenante «Consumo diario por encima del umbral» (0 lo desactiva).

El botón **Sincronizar ahora** lee la compañía de inmediato, sobre el número de días elegido: úselo para importar un historial más antiguo.

## Uso

Tras la primera sincronización, abra la pestaña **Descubrimiento** de la integración y añada su contador. Su historial se publica entonces, y cada sincronización añade las nuevas lecturas.

- Un contador leído cada 5, 15 o 60 minutos lleva una función **consumo de 30 minutos** (una lectura horaria se reparte en dos mitades iguales).
- Un contador leído una vez al día lleva una función **consumo diario**.
- Gladys deduce el **coste** de su contrato de energía: cree uno en los ajustes de energía y vincúlelo al contador.

Solo se importa la electricidad **entregada** a la vivienda: ni los contadores de gas ni la energía inyectada por una instalación solar.

## Escenas y paneles

**Desencadenantes**

- **Nuevos datos de consumo**: la compañía publicó nuevas lecturas de un contador. Variables: nombre del contador, último día completo, su consumo (kWh) y su coste, fin de la última lectura.
- **Consumo diario por encima del umbral**: un día completo superó el umbral de la configuración. Variables: nombre del contador, día, consumo, umbral.
- **Conexión con la compañía perdida**: una sincronización falló tras una correcta, filtrable por motivo (autorización rechazada, servicio no disponible).

**Acciones**

- **Sincronizar Green Button**: lee la compañía ahora. Salidas: contadores encontrados, intervalos publicados, fin de la última lectura.
- **Leer el consumo del último día**: para un contador (el primero si el campo está vacío). Salidas: día, consumo (kWh), coste, últimos 7 días (kWh), fin de la última lectura — por ejemplo para enviar «Ayer: 23,4 kWh» en un mensaje.

**Widget**

- **Consumo Green Button**: consumo del último día y de los últimos 7 días, coste del día cuando la compañía lo proporciona, barras diarias de las dos últimas semanas, última lectura, estado de la conexión y un botón **Actualizar**. Elija el contador en los ajustes del widget (el primero por defecto).

## Privacidad

La integración solo habla con los servidores de su compañía. Los tokens se guardan en la configuración de Gladys y nunca se escriben en los registros.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra una incidencia en el [repositorio de GitHub](https://github.com/prohand/gladys-green-button-connect/issues).
