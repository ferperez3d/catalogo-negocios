# Catálogo para pequeños negocios

Mostrador es el nombre elegido para la web. El repositorio interno se llama `catalogo-negocios`; ese nombre no cambia la marca que ve el cliente.

Web independiente con correo y contraseña, administración desde el celular y catálogo público por negocio. Los clientes consultan productos o servicios y abren WhatsApp con el nombre, precio o solicitud de cotización del producto. No se procesa ningún pago.

## Estado

- Cliente implementado con Vite y Supabase JS; registro, acceso, recuperación de contraseña, creación de negocios, productos, borradores, fotos, identidad y catálogo público.
- Proyecto Supabase `xmigcrwsttukaqbexkct` creado en la organización elegida. La migración inicial ya está aplicada. No volver a aplicarla sobre este proyecto.
- Confirmado mediante consultas de lectura: base vacía, RLS activo, lectura anónima de tabla privada denegada y bucket privado.
- La prueba transaccional `tests/security.sql` NO se ejecutó en remoto: su confirmación fue cancelada. Incluye escrituras y borrados de fixtures y no debe usarse en producción ni ejecutarse automáticamente.
- Pasaron 32 comprobaciones de navegador con Supabase simulado, la prueba de validación de imágenes y la compilación de producción. Los datos ficticios nunca se enviaron a Supabase.
- Pendientes: publicar en Cloudflare, configurar las direcciones de Auth y un servicio de correo, y probar un ciclo real de acceso/carga/consulta en el sitio publicado. No es todavía un servicio listo para entregar a clientes.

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

Este es un sitio estático: no necesita servidor propio. Se puede conectar el repositorio a Cloudflare Pages con comando de compilación `npm run build` y salida `dist`. Configura las dos variables VITE anteriores en Cloudflare y usa Node 22 o posterior compatible. `public/_redirects` permite abrir directamente `/entrar`, `/panel`, `/recuperar` y `/c/slug`.

También se incluye `wrangler.jsonc` para publicar como Worker con Static Assets y fallback de aplicación. El nombre `catalogo-ferperez3d` es interno/provisional; la dirección exacta depende de la cuenta de Cloudflare. Para esta alternativa usa Wrangler autenticado en tu cuenta, compila y ejecuta `wrangler deploy`. No hay código Worker ni funciones de pago en este proyecto.

No se ha publicado automáticamente en ninguna cuenta de alojamiento.

Documentación oficial: [Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/), [Pages con Vite](https://developers.cloudflare.com/pages/framework-guides/deploy-a-vite3-project/).

## Acceso por correo

Cuando exista una URL pública, en Supabase → Authentication → URL Configuration:

1. Site URL: la dirección pública del sitio.
2. Redirect URLs: esa misma dirección con `/panel` y con `/recuperar`.
3. Mantener la confirmación por correo y el proveedor de correo/contraseña activos.
4. Para abrir registros a clientes, configurar un proveedor de correo SMTP. El servicio de correo predeterminado de Supabase es para pruebas, restringe destinatarios y tiene límites bajos. No se ha contratado ni conectado un proveedor de correo.

Durante pruebas locales se pueden autorizar también `http://127.0.0.1:5175/panel` y `http://127.0.0.1:5175/recuperar`. Se usa PKCE; los enlaces de confirmación deben abrirse en el mismo navegador donde comenzó el registro. No almacenar ni registrar contraseñas o tokens en archivos del proyecto.

[Redirecciones de Supabase](https://supabase.com/docs/guides/auth/redirect-urls), [correo SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

## Rutas y datos

- `/`: presentación de la plataforma.
- `/entrar`: acceso, registro y solicitud de recuperación.
- `/recuperar`: cambio de contraseña con enlace válido.
- `/panel`: sólo la cuenta conectada administra sus negocios.
- `/c/nombre-identificador`: catálogo público que se comparte por enlace; no requiere cuenta.

Cada negocio tiene sus propios productos, borrador, identidad y WhatsApp. El enlace generado permanece estable al cambiar el nombre. Este prototipo no permite editar libremente el slug ni conectar dominios por negocio. Se puede añadir posteriormente verificación de dominios y su correspondencia con negocios; no basta con comprar un dominio para activarlo automáticamente.

Límites iniciales: 10 negocios por cuenta; 100 productos por negocio; 6 fotos por producto; 200 archivos por cuenta y 2 MiB por archivo. Las fotos se preparan en el navegador y se guardan en Storage privado. Eliminar u ocultar un producto quita su referencia pública; los archivos sin referencias siguen consumiendo cupo hasta una limpieza posterior. Un enlace firmado ya emitido puede seguir válido hasta 60 segundos.

Detalles del contrato y las políticas: `supabase/config-notes.md`. Avisos esperados del asesor de Supabase: las tres RPC usan SECURITY DEFINER de forma intencional, con search_path vacío y comprobación de cuenta/propietario; la RPC pública devuelve sólo datos publicados. Esos avisos no sustituyen la prueba real del servicio.

## Validación antes de entregar a clientes

La compilación y pruebas simuladas no prueban la entrega de correo ni la configuración del dominio. En el sitio publicado se debe verificar con cuentas de prueba autorizadas: registro y confirmación, recuperación, cierre de sesión, aislamiento entre dos propietarios, subida real de fotos, apertura del catálogo en otro navegador sin sesión, cambios de visibilidad y enlace correcto a WhatsApp. No activar clientes reales antes de completar este recorrido.

El piloto puede empezar en planes gratuitos sujetos a sus límites vigentes. No se han contratado planes de pago, comprado dominios ni importado datos del prototipo local.

