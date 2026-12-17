import type { Ubicacion } from '../utils/ubicacion';

export type EstadoSyncLocal = 'borrador' | 'pendiente' | 'sincronizado' | 'error';

export interface RegistroLocal {
  localId: string;
  usuarioId: number;
  nombreTerreno: string;
  descripcion: string;
  observacion: string;
  blobStorage: string;
  servicioId: number | null;
  servicioEtiqueta: string;
  estadoSync: EstadoSyncLocal;
  serverId: number | null;
  ultimoError: string | null;
  fotosEsperadas: number;
  /** Rutas Blob a borrar en el próximo sync (fotos ya enviadas quitadas en edición). */
  rutasAEliminar?: string[];
  /**
   * Detalle de la medición de ruido. `undefined` = no se cargó del servidor (registro antiguo
   * o editado sin red): al sincronizar no se envía y el servidor conserva lo que tenga.
   */
  receptoresRuido?: ReceptorRuidoLocal[];
  fechaCreacion: string;
  fechaModificacion: string;
}

/** Fila de archivo del sonómetro tal como se edita en el teléfono. */
export interface ArchivoRuidoLocal {
  /** Id local estable: enlaza la fila con su archivo pendiente en IndexedDB. */
  clave: string;
  numeroArchivo: string;
  resultadoDb: number | null;
  observacion: string;
  /** El servidor ya tiene un archivo del sonómetro para esta fila. */
  tieneAdjuntoServidor: boolean;
  nombreAdjuntoServidor: string;
  /** Quitar del servidor el archivo adjunto en el próximo sync. */
  quitarAdjunto: boolean;
}

export interface ReceptorRuidoLocal {
  clave: string;
  receptor: string;
  periodo: string;
  tipoMedicion: string;
  horaInicio: string;
  horaFin: string;
  temperatura: number | null;
  velocidadViento: number | null;
  humedad: number | null;
  condicionClimatica: string;
  observacion: string;
  /** Ubicación GPS del receptor. */
  ubicacion: Ubicacion | null;
  archivos: ArchivoRuidoLocal[];
}

/** Archivo del sonómetro pendiente de subir (se guarda en IndexedDB hasta sincronizar). */
export interface AdjuntoRuidoLocal {
  /** = ArchivoRuidoLocal.clave */
  archivoClave: string;
  registroLocalId: string;
  nombre: string;
  mimeType: string;
  blob: Blob;
}

export interface FotoLocal {
  id: string;
  registroLocalId: string;
  nombre: string;
  mimeType: string;
  blob: Blob;
  orden: number;
}

export interface SyncResultado {
  sincronizados: number;
  conError: number;
  sinConexion?: boolean;
  sinSesion?: boolean;
  omitido?: boolean;
}
