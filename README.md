# Catálogo para pequeños negocios

Web publicada: [Mostrador](https://mostrador-ferperez3d.pages.dev). Acceso: [entrar a un negocio autorizado](https://mostrador-ferperez3d.pages.dev/entrar).

Mostrador es el nombre elegido para la web. El repositorio interno se llama `catalogo-negocios`; ese nombre no cambia la marca que ve el cliente.

Web independiente con acceso por Google y lista de correos aprobados, administración desde el celular y catálogo público por negocio. Los clientes consultan productos o servicios y abren WhatsApp con el nombre, precio o solicitud de cotización del producto. No se procesa ningún pago.

## Estado

- Cliente implementado con Vite y Supabase JS: acceso autorizado, negocios, productos, borradores, fotos, identidad, textos de secciones, horario semanal y catálogo público.
- Proyecto Supabase `xmigcrwsttukaqbexkct`: están aplicadas las migraciones inicial y `20261202011628_profile_and_approved_accounts.sql`. No volver a aplicarlas sobre este proyecto. El dueño actual quedó autorizado y registrado como administrador.
- Las comprobaciones reales de lectura y denegación confirmaron RLS, bucket privado y permisos de la lista de acceso. No crearon cuentas, fixtures ni enviaron correos.
- La prueba transaccional `tests/security.sql` NO se ejecutó en remoto: su confirmación fue cancelada. Incluye escrituras y borrados de fixtures y no debe usarse en producción ni ejecutarse automáticamente.
- Pasaron 32 comprobaciones del catálogo con Supabase simulado, 27 de acceso/administración, 37 de identidad y 2 de imágenes, además de la compilación. Esas pruebas no prueban un inicio de sesión real con Google. La versión publicada pasó además 33 comprobaciones generales de lectura y 108 de la tienda renovada: doce productos, imágenes, precios, WhatsApp sin referencia interna, regreso al catálogo, horarios, títulos y móvil/escritorio. No se enviaron mensajes ni se modificaron cuentas durante esas revisiones.
- Publicado en Cloudflare Pages como `mostrador-ferperez3d`. El usuario confirmó haber guardado las direcciones de Auth indicadas abajo.
- La tienda de demostración [Lino & Luz](https://mostrador-ferperez3d.pages.dev/c/lino-y-luz-9c35d0c2728a) tiene identidad completa, logo, portada y 12 productos con fotos generadas con IA. Las redes apuntan a páginas oficiales de cada plataforma; no se inventaron perfiles de la marca. La ficha y el avatar anteriores no admiten nuevas firmas públicas de lectura.
- **Pendiente manual:** configurar Google y activar el hook que impide altas de correos no autorizados. Google sigue anunciado como deshabilitado (`external.google=false`). Mientras tanto existe un acceso temporal por contraseña exclusivamente para el administrador actual. No hay formularios de registro ni de recuperación de contraseña.

## Desarrollo

Requiere Node 22.12+ o una versión compatible con Vite 8.4.0.

```sh
npm ci
# Copiar .env.example a .env.local y completar los dos valores públicos.
npm run dev
npm run build
npm run preview
```

Variables de compilación: `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. Se obtienen en Supabase, Project Settings → API. Usa una clave **publishable**, nunca `service_role` ni la contraseña de la base. Las variables VITE quedan visibles en el navegador por diseño; RLS y las funciones de la base son la barrera de autorización.

La conexión del proyecto seleccionado está guardada sólo en `.env.local`, excluido de Git. El ZIP de publicación ya contiene la configuración pública compilada. La carpeta de código no incluye credenciales administrativas.

## Publicación en Cloudflare

El proyecto actual usa Cloudflare Pages con **Direct Upload**, con la carpeta `dist` compilada localmente. `wrangler.jsonc` configura el nombre y esa carpeta. Pages sirve `index.html` como fallback cuando no existe `404.html`; así se abren `/entrar`, `/panel`, `/accesos` y `/c/slug`. `_redirects` contiene una redirección 302 del enlace antiguo de la demostración al de Lino & Luz. No añadir rewrites genéricos a `/index.html`: pueden provocar una redirección canónica a `/`.

Para volver a publicar, usa una instalación de Wrangler autorizada en la cuenta correcta, con acceso a Pages:

```sh
npm run build
wrangler pages deploy dist --project-name mostrador-ferperez3d --branch main
```

GitHub guarda el código; un push a este repositorio **no redespliega automáticamente** este proyecto Direct Upload. Para automatizarlo conservando la URL se puede añadir GitHub Actions con Wrangler y una credencial de despliegue guardada en los secretos del repositorio. No se ha habilitado esa automatización. Otra opción es crear un proyecto distinto con integración Git nativa. En ese caso se necesitan las dos variables VITE en el entorno de compilación de Cloudflare.

Documentación oficial: [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/), [CI con Wrangler](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).

## Acceso con Google y correos aprobados

El administrador abre `/accesos` para habilitar o retirar correos. Añadir un correo no crea una cuenta, no crea una tienda y no envía mensajes. Cada persona autorizada administra únicamente sus propios negocios; autorizarla no la convierte en administradora. No se puede desactivar el propio acceso de administrador.

La aplicación verifica el correo confirmado en Supabase Auth y la lista privada en cada operación protegida. Retirar un acceso impide nuevas operaciones privadas, pero no borra ni despublica sus catálogos. Los compradores no necesitan iniciar sesión.

El botón de Google se habilita cuando Supabase anuncia `external.google=true`. El formulario temporal del administrador desaparece entonces; no debe cerrarse la sesión administrativa existente antes de probar la configuración nueva. Si el proveedor no puede consultarse, no se habilita otro método automáticamente.

La configuración manual del proveedor, callback y hook está en `supabase/config-notes.md`. No se ha verificado todavía el recorrido real de Google. SMTP no forma parte de este flujo; cualquier envío futuro de correo requiere configuración y pruebas aparte. No guardar contraseñas, tokens ni el secreto OAuth de Google en el repositorio o variables VITE.

## Rutas y datos

- `/`: presentación de la plataforma.
- `/entrar`: Google para correos aprobados; transición temporal para el administrador mientras Google esté deshabilitado.
- `/recuperar`: ruta heredada que muestra el acceso; no ofrece recuperación ni cambio de contraseña.
- `/panel`: sólo una cuenta confirmada y aprobada administra sus negocios.
- `/accesos`: sólo administradores aprobados gestionan los correos autorizados.
- `/c/nombre-identificador`: catálogo público que se comparte por enlace; no requiere cuenta.

Cada negocio tiene sus propios productos, borrador, identidad y WhatsApp. El enlace generado permanece estable al cambiar el nombre. Este prototipo no permite editar libremente el slug ni conectar dominios por negocio. Se puede añadir posteriormente verificación de dominios y su correspondencia con negocios; no basta con comprar un dominio para activarlo automáticamente.

Límites iniciales: 10 negocios por cuenta; 100 productos por negocio; 6 fotos por producto; 200 archivos por cuenta y 2 MiB por archivo. Las fotos se preparan en el navegador y se guardan en Storage privado. Eliminar u ocultar un producto quita su referencia pública; los archivos sin referencias siguen consumiendo cupo hasta una limpieza posterior. Un enlace firmado ya emitido puede seguir válido hasta 60 segundos.

La última medición registró aproximadamente 3.31 MB en Storage (16 archivos, incluidos dos retirados) y 12.17 MB en la base completa. Las imágenes activas de la demostración suman aproximadamente 3.22 MB. Son medidas de uso, no capacidades contratadas ni promesas de cuántos negocios admite un plan.

Detalles del contrato y las políticas: `supabase/config-notes.md`. Las funciones privilegiadas usan `search_path` vacío y validan cuenta y propietario o administrador según corresponda. La RPC pública entrega sólo datos publicados. Un aviso automático del asesor no sustituye la comprobación del comportamiento real.

## Validación antes de entregar a clientes

La compilación y las pruebas simuladas no prueban la configuración de Google. Después de activar el proveedor y el hook, verificar con correos autorizados: selección de cuenta Google, callback, rechazo de un correo no aprobado, `/accesos` sólo para administradores, cierre de sesión, aislamiento entre dos propietarios, fotos reales, catálogo sin sesión, visibilidad y WhatsApp. Las pruebas de alta deben ser explícitamente autorizadas; no ejecutar fixtures ni enviar correos automáticamente.

El piloto puede empezar en planes gratuitos sujetos a sus límites vigentes. No se han contratado planes de pago, comprado dominios ni importado datos del prototipo local.

