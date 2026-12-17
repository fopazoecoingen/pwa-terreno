export interface RegistroTerreno {
  id: number;
  nombreTerreno: string;
  descripcion: string;
  observacion: string;
  usuarioId: number;
  blobStorage: string;
  fechaCreacionRegistro: string;
  fechaModificacionRegistro: string;
  servicioEcoingenId?: number | null;
  servicioEmpresa?: string;
  servicioSucursal?: string;
  servicioTipoContrato?: string;
  /** Detalle de la medición de ruido (solo registros de tipo "Ruido"). */
  receptoresRuido: ReceptorRuido[];
  cantidadReceptores: number;
}

export interface RegistroTerrenoCreacion {
  nombreTerreno: string;
  descripcion: string;
  observacion: string;
  blobStorage: string;
  usuarioId: number;
  servicioEcoingenId?: number;
  /** null = no se envía el detalle de ruido (el servidor no lo toca); [] = se borra. */
  receptoresRuido?: ReceptorRuidoPayload[] | null;
}

// ------------------------------------------------------------------ Medición de ruido

/** Valor de `descripcion` (tipo de lugar) que identifica un levantamiento de ruido. */
export const DESCRIPCION_RUIDO = 'Ruido';

export type PeriodoRuido = 'DIURNO' | 'NOCTURNO';
export type TipoMedicionRuido = 'EXTERNA' | 'INTERNA' | 'RUIDO_FONDO';

export const PERIODOS_RUIDO: readonly { valor: PeriodoRuido; etiqueta: string }[] = [
  { valor: 'DIURNO', etiqueta: 'Diurno' },
  { valor: 'NOCTURNO', etiqueta: 'Nocturno' },
];

export const TIPOS_MEDICION_RUIDO: readonly {
  valor: TipoMedicionRuido;
  etiqueta: string;
  archivos: number | null;
}[] = [
  { valor: 'EXTERNA', etiqueta: 'Externa (3 archivos)', archivos: 3 },
  { valor: 'INTERNA', etiqueta: 'Interna (9 archivos)', archivos: 9 },
  { valor: 'RUIDO_FONDO', etiqueta: 'Ruido de fondo', archivos: null },
];

export function esRuido(descripcion: string | null | undefined): boolean {
  return (descripcion ?? '').trim().toLowerCase() === DESCRIPCION_RUIDO.toLowerCase();
}

export function archivosEsperadosRuido(tipo: string | null | undefined): number | null {
  return TIPOS_MEDICION_RUIDO.find((t) => t.valor === tipo)?.archivos ?? null;
}

export function etiquetaPeriodoRuido(valor: string | null | undefined): string {
  return PERIODOS_RUIDO.find((p) => p.valor === valor)?.etiqueta ?? (valor || '—');
}

export function etiquetaTipoRuido(valor: string | null | undefined): string {
  const t = TIPOS_MEDICION_RUIDO.find((x) => x.valor === valor);
  if (!t) return valor || '—';
  return t.valor === 'RUIDO_FONDO' ? t.etiqueta : t.etiqueta.replace(/\s*\(.*\)$/, '');
}

export interface ArchivoRuido {
  id: number;
  numeroArchivo: string;
  resultadoDb: number | null;
  observacion: string;
  tieneAdjunto: boolean;
  nombreArchivoOriginal: string;
  tamanoBytes: number | null;
}

export interface ReceptorRuido {
  id: number;
  receptor: string;
  periodo: string;
  tipoMedicion: string;
  /** "HH:mm" */
  horaInicio: string;
  horaFin: string;
  temperatura: number | null;
  velocidadViento: number | null;
  humedad: number | null;
  condicionClimatica: string;
  observacion: string;
  latitud: number | null;
  longitud: number | null;
  precisionGps: number | null;
  archivos: ArchivoRuido[];
}

export interface ReceptorRuidoPayload {
  receptor: string;
  periodo: string;
  tipoMedicion: string;
  horaInicio: string | null;
  horaFin: string | null;
  temperatura: number | null;
  velocidadViento: number | null;
  humedad: number | null;
  condicionClimatica: string;
  observacion: string;
  latitud: number | null;
  longitud: number | null;
  precisionGps: number | null;
  archivos: { numeroArchivo: string; resultadoDb: number | null; observacion: string }[];
}

function texto(o: Record<string, unknown>, campo: string): string {
  const pascal = campo.charAt(0).toUpperCase() + campo.slice(1);
  const v = o[campo] ?? o[pascal];
  return v === null || v === undefined ? '' : String(v).trim();
}

function numeroONull(o: Record<string, unknown>, campo: string): number | null {
  const pascal = campo.charAt(0).toUpperCase() + campo.slice(1);
  const v = o[campo] ?? o[pascal];
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function lista(o: Record<string, unknown>, campo: string): unknown[] {
  const pascal = campo.charAt(0).toUpperCase() + campo.slice(1);
  const v = o[campo] ?? o[pascal];
  return Array.isArray(v) ? v : [];
}

export function mapArchivoRuido(raw: unknown): ArchivoRuido {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    id: Number(o['id'] ?? o['Id']) || 0,
    numeroArchivo: texto(o, 'numeroArchivo'),
    resultadoDb: numeroONull(o, 'resultadoDb'),
    observacion: texto(o, 'observacion'),
    tieneAdjunto: Boolean(o['tieneAdjunto'] ?? o['TieneAdjunto']),
    nombreArchivoOriginal: texto(o, 'nombreArchivoOriginal'),
    tamanoBytes: numeroONull(o, 'tamanoBytes'),
  };
}

export function mapReceptorRuido(raw: unknown): ReceptorRuido {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    id: Number(o['id'] ?? o['Id']) || 0,
    receptor: texto(o, 'receptor'),
    periodo: texto(o, 'periodo'),
    tipoMedicion: texto(o, 'tipoMedicion'),
    horaInicio: texto(o, 'horaInicio'),
    horaFin: texto(o, 'horaFin'),
    temperatura: numeroONull(o, 'temperatura'),
    velocidadViento: numeroONull(o, 'velocidadViento'),
    humedad: numeroONull(o, 'humedad'),
    condicionClimatica: texto(o, 'condicionClimatica'),
    observacion: texto(o, 'observacion'),
    latitud: numeroONull(o, 'latitud'),
    longitud: numeroONull(o, 'longitud'),
    precisionGps: numeroONull(o, 'precisionGps'),
    archivos: lista(o, 'archivos').map(mapArchivoRuido),
  };
}

export interface ServicioTerreno {
  id: number;
  anyo: number;
  empresa: string;
  sucursal: string;
  tipoContrato: string;
  estadoServicio: string;
  encargado: string;
  rolUsuario: string;
  levantamientos: number;
  fechaPlazo?: string | null;
}

export interface ImagenTerreno {
  nombre: string;
  ruta: string;
  uri?: string;
  contentType?: string;
}

export function etiquetaServicio(s: Pick<ServicioTerreno, 'id' | 'empresa' | 'sucursal'>): string {
  const partes = [s.empresa, s.sucursal].map((x) => (x ?? '').trim()).filter(Boolean);
  return partes.length ? partes.join(' · ') : `Servicio #${s.id}`;
}

export function mapRegistro(raw: unknown): RegistroTerreno {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    id: Number(o['id'] ?? o['Id']) || 0,
    nombreTerreno: String(o['nombreTerreno'] ?? o['NombreTerreno'] ?? '').trim(),
    descripcion: String(o['descripcion'] ?? o['Descripcion'] ?? '').trim(),
    observacion: String(o['observacion'] ?? o['Observacion'] ?? '').trim(),
    usuarioId: Number(o['usuarioId'] ?? o['UsuarioId']) || 0,
    blobStorage: String(o['blobStorage'] ?? o['BlobStorage'] ?? '').trim(),
    fechaCreacionRegistro: String(
      o['fechaCreacionRegistro'] ?? o['FechaCreacionRegistro'] ?? '',
    ),
    fechaModificacionRegistro: String(
      o['fechaModificacionRegistro'] ?? o['FechaModificacionRegistro'] ?? '',
    ),
    servicioEcoingenId: (() => {
      const v = Number(o['servicioEcoingenId'] ?? o['ServicioEcoingenId']);
      return v > 0 ? v : null;
    })(),
    servicioEmpresa: String(o['servicioEmpresa'] ?? o['ServicioEmpresa'] ?? '').trim(),
    servicioSucursal: String(o['servicioSucursal'] ?? o['ServicioSucursal'] ?? '').trim(),
    servicioTipoContrato: String(
      o['servicioTipoContrato'] ?? o['ServicioTipoContrato'] ?? '',
    ).trim(),
    receptoresRuido: lista(o, 'receptoresRuido').map(mapReceptorRuido),
    cantidadReceptores: Number(o['cantidadReceptores'] ?? o['CantidadReceptores']) || 0,
  };
}

export function mapServicio(raw: unknown): ServicioTerreno {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    id: Number(o['id'] ?? o['Id']) || 0,
    anyo: Number(o['anyo'] ?? o['Anyo']) || 0,
    empresa: String(o['empresa'] ?? o['Empresa'] ?? '').trim(),
    sucursal: String(o['sucursal'] ?? o['Sucursal'] ?? '').trim(),
    tipoContrato: String(o['tipoContrato'] ?? o['TipoContrato'] ?? '').trim(),
    estadoServicio: String(o['estadoServicio'] ?? o['EstadoServicio'] ?? '').trim(),
    encargado: String(o['encargado'] ?? o['Encargado'] ?? '').trim(),
    rolUsuario: String(o['rolUsuario'] ?? o['RolUsuario'] ?? '').trim(),
    levantamientos: Number(o['levantamientos'] ?? o['Levantamientos']) || 0,
    fechaPlazo: (o['fechaPlazo'] ?? o['FechaPlazo'] ?? null) as string | null,
  };
}

export function mapImagen(raw: unknown): ImagenTerreno {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    nombre: String(o['nombre'] ?? o['Nombre'] ?? o['name'] ?? o['Name'] ?? '').trim(),
    ruta: String(o['ruta'] ?? o['Ruta'] ?? o['path'] ?? o['Path'] ?? '').trim(),
    uri: String(o['uri'] ?? o['Uri'] ?? o['url'] ?? o['Url'] ?? '').trim() || undefined,
    contentType: String(o['contentType'] ?? o['ContentType'] ?? '').trim() || undefined,
  };
}
