import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, from, map } from 'rxjs';
import { API } from '../config/api.config';
import { SessionService } from './session.service';
import {
  ArchivoRuido,
  ImagenTerreno,
  RegistroTerreno,
  RegistroTerrenoCreacion,
  ServicioTerreno,
  mapArchivoRuido,
  mapImagen,
  mapRegistro,
  mapServicio,
} from '../models/terreno.model';
import { blobAFile, normalizarNombreFoto } from '../utils/foto-blob';

@Injectable({ providedIn: 'root' })
export class TerrenoApiService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);

  listarRegistros(): Observable<RegistroTerreno[]> {
    return this.http.get<unknown>(API.registroListar()).pipe(
      map((raw) => {
        const lista = Array.isArray(raw)
          ? raw
          : (((raw as Record<string, unknown>)?.['data'] ??
              (raw as Record<string, unknown>)?.['items'] ??
              (raw as Record<string, unknown>)?.['registros'] ??
              []) as unknown[]);
        return (Array.isArray(lista) ? lista : []).map(mapRegistro);
      }),
    );
  }

  obtener(id: number): Observable<RegistroTerreno> {
    return this.http.get<unknown>(API.registroObtener(id)).pipe(map(mapRegistro));
  }

  crear(payload: RegistroTerrenoCreacion): Observable<number> {
    return this.http.post<unknown>(API.registroCrear(), payload).pipe(
      map((raw) => {
        if (typeof raw === 'number') return raw;
        if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) return Number(raw.trim());
        const o = (raw ?? {}) as Record<string, unknown>;
        const nested = (o['data'] ?? o['result'] ?? null) as Record<string, unknown> | number | null;
        const id = Number(
          o['id'] ??
            o['Id'] ??
            (typeof nested === 'number' ? nested : nested?.['id'] ?? nested?.['Id']) ??
            0,
        );
        if (!id) throw new Error('El servidor no devolvió el Id del registro.');
        return id;
      }),
    );
  }

  actualizar(payload: RegistroTerrenoCreacion & { id: number }): Observable<void> {
    return this.http.put<unknown>(API.registroActualizar(), payload).pipe(map(() => undefined));
  }

  eliminarImagen(serverId: number, ruta: string): Observable<void> {
    return this.http
      .delete<unknown>(API.registroEliminarImagen(serverId, ruta))
      .pipe(map(() => undefined));
  }

  listarServicios(): Observable<ServicioTerreno[]> {
    return this.http
      .get<unknown>(API.registroServicios())
      .pipe(map((raw) => (Array.isArray(raw) ? raw : []).map(mapServicio)));
  }

  listarImagenes(subcarpeta: string): Observable<ImagenTerreno[]> {
    return this.http
      .get<unknown>(API.listarImagenesTerreno(subcarpeta))
      .pipe(map((raw) => (Array.isArray(raw) ? raw : []).map(mapImagen)));
  }

  descargarImagen(ruta: string): Observable<Blob> {
    return this.http.get(API.descargarImagenTerreno(ruta), { responseType: 'blob' });
  }

  /**
   * Subida vía fetch (no HttpClient): en iOS/Safari el multipart con Blobs de IndexedDB
   * a menudo llega vacío al API ("No se recibió ningún archivo").
   */
  subirImagen(blob: Blob, subcarpeta: string, nombreArchivo?: string): Observable<string> {
    return from(this.subirImagenFetch(blob, subcarpeta, nombreArchivo));
  }

  private async subirImagenFetch(
    blob: Blob,
    subcarpeta: string,
    nombreArchivo?: string,
  ): Promise<string> {
    const file = await blobAFile(blob, nombreArchivo || 'foto.jpg', blob.type);
    if (!file.size) {
      throw new Error('La foto quedó vacía al preparar el envío. Vuelve a seleccionarla.');
    }

    const raw = await this.postMultipart(
      API.uploadImagenTerreno(subcarpeta),
      file,
      file.name || normalizarNombreFoto(nombreArchivo, file.type),
      'Error al subir imagen',
    );

    const o = (raw ?? {}) as Record<string, unknown>;
    return String(
      o['uri'] ??
        o['Uri'] ??
        o['url'] ??
        o['Url'] ??
        o['blobUri'] ??
        o['BlobUri'] ??
        (o['blob'] as Record<string, unknown> | undefined)?.['uri'] ??
        (o['Blob'] as Record<string, unknown> | undefined)?.['Uri'] ??
        '',
    ).trim();
  }

  /**
   * Sube (o reemplaza) el archivo del sonómetro de una fila de medición de ruido.
   * `idArchivo` es el Id que devolvió el servidor en el último guardado (cambia en cada guardado).
   */
  async subirAdjuntoRuido(
    idRegistro: number,
    idArchivo: number,
    blob: Blob,
    nombreArchivo: string,
  ): Promise<ArchivoRuido> {
    const buffer = await blob.arrayBuffer();
    if (!buffer.byteLength) {
      throw new Error(`El archivo «${nombreArchivo}» está vacío en el teléfono. Vuelve a adjuntarlo.`);
    }
    const tipo = blob.type || 'application/octet-stream';
    const fresco = new Blob([buffer], { type: tipo });
    let file: File;
    try {
      file = new File([fresco], nombreArchivo, { type: tipo, lastModified: Date.now() });
    } catch {
      file = Object.assign(fresco, { name: nombreArchivo, lastModified: Date.now() }) as File;
    }
    const raw = await this.postMultipart(
      API.adjuntoRuido(idRegistro, idArchivo),
      file,
      nombreArchivo,
      'Error al subir el archivo del sonómetro',
    );
    return mapArchivoRuido(raw);
  }

  descargarAdjuntoRuido(idRegistro: number, idArchivo: number): Observable<Blob> {
    return this.http.get(API.adjuntoRuido(idRegistro, idArchivo), { responseType: 'blob' });
  }

  eliminarAdjuntoRuido(idRegistro: number, idArchivo: number): Observable<void> {
    return this.http
      .delete<unknown>(API.adjuntoRuido(idRegistro, idArchivo))
      .pipe(map(() => undefined));
  }

  /** POST multipart con fetch (ver nota de iOS en subirImagen). Devuelve el JSON de respuesta. */
  private async postMultipart(
    url: string,
    file: Blob,
    nombre: string,
    errorBase: string,
  ): Promise<unknown> {
    const form = new FormData();
    form.append('file', file, nombre);

    const token = this.session.token().replace(/^Bearer\s+/i, '').trim();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    // No setear Content-Type: el browser pone multipart boundary.

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: form,
      credentials: 'omit',
    });

    const text = await res.text();
    let raw: unknown = null;
    if (text) {
      try {
        raw = JSON.parse(text);
      } catch {
        raw = text;
      }
    }

    if (!res.ok) {
      const msg =
        typeof raw === 'string'
          ? raw
          : String(
              (raw as Record<string, unknown>)?.['message'] ??
                (raw as Record<string, unknown>)?.['Message'] ??
                (raw as Record<string, unknown>)?.['status'] ??
                text ??
                res.statusText,
            );
      throw Object.assign(new Error(msg || `${errorBase} (HTTP ${res.status})`), {
        status: res.status,
        error: raw,
      });
    }

    return raw;
  }

  descargarInforme(id: number): Observable<Blob> {
    return this.http.get(API.registroInforme(id), { responseType: 'blob' });
  }
}
