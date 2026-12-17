/** Ubicación GPS (WGS84, grados decimales); precisión en metros. */
export interface Ubicacion {
  latitud: number;
  longitud: number;
  precision: number | null;
}

/** Con esta precisión (m) se deja de esperar una lectura mejor. */
const PRECISION_SUFICIENTE = 10;
/** Tiempo máximo buscando señal. */
const ESPERA_MAXIMA_MS = 20000;

/**
 * Lee el GPS del teléfono. Escucha varias lecturas durante unos segundos y se queda con la
 * más precisa (la primera suele venir de wifi/antena y es poco exacta).
 */
export function obtenerUbicacion(alActualizar?: (u: Ubicacion) => void): Promise<Ubicacion> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Este navegador no permite obtener la ubicación.'));
      return;
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      reject(new Error('La ubicación solo funciona en una conexión segura (https).'));
      return;
    }

    let mejor: Ubicacion | null = null;
    let terminado = false;

    const terminar = (error?: Error) => {
      if (terminado) return;
      terminado = true;
      navigator.geolocation.clearWatch(id);
      clearTimeout(limite);
      if (mejor) resolve(mejor);
      else reject(error ?? new Error('No se obtuvo señal GPS. Intenta al aire libre.'));
    };

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const actual: Ubicacion = {
          latitud: redondear(pos.coords.latitude, 6),
          longitud: redondear(pos.coords.longitude, 6),
          precision: Number.isFinite(pos.coords.accuracy) ? redondear(pos.coords.accuracy, 1) : null,
        };
        if (!mejor || (actual.precision ?? Infinity) < (mejor.precision ?? Infinity)) {
          mejor = actual;
          alActualizar?.(actual);
        }
        if ((mejor.precision ?? Infinity) <= PRECISION_SUFICIENTE) terminar();
      },
      (err) => {
        // Si ya hay una lectura, se usa esa; si no, se informa el error.
        terminar(new Error(mensajeErrorGps(err)));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: ESPERA_MAXIMA_MS },
    );

    const limite = setTimeout(() => terminar(), ESPERA_MAXIMA_MS);
  });
}

function mensajeErrorGps(err: GeolocationPositionError): string {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return 'Permiso de ubicación denegado. Actívalo en los ajustes del navegador (en iPhone: Ajustes › Privacidad › Localización › Safari).';
    case err.POSITION_UNAVAILABLE:
      return 'No se pudo determinar la ubicación. Revisa que el GPS esté activado.';
    case err.TIMEOUT:
      return 'El GPS tardó demasiado en responder. Intenta al aire libre.';
    default:
      return 'No se pudo obtener la ubicación.';
  }
}

function redondear(valor: number, decimales: number): number {
  const f = 10 ** decimales;
  return Math.round(valor * f) / f;
}

export function formatoCoordenadas(u: Pick<Ubicacion, 'latitud' | 'longitud'>): string {
  return `${u.latitud.toFixed(6)}, ${u.longitud.toFixed(6)}`;
}

export function urlMapa(u: Pick<Ubicacion, 'latitud' | 'longitud'>): string {
  return `https://www.google.com/maps/search/?api=1&query=${u.latitud},${u.longitud}`;
}

export type CalidadGps = 'buena' | 'media' | 'baja';

export function calidadGps(precision: number | null | undefined): CalidadGps {
  if (precision === null || precision === undefined) return 'media';
  if (precision <= 15) return 'buena';
  if (precision <= 50) return 'media';
  return 'baja';
}

/** Arma la ubicación desde los campos del API (null si no hay coordenadas). */
export function ubicacionDesde(
  latitud: number | null | undefined,
  longitud: number | null | undefined,
  precision: number | null | undefined,
): Ubicacion | null {
  if (latitud === null || latitud === undefined || longitud === null || longitud === undefined) {
    return null;
  }
  return { latitud, longitud, precision: precision ?? null };
}
