import { Injectable } from '@angular/core';
import type {
  AdjuntoRuidoLocal,
  FotoLocal,
  ReceptorRuidoLocal,
  RegistroLocal,
} from '../models/offline-registro.model';
import type { RegistroTerreno, ServicioTerreno } from '../models/terreno.model';

const DB_NAME = 'ecoingen_terreno_pwa';
// v2: store de archivos del sonómetro (medición de ruido).
const DB_VERSION = 2;
const STORE_REGISTROS = 'registros';
const STORE_FOTOS = 'fotos';
const STORE_CACHE = 'cache';
const STORE_ADJUNTOS_RUIDO = 'ruido_adjuntos';

@Injectable({ providedIn: 'root' })
export class OfflineStoreService {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_REGISTROS)) {
            const store = db.createObjectStore(STORE_REGISTROS, { keyPath: 'localId' });
            store.createIndex('usuarioId', 'usuarioId', { unique: false });
            store.createIndex('estadoSync', 'estadoSync', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_FOTOS)) {
            const store = db.createObjectStore(STORE_FOTOS, { keyPath: 'id' });
            store.createIndex('registroLocalId', 'registroLocalId', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_CACHE)) {
            db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_ADJUNTOS_RUIDO)) {
            const store = db.createObjectStore(STORE_ADJUNTOS_RUIDO, { keyPath: 'archivoClave' });
            store.createIndex('registroLocalId', 'registroLocalId', { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          // Otra pestaña con una versión nueva de la app pide actualizar el esquema: soltar la conexión.
          db.onversionchange = () => {
            db.close();
            this.dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => reject(req.error ?? new Error('No se pudo abrir IndexedDB'));
      });
    }
    return this.dbPromise;
  }

  nuevoLocalId(): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    return `local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  async guardarRegistro(registro: RegistroLocal): Promise<void> {
    const db = await this.db();
    await this.put(db, STORE_REGISTROS, registro);
  }

  async obtenerRegistro(localId: string): Promise<RegistroLocal | null> {
    const db = await this.db();
    return (await this.get<RegistroLocal>(db, STORE_REGISTROS, localId)) ?? null;
  }

  async obtenerPorServerId(serverId: number, usuarioId: number): Promise<RegistroLocal | null> {
    if (!serverId) return null;
    const lista = await this.listarRegistrosUsuario(usuarioId);
    return lista.find((r) => r.serverId === serverId) ?? null;
  }

  /**
   * Igual que Flutter `prepararEdicion`: asegura una copia local editable
   * (borrador/error o espejo de un registro ya enviado).
   */
  async prepararEdicionDesdeServidor(params: {
    serverId: number;
    usuarioId: number;
    nombreTerreno: string;
    descripcion: string;
    observacion: string;
    blobStorage: string;
    servicioId?: number | null;
    servicioEtiqueta?: string;
    fechaCreacion?: string;
    /** Detalle de ruido tal como está en el servidor. */
    receptoresRuido?: ReceptorRuidoLocal[];
  }): Promise<string> {
    const existente = await this.obtenerPorServerId(params.serverId, params.usuarioId);
    if (existente) {
      // Copia ya sincronizada: refrescar ruido con lo último del servidor.
      // (Si tiene cambios sin enviar —borrador/pendiente/error— se respetan.)
      if (existente.estadoSync === 'sincronizado') {
        await this.guardarRegistro({
          ...existente,
          receptoresRuido: params.receptoresRuido ?? existente.receptoresRuido,
        });
      }
      return existente.localId;
    }

    const ahora = new Date().toISOString();
    const localId = this.nuevoLocalId();
    const registro: RegistroLocal = {
      localId,
      usuarioId: params.usuarioId,
      nombreTerreno: params.nombreTerreno,
      descripcion: params.descripcion,
      observacion: params.observacion,
      blobStorage: params.blobStorage,
      servicioId: params.servicioId ?? null,
      servicioEtiqueta: params.servicioEtiqueta ?? '',
      estadoSync: 'sincronizado',
      serverId: params.serverId,
      ultimoError: null,
      fotosEsperadas: 0,
      rutasAEliminar: [],
      receptoresRuido: params.receptoresRuido,
      fechaCreacion: params.fechaCreacion || ahora,
      fechaModificacion: ahora,
    };
    await this.guardarRegistro(registro);
    return localId;
  }

  async listarRegistrosUsuario(usuarioId: number): Promise<RegistroLocal[]> {
    const db = await this.db();
    const todos = await this.getAll<RegistroLocal>(db, STORE_REGISTROS);
    return todos
      .filter((r) => r.usuarioId === usuarioId)
      .sort((a, b) => b.fechaModificacion.localeCompare(a.fechaModificacion));
  }

  async listarPendientes(usuarioId: number): Promise<RegistroLocal[]> {
    const lista = await this.listarRegistrosUsuario(usuarioId);
    return lista.filter((r) => r.estadoSync === 'pendiente' || r.estadoSync === 'error');
  }

  async contarBorradores(usuarioId: number): Promise<number> {
    const lista = await this.listarRegistrosUsuario(usuarioId);
    return lista.filter((r) => r.estadoSync === 'borrador').length;
  }

  async contarPendientes(usuarioId: number): Promise<number> {
    return (await this.listarPendientes(usuarioId)).length;
  }

  async eliminarRegistro(localId: string): Promise<void> {
    const db = await this.db();
    const fotos = await this.listarFotos(localId);
    await Promise.all(fotos.map((f) => this.deleteKey(db, STORE_FOTOS, f.id)));
    const adjuntos = await this.listarAdjuntosRuido(localId);
    await Promise.all(adjuntos.map((a) => this.deleteKey(db, STORE_ADJUNTOS_RUIDO, a.archivoClave)));
    await this.deleteKey(db, STORE_REGISTROS, localId);
  }

  // ---------------------------------------------------------------- Archivos del sonómetro

  async listarAdjuntosRuido(registroLocalId: string): Promise<AdjuntoRuidoLocal[]> {
    const db = await this.db();
    const todos = await this.getAll<AdjuntoRuidoLocal>(db, STORE_ADJUNTOS_RUIDO);
    return todos.filter((a) => a.registroLocalId === registroLocalId);
  }

  /**
   * Deja en IndexedDB exactamente los archivos indicados para el registro
   * (los que ya no estén en la lista se borran).
   */
  async reemplazarAdjuntosRuido(
    registroLocalId: string,
    adjuntos: Omit<AdjuntoRuidoLocal, 'registroLocalId'>[],
  ): Promise<void> {
    const db = await this.db();
    const nuevas = new Set(adjuntos.map((a) => a.archivoClave));
    const previos = await this.listarAdjuntosRuido(registroLocalId);
    await Promise.all(
      previos
        .filter((p) => !nuevas.has(p.archivoClave))
        .map((p) => this.deleteKey(db, STORE_ADJUNTOS_RUIDO, p.archivoClave)),
    );
    for (const a of adjuntos) {
      await this.put(db, STORE_ADJUNTOS_RUIDO, {
        ...a,
        registroLocalId,
      } satisfies AdjuntoRuidoLocal);
    }
  }

  async eliminarAdjuntoRuido(archivoClave: string): Promise<void> {
    const db = await this.db();
    await this.deleteKey(db, STORE_ADJUNTOS_RUIDO, archivoClave);
  }

  async reemplazarFotos(registroLocalId: string, fotos: Omit<FotoLocal, 'id' | 'registroLocalId'>[]): Promise<void> {
    const db = await this.db();
    const previas = await this.listarFotos(registroLocalId);
    await Promise.all(previas.map((f) => this.deleteKey(db, STORE_FOTOS, f.id)));
    for (let i = 0; i < fotos.length; i++) {
      const foto = fotos[i];
      await this.put(db, STORE_FOTOS, {
        id: this.nuevoLocalId(),
        registroLocalId,
        nombre: foto.nombre,
        mimeType: foto.mimeType,
        blob: foto.blob,
        orden: i,
      } satisfies FotoLocal);
    }
  }

  async listarFotos(registroLocalId: string): Promise<FotoLocal[]> {
    const db = await this.db();
    const todas = await this.getAll<FotoLocal>(db, STORE_FOTOS);
    return todas
      .filter((f) => f.registroLocalId === registroLocalId)
      .sort((a, b) => a.orden - b.orden);
  }

  async cachearServicios(usuarioId: number, servicios: ServicioTerreno[]): Promise<void> {
    const db = await this.db();
    await this.put(db, STORE_CACHE, {
      key: `servicios_${usuarioId}`,
      data: servicios,
      guardadoEn: new Date().toISOString(),
    });
  }

  async leerServiciosCache(usuarioId: number): Promise<ServicioTerreno[]> {
    const db = await this.db();
    const row = await this.get<{ data: ServicioTerreno[] }>(db, STORE_CACHE, `servicios_${usuarioId}`);
    return row?.data ?? [];
  }

  async cachearRegistrosServidor(usuarioId: number, registros: RegistroTerreno[]): Promise<void> {
    const db = await this.db();
    await this.put(db, STORE_CACHE, {
      key: `registros_server_${usuarioId}`,
      data: registros,
      guardadoEn: new Date().toISOString(),
    });
  }

  async leerRegistrosServidorCache(usuarioId: number): Promise<RegistroTerreno[]> {
    const db = await this.db();
    const row = await this.get<{ data: RegistroTerreno[] }>(
      db,
      STORE_CACHE,
      `registros_server_${usuarioId}`,
    );
    return row?.data ?? [];
  }

  private put(db: IDBDatabase, store: string, value: unknown): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  private get<T>(db: IDBDatabase, store: string, key: IDBValidKey): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  }

  private getAll<T>(db: IDBDatabase, store: string): Promise<T[]> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  }

  private deleteKey(db: IDBDatabase, store: string, key: IDBValidKey): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
