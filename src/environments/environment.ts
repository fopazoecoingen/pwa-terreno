/**
 * Desarrollo local (`npm start` / `ng serve`) contra la API local.
 * Las llamadas van a `/api/...` y el proxy (proxy.conf.json) las reenvía a https://localhost:5001,
 * así no hay problemas de CORS. Levanta antes la API con `dotnet run` (perfil https).
 *
 * Para probar contra QA o producción usa `ng serve -c qa` o `ng serve -c production`.
 */
export const environment = {
  production: false,
  apiBaseUrl: '',
  apiUrl: '/api/',
  appName: 'Ecoingen Terreno',
  version: '1.0.0',
  blobCuenta: 'ecoingenblobproduccion',
  terrenoBlobContenedor: 'imagenes-terreno',
};
