# Catálogo para pequeños negocios

Web publicada: [Mostrador](https://mostrador-catalogos.pages.dev). Acceso: [entrar a un negocio autorizado](https://mostrador-catalogos.pages.dev/entrar).

Mostrador es el nombre elegido para la web. El repositorio interno se llama `catalogo-negocios`; ese nombre no cambia la marca que ve el cliente.

Web independiente con acceso por Google y lista de correos aprobados, administración desde el celular y catálogo público por negocio. Los clientes consultan productos o servicios y abren WhatsApp con el nombre, precio o solicitud de cotización del producto. No se procesa ningún pago.

## Estado

- Cliente implementado con Vite y Supabase JS: acceso autorizado, negocios, productos, borradores, fotos, identidad, textos de secciones, horario semanal y catálogo público.
- Proyecto Supabase `xmigcrwsttukaqbexkct`: migraciones inicial, cuentas autorizadas y enlaces de negocio con historial. No volver a aplicar migraciones sobre este proyecto. El dueño actual quedó autorizado y registrado como administrador.
- Las comprobaciones reales de lectura y denegación confirmaron RLS, bucket privado y permisos de la lista de acceso. No crearon cuentas, fixtures ni enviaron correos.
- La prueba transaccional `tests/security.sql` NO se ejecutó en remoto: su confirmación fue cancelada. Incluye escrituras y borrados de fixtures y no debe usarse en producción ni ejecutarse automáticamente.
- Auditoría del 1 de diciembre de 2026: 218 comprobaciones públicas del catálogo y 33 de rutas/encabezados, 80 de administración simulada (incluyen las 49 anteriores), 10 focales de renovación de imágenes, 27 de acceso simulado y 38 de validadores/imágenes aprobadas. El propietario confirmó además el recorrido real de una segunda cuenta: crear su negocio, guardar un producto y un servicio y ver ambos en el catálogo público. La prueba real prolongada confirmó que renovar firmas y volver a la ventana no reemplaza la pantalla ni vuelve a descargar las fotos cargadas.
- El segundo catálogo superó 25 comprobaciones reales sin sesión: producto de precio fijo y servicio a cotizar, fotos, regreso y enlaces WhatsApp correctos; sin mensajes enviados, errores de ejecución o desbordamiento a 390 y 1440 px.
- Alojamiento gratuito Cloudflare Pages `mostrador-catalogos`. El usuario confirmó haber añadido la nueva dirección de retorno en Supabase y el origen en el cliente Google.
- La tienda de demostración [Lino & Luz](https://mostrador-catalogos.pages.dev/lino-y-luz) tiene identidad completa, logo, portada y 12 productos con fotos generadas con IA. Las redes apuntan a páginas oficiales de cada plataforma; no se inventaron perfiles de la marca. La ficha y el avatar anteriores no admiten nuevas firmas públicas de lectura.
- Acceso configurado: Google está habilitado y el propietario completó un inicio de sesión real conservando Lino & Luz y sus productos. Dos cuentas autorizadas tienen identidad Google; las lecturas con sus identificadores reales confirman que cada una ve únicamente su negocio y sólo la administradora gestiona accesos, incluso ante metadatos administrativos falsificados. Correo/contraseña está deshabilitado en el servicio; el propietario confirmó el hook Before User Created. No se ejercitó un alta real con un tercer correo no autorizado. El recorrido de la segunda cuenta y su publicación fueron confirmados por el propietario; las comprobaciones de roles SQL y las pruebas de interfaz simulada se documentan por separado.

La portada se administra en Mi negocio → Identidad, con vista previa, reemplazo y retirada al guardar. Admite JPG/PNG/WebP de entrada hasta 12 MB, se prepara como JPEG de hasta 1600 px y 2 MiB, y se muestra sin recortes. El título de listado es «Catálogo» y el subtítulo adicional fue retirado.

## Desarrollo

Requiere Node 22.12+ o una versión compatible con Vite 8.4.0.

```sh
npm ci
# Copiar .env.example a .env.local y completar los dos valores públicos.
npm run dev
npm run build
npm run preview
```

Variables de compilación: `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. Se obtienen en Supabase, Project Settings → API. `VITE_PUBLIC_SITE_URL=https://mostrador-catalogos.pages.dev` define la dirección para enlaces compartidos y la transición desde el alojamiento anterior. Usa una clave **publishable**, nunca `service_role` ni la contraseña de la base. Las variables VITE quedan visibles en el navegador por diseño; RLS y las funciones de la base son la barrera de autorización.

La conexión del proyecto seleccionado está guardada sólo en `.env.local`, excluido de Git. El ZIP de publicación ya contiene la configuración pública compilada. La carpeta de código no incluye credenciales administrativas.

## Publicación en Cloudflare

El proyecto actual usa Cloudflare Pages con **Direct Upload**, con la carpeta `dist` compilada localmente. `wrangler.jsonc` configura el nombre y esa carpeta. Pages sirve `index.html` como fallback cuando no existe `404.html`; así se abren `/entrar`, `/panel`, `/accesos`, `/slug` y el legado `/c/slug`. `_redirects` contiene una redirección 302 del enlace antiguo de la demostración al de Lino & Luz. No añadir rewrites genéricos a `/index.html`: pueden provocar una redirección canónica a `/`.

Para volver a publicar, usa una instalación de Wrangler autorizada en la cuenta correcta, con acceso a Pages:

```sh
npm run build
wrangler pages deploy dist --project-name mostrador-catalogos --branch main
```

GitHub guarda el código; un push a este repositorio **no redespliega automáticamente** este proyecto Direct Upload. Para automatizarlo conservando la URL se puede añadir GitHub Actions con Wrangler y una credencial de despliegue guardada en los secretos del repositorio. No se ha habilitado esa automatización. Otra opción es crear un proyecto distinto con integración Git nativa. En ese caso se necesitan las dos variables VITE en el entorno de compilación de Cloudflare.

Documentación oficial: [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/), [CI con Wrangler](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).

## Acceso con Google y correos aprobados

El administrador abre `/accesos` para habilitar o retirar correos. Añadir un correo no crea una cuenta, no crea una tienda y no envía mensajes. Cada persona autorizada administra únicamente sus propios negocios; autorizarla no la convierte en administradora. No se puede desactivar el propio acceso de administrador.

La aplicación verifica el correo confirmado en Supabase Auth y la lista privada en cada operación protegida. Retirar un acceso impide nuevas operaciones privadas, pero no borra ni despublica sus catálogos. Los compradores no necesitan iniciar sesión.

El botón de Google se habilita cuando Supabase anuncia `external.google=true`. El formulario temporal del administrador desaparece entonces; no debe cerrarse la sesión administrativa existente antes de probar la configuración nueva. Si el proveedor no puede consultarse, no se habilita otro método automáticamente.

La configuración del proveedor, callback y hook está en `supabase/config-notes.md`. El propietario confirmó el acceso Google real de las dos cuentas y la publicación del segundo negocio. SMTP no forma parte de este flujo. No guardar contraseñas, tokens ni el secreto OAuth de Google en el repositorio o variables VITE.

## Rutas y datos

- `/`: presentación de la plataforma.
- `/entrar`: Google para correos aprobados; transición temporal para el administrador mientras Google esté deshabilitado.
- `/recuperar`: ruta heredada que muestra el acceso; no ofrece recuperación ni cambio de contraseña.
- `/panel`: sólo una cuenta confirmada y aprobada administra sus negocios.
- `/accesos`: sólo administradores aprobados gestionan los correos autorizados.
- `/nombre-elegido`: catálogo público que se comparte por enlace; no requiere cuenta.
- `/c/enlace-anterior`: ruta heredada que resuelve el mismo negocio y adopta su dirección actual.

Cada negocio tiene sus propios productos, borrador, identidad y WhatsApp. En Mi negocio puede elegir y guardar su enlace: de 3 a 60 caracteres, letras minúsculas, números y guiones simples. Se reservan las rutas de la plataforma. El servidor comprueba autorización, propiedad y exclusividad; un historial privado conserva los enlaces previos y evita que otro negocio los ocupe. Cambiar el nombre no cambia el enlace automáticamente. Los dominios propios por negocio quedan para una implementación posterior con verificación.

El alojamiento anterior `mostrador-ferperez3d.pages.dev` conserva la aplicación de transición y lleva las visitas normales al nuevo dominio, manteniendo ruta, consulta y fragmento. Un callback OAuth pendiente se procesa en su origen para conservar el verificador PKCE. Las sesiones del navegador pertenecen a cada origen; el nuevo dominio requiere entrar con Google. No se transfieren credenciales entre dominios.

Validación del ajuste de enlaces: 58 comprobaciones locales de navegador (incluyen las 49 anteriores), con nombre inválido, enlace ocupado, fallo/reintento, campo protegido durante guardado, perfil sin guardar conservado y alias con consulta; seis pruebas de rutas/orígenes/reservas y callbacks. Pasaron también 27 comprobaciones de acceso y diez de renovación de imágenes. Las pruebas SQL sobre los dos propietarios reales usaron cambios temporales de enlace y rollback, verificado con huellas de contenido; no crearon cuentas ni negocios. Después se guardó `lino-y-luz` para la demostración y se confirmó que el alias anterior entrega las mismas doce fichas.

Límites iniciales: 10 negocios por cuenta; 100 productos por negocio; 6 fotos por producto; 200 archivos por cuenta y 2 MiB por archivo. Las fotos se preparan en el navegador y se guardan en Storage privado. Eliminar u ocultar un producto quita su referencia pública; los archivos sin referencias siguen consumiendo cupo hasta una limpieza posterior. Un enlace firmado ya emitido puede seguir válido hasta 60 segundos.

La medición final de la auditoría, tras las cargas del segundo negocio, registró aproximadamente 3.88 MB en Storage (18 archivos, incluidos dos retirados) y 12.27 MB en la base completa. Los dos negocios tienen 14 fichas visibles y aproximadamente 3.79 MB de imágenes activas; la demostración original conserva aproximadamente 3.22 MB. Son medidas de uso, no promesas de negocios admitidos; el tráfico mensual consumido no se obtuvo del contador facturable.

Detalles del contrato y las políticas: `supabase/config-notes.md`. Las funciones privilegiadas usan `search_path` vacío y validan cuenta y propietario o administrador según corresponda. La RPC pública entrega sólo datos publicados. Un aviso automático del asesor no sustituye la comprobación del comportamiento real.

## Validación y seguimiento del piloto

La compilación y las pruebas simuladas no prueban por sí mismas la configuración de Google. La puesta en marcha se contrastó con dos cuentas reales del propietario y lecturas de sus permisos. El rechazo de un alta Google no autorizada queda sin ejercicio real; la función, sus permisos y los bloqueos de acceso privado sí se revisaron. Después de cambios en Auth, repetir el regreso al panel, el aislamiento y la publicación sin sesión. Las pruebas de alta deben ser explícitamente autorizadas; no ejecutar fixtures ni enviar correos automáticamente.

El piloto puede empezar en planes gratuitos sujetos a sus límites vigentes. No se han contratado planes de pago, comprado dominios ni importado datos del prototipo local.

