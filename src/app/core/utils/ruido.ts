import type { ArchivoRuidoLocal, ReceptorRuidoLocal } from '../models/offline-registro.model';
import {
  archivosEsperadosRuido,
  type ArchivoRuido,
  type ReceptorRuido,
  type ReceptorRuidoPayload,
} from '../models/terreno.model';
import { ubicacionDesde } from './ubicacion';

/** Igual que el API: los archivos se guardan en <carpeta del registro>/ruido/. */
export const MAX_BYTES_ADJUNTO_RUIDO = 100 * 1024 * 1024;
export const MAX_ARCHIVOS_POR_RECEPTOR = 30;

/** Extensiones que el API rechaza como archivo del sonómetro. */
const EXTENSIONES_BLOQUEADAS = new Set([
  '.exe', '.dll', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.js', '.jar', '.scr',
  '.sh', '.html', '.htm', '.svg', '.xhtml', '.php', '.aspx', '.hta', '.lnk',
]);

export function nuevaClave(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `k_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function nuevaFilaArchivo(): ArchivoRuidoLocal {
  return {
    clave: nuevaClave(),
    numeroArchivo: '',
    resultadoDb: null,
    observacion: '',
    tieneAdjuntoServidor: false,
    nombreAdjuntoServidor: '',
    quitarAdjunto: false,
  };
}

export function nuevoReceptor(base?: Partial<ReceptorRuidoLocal>): ReceptorRuidoLocal {
  const tipo = base?.tipoMedicion || 'EXTERNA';
  return {
    clave: nuevaClave(),
    receptor: base?.receptor ?? '',
    periodo: base?.periodo || 'DIURNO',
    tipoMedicion: tipo,
    horaInicio: base?.horaInicio ?? '',
    horaFin: base?.horaFin ?? '',
    temperatura: base?.temperatura ?? null,
    velocidadViento: base?.velocidadViento ?? null,
    humedad: base?.humedad ?? null,
    condicionClimatica: base?.condicionClimatica ?? '',
    observacion: base?.observacion ?? '',
    ubicacion: base?.ubicacion ?? null,
    archivos: Array.from({ length: archivosEsperadosRuido(tipo) ?? 1 }, nuevaFilaArchivo),
  };
}

/** Fila con datos: el API ignora las filas sin número ni resultado. */
export function archivoTieneDatos(a: Pick<ArchivoRuidoLocal, 'numeroArchivo' | 'resultadoDb'>): boolean {
  return !!(a.numeroArchivo ?? '').trim() || numeroValido(a.resultadoDb);
}

function numeroValido(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function numeroONull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function receptoresServidorALocal(receptores: ReceptorRuido[] | undefined): ReceptorRuidoLocal[] {
  return (receptores ?? []).map((r) => ({
    clave: nuevaClave(),
    receptor: r.receptor,
    periodo: r.periodo || 'DIURNO',
    tipoMedicion: r.tipoMedicion || 'EXTERNA',
    horaInicio: r.horaInicio,
    horaFin: r.horaFin,
    temperatura: r.temperatura,
    velocidadViento: r.velocidadViento,
    humedad: r.humedad,
    condicionClimatica: r.condicionClimatica,
    observacion: r.observacion,
    ubicacion: ubicacionDesde(r.latitud, r.longitud, r.precisionGps),
    archivos: r.archivos.map((a) => ({
      clave: nuevaClave(),
      numeroArchivo: a.numeroArchivo,
      resultadoDb: a.resultadoDb,
      observacion: a.observacion,
      tieneAdjuntoServidor: a.tieneAdjunto,
      nombreAdjuntoServidor: a.nombreArchivoOriginal,
      quitarAdjunto: false,
    })),
  }));
}

export function receptoresAPayload(receptores: ReceptorRuidoLocal[]): ReceptorRuidoPayload[] {
  return receptores.map((r) => ({
    receptor: (r.receptor ?? '').trim(),
    periodo: r.periodo,
    tipoMedicion: r.tipoMedicion,
    horaInicio: (r.horaInicio ?? '').trim() || null,
    horaFin: (r.horaFin ?? '').trim() || null,
    temperatura: numeroONull(r.temperatura),
    velocidadViento: numeroONull(r.velocidadViento),
    humedad: numeroONull(r.humedad),
    condicionClimatica: (r.condicionClimatica ?? '').trim(),
    observacion: (r.observacion ?? '').trim(),
    latitud: r.ubicacion?.latitud ?? null,
    longitud: r.ubicacion?.longitud ?? null,
    precisionGps: r.ubicacion?.precision ?? null,
    archivos: r.archivos.filter(archivoTieneDatos).map((a) => ({
      numeroArchivo: (a.numeroArchivo ?? '').trim(),
      resultadoDb: numeroONull(a.resultadoDb),
      observacion: (a.observacion ?? '').trim(),
    })),
  }));
}

/**
 * Empareja cada fila local con la fila que devolvió el servidor tras guardar.
 * El API conserva el orden de los receptores y, dentro de cada uno, el de las filas con datos.
 */
export function emparejarArchivosServidor(
  locales: ReceptorRuidoLocal[],
  servidor: ReceptorRuido[],
): Map<string, ArchivoRuido> {
  const mapa = new Map<string, ArchivoRuido>();
  locales.forEach((rl, i) => {
    const rs = servidor[i];
    if (!rs) return;
    const filas = rl.archivos.filter(archivoTieneDatos);
    filas.forEach((al, j) => {
      const numero = (al.numeroArchivo ?? '').trim();
      const porPosicion = rs.archivos[j];
      const encontrado =
        porPosicion && porPosicion.numeroArchivo === numero
          ? porPosicion
          : rs.archivos.find((x) => x.numeroArchivo === numero);
      if (encontrado) mapa.set(al.clave, encontrado);
    });
  });
  return mapa;
}

/** Errores que impiden enviar (el API repite estas validaciones). */
export function validarReceptores(
  receptores: ReceptorRuidoLocal[],
  conAdjuntoPendiente: Set<string>,
): string[] {
  const errores: string[] = [];
  receptores.forEach((r, i) => {
    const nombre = (r.receptor ?? '').trim();
    const etiqueta = `Medición ${i + 1}${nombre ? ` (${nombre})` : ''}`;
    if (!nombre) errores.push(`${etiqueta}: indica el receptor.`);
    if (nombre.length > 50) errores.push(`${etiqueta}: el receptor admite hasta 50 caracteres.`);
    if (!r.tipoMedicion) errores.push(`${etiqueta}: indica el tipo de medición.`);
    if (r.horaInicio && r.horaFin && r.horaFin < r.horaInicio) {
      // Puede cruzar medianoche (nocturno): solo se advierte si es diurno.
      if (r.periodo === 'DIURNO') errores.push(`${etiqueta}: la hora de fin es anterior a la de inicio.`);
    }
    rango(errores, `${etiqueta}: temperatura`, r.temperatura, -30, 60);
    rango(errores, `${etiqueta}: viento`, r.velocidadViento, 0, 200);
    rango(errores, `${etiqueta}: humedad`, r.humedad, 0, 100);

    const conDatos = r.archivos.filter(archivoTieneDatos);
    if (conDatos.length > MAX_ARCHIVOS_POR_RECEPTOR) {
      errores.push(`${etiqueta}: se admiten hasta ${MAX_ARCHIVOS_POR_RECEPTOR} archivos.`);
    }
    r.archivos.forEach((a, j) => {
      const numero = (a.numeroArchivo ?? '').trim();
      const fila = `${etiqueta}, archivo ${j + 1}`;
      if (!numero && (numeroValido(a.resultadoDb) || conAdjuntoPendiente.has(a.clave))) {
        errores.push(`${fila}: indica el número de archivo del sonómetro.`);
      }
      rango(errores, `${fila}: resultado (dB)`, a.resultadoDb, 0, 200);
    });

    const numeros = conDatos.map((a) => a.numeroArchivo.trim()).filter(Boolean);
    const repetidos = [...new Set(numeros.filter((n, k) => numeros.indexOf(n) !== k))];
    if (repetidos.length) {
      errores.push(`${etiqueta}: número de archivo repetido (${repetidos.join(', ')}).`);
    }
  });
  return errores;
}

function rango(errores: string[], campo: string, valor: unknown, min: number, max: number): void {
  const n = numeroONull(valor);
  if (n === null) return;
  if (n < min || n > max) errores.push(`${campo} fuera de rango (${min} a ${max}).`);
}

export function extensionBloqueada(nombre: string): string | null {
  const m = /\.[^.]+$/.exec((nombre ?? '').toLowerCase());
  return m && EXTENSIONES_BLOQUEADAS.has(m[0]) ? m[0] : null;
}

export function tamanoLegible(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
