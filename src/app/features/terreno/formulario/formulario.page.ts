import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { TIPOS_LUGAR } from '../../../core/config/api.config';
import { SessionService } from '../../../core/services/session.service';
import { TerrenoApiService } from '../../../core/services/terreno-api.service';
import { OfflineStoreService } from '../../../core/services/offline-store.service';
import { OfflineSyncService } from '../../../core/services/offline-sync.service';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { ServicioTerreno, esRuido, etiquetaServicio } from '../../../core/models/terreno.model';
import type {
  ReceptorRuidoLocal,
  RegistroLocal,
} from '../../../core/models/offline-registro.model';
import { receptoresServidorALocal, validarReceptores } from '../../../core/utils/ruido';
import { MedicionRuidoComponent } from './medicion-ruido/medicion-ruido.component';
import {
  normalizarCarpetaBlobStorage,
  subcarpetaBlobParaRegistro,
} from '../../../core/utils/terreno-paths';
import { mensajeErrorHttp } from '../../../core/utils/http-error';
import { materializarBlob } from '../../../core/utils/foto-blob';

interface FotoPendiente {
  file: File;
  previewUrl: string;
}

interface FotoExistente {
  nombre: string;
  ruta: string;
  previewUrl: string;
}

@Component({
  selector: 'app-formulario-page',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MedicionRuidoComponent,
  ],
  templateUrl: './formulario.page.html',
  styleUrl: './formulario.page.scss',
})
export class FormularioPage implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(TerrenoApiService);
  private readonly session = inject(SessionService);
  private readonly store = inject(OfflineStoreService);
  private readonly sync = inject(OfflineSyncService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly snack = inject(MatSnackBar);

  readonly tipos = TIPOS_LUGAR;
  readonly enviando = signal(false);
  readonly guardando = signal(false);
  readonly cargandoExistentes = signal(false);
  readonly fotos = signal<FotoPendiente[]>([]);
  readonly existentes = signal<FotoExistente[]>([]);
  readonly rutasAEliminar = signal<string[]>([]);
  readonly servicios = signal<ServicioTerreno[]>([]);
  readonly servicioPreseleccionado = signal<ServicioTerreno | null>(null);
  readonly online = this.connectivity.online;
  readonly localId = signal<string | null>(null);
  readonly serverId = signal<number | null>(null);
  readonly carpetaBlob = signal('');
  readonly titulo = signal('Nuevo registro');
  readonly eliminando = signal(false);
  readonly avisoExistentes = signal('');

  readonly form = this.fb.nonNullable.group({
    nombreTerreno: ['', [Validators.required, Validators.maxLength(120)]],
    descripcion: ['', Validators.required],
    observacion: [''],
    servicioEcoingenId: [0 as number],
  });

  /** Ubicación GPS del levantamiento. */

  // Medición de ruido
  readonly receptoresRuido = signal<ReceptorRuidoLocal[]>([]);
  /** Archivos del sonómetro por subir: clave de la fila → archivo. */
  readonly adjuntosRuido = signal<Record<string, File>>({});
  /**
   * false = registro ya enviado cuyo detalle de ruido no se pudo leer (sin red):
   * no se edita ni se envía, para no borrar lo que hay en el servidor.
   */
  readonly ruidoCargado = signal(true);
  readonly cargandoRuido = signal(false);
  private readonly descripcion = toSignal(this.form.controls.descripcion.valueChanges, {
    initialValue: this.form.controls.descripcion.value,
  });
  readonly esRuido = computed(() => esRuido(this.descripcion()));

  etiqueta = etiquetaServicio;

  async ngOnInit(): Promise<void> {
    await this.cargarServicios();

    const servicioId = Number(this.route.snapshot.queryParamMap.get('servicioId') || 0);
    const localId = this.route.snapshot.queryParamMap.get('localId');

    if (localId) {
      await this.cargarBorrador(localId);
      return;
    }

    if (servicioId > 0) {
      const s = this.servicios().find((x) => x.id === servicioId) ?? null;
      this.servicioPreseleccionado.set(s);
      if (s) {
        this.form.patchValue({
          servicioEcoingenId: s.id,
          nombreTerreno:
            [s.empresa, s.sucursal].filter(Boolean).join(' - ') || `Servicio ${s.id}`,
        });
      }
    }
  }

  ngOnDestroy(): void {
    for (const f of this.fotos()) URL.revokeObjectURL(f.previewUrl);
    for (const f of this.existentes()) URL.revokeObjectURL(f.previewUrl);
  }

  private async cargarServicios(): Promise<void> {
    const usuarioId = this.session.usuarioId();
    try {
      const lista = await firstValueFrom(this.api.listarServicios());
      const filtrada = lista.filter((s) => s.id > 0);
      this.servicios.set(filtrada);
      if (usuarioId) await this.store.cachearServicios(usuarioId, filtrada);
    } catch {
      if (usuarioId) {
        const cache = await this.store.leerServiciosCache(usuarioId);
        this.servicios.set(cache);
        if (cache.length) {
          this.snack.open('Sin red: mostrando servicios guardados en el teléfono.', 'Cerrar', {
            duration: 3500,
          });
        }
      }
    }
  }

  private async cargarBorrador(localId: string): Promise<void> {
    const reg = await this.store.obtenerRegistro(localId);
    if (!reg) {
      this.snack.open('No se encontró el registro local.', 'Cerrar', { duration: 3500 });
      return;
    }
    this.localId.set(localId);
    this.serverId.set(reg.serverId && reg.serverId > 0 ? reg.serverId : null);
    this.titulo.set(this.serverId() ? 'Editar levantamiento' : 'Editar borrador');
    this.rutasAEliminar.set([...(reg.rutasAEliminar ?? [])]);
    const carpeta = normalizarCarpetaBlobStorage(reg.blobStorage, reg.nombreTerreno);
    this.carpetaBlob.set(carpeta);
    this.form.patchValue({
      nombreTerreno: reg.nombreTerreno,
      descripcion: reg.descripcion,
      observacion: reg.observacion,
      servicioEcoingenId: reg.servicioId ?? 0,
    });

    const fotos = await this.store.listarFotos(localId);
    this.fotos.set(
      fotos.map((f) => ({
        file: new File([f.blob], f.nombre, { type: f.mimeType || 'image/jpeg' }),
        previewUrl: URL.createObjectURL(f.blob),
      })),
    );

    await this.cargarRuido(reg);

    if (this.serverId() && carpeta) {
      await this.cargarFotosServidor(carpeta);
    }
  }

  /** Detalle de ruido del registro local (o del servidor si la copia local no lo tiene). */
  private async cargarRuido(reg: RegistroLocal): Promise<void> {
    const adjuntos = await this.store.listarAdjuntosRuido(reg.localId);
    const pendientes: Record<string, File> = {};
    for (const a of adjuntos) {
      pendientes[a.archivoClave] = new File([a.blob], a.nombre, {
        type: a.mimeType || 'application/octet-stream',
      });
    }
    this.adjuntosRuido.set(pendientes);

    if (reg.receptoresRuido !== undefined) {
      this.receptoresRuido.set(reg.receptoresRuido);
      this.ruidoCargado.set(true);
      return;
    }

    const sid = this.serverId();
    if (!sid) {
      this.receptoresRuido.set([]);
      this.ruidoCargado.set(true);
      return;
    }

    // Copia local antigua sin el detalle: leerlo del servidor.
    this.ruidoCargado.set(false);
    if (!this.online()) return;
    this.cargandoRuido.set(true);
    try {
      const servidor = await firstValueFrom(this.api.obtener(sid));
      this.receptoresRuido.set(receptoresServidorALocal(servidor.receptoresRuido));
      this.ruidoCargado.set(true);
    } catch {
      // Queda sin cargar: el formulario lo avisa y no se envía.
    } finally {
      this.cargandoRuido.set(false);
    }
  }

  private async cargarFotosServidor(carpeta: string): Promise<void> {
    this.cargandoExistentes.set(true);
    this.avisoExistentes.set('');
    try {
      if (!this.online()) {
        this.avisoExistentes.set(
          'Sin conexión: no se pueden mostrar las fotos ya enviadas. Puedes agregar fotos nuevas.',
        );
        return;
      }
      const imgs = await firstValueFrom(this.api.listarImagenes(carpeta));
      const quitadas = new Set(this.rutasAEliminar());
      const visibles = imgs.filter((img) => {
        const ruta = (img.ruta || img.nombre || '').trim();
        return ruta && !quitadas.has(ruta);
      });

      const cargadas: FotoExistente[] = [];
      for (const img of visibles) {
        const ruta = (img.ruta || img.nombre).trim();
        try {
          const blob = await firstValueFrom(this.api.descargarImagen(ruta));
          cargadas.push({
            nombre: img.nombre || ruta.split('/').pop() || 'foto',
            ruta,
            previewUrl: URL.createObjectURL(blob),
          });
        } catch {
          cargadas.push({
            nombre: img.nombre || ruta.split('/').pop() || 'foto',
            ruta,
            previewUrl: '',
          });
        }
      }
      this.existentes.set(cargadas);
      if (!cargadas.length && !imgs.length) {
        this.avisoExistentes.set('Este levantamiento aún no tiene fotos en el servidor.');
      }
    } catch (err) {
      this.avisoExistentes.set(
        mensajeErrorHttp(err, 'No se pudieron cargar las fotos ya enviadas.'),
      );
    } finally {
      this.cargandoExistentes.set(false);
    }
  }

  onFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (!files.length) return;
    const nuevas = files.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    this.fotos.update((prev) => [...prev, ...nuevas]);
    input.value = '';
  }

  quitarFoto(index: number): void {
    this.fotos.update((prev) => {
      const copy = [...prev];
      const [removed] = copy.splice(index, 1);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return copy;
    });
  }

  quitarExistente(foto: FotoExistente): void {
    if (
      !confirm(
        'Esta foto ya fue enviada. Al guardar los cambios se eliminará también del servidor.',
      )
    ) {
      return;
    }
    this.existentes.update((prev) => prev.filter((f) => f.ruta !== foto.ruta));
    if (foto.previewUrl) URL.revokeObjectURL(foto.previewUrl);
    this.rutasAEliminar.update((prev) =>
      prev.includes(foto.ruta) ? prev : [...prev, foto.ruta],
    );
  }

  volver(): void {
    const sid = this.serverId();
    if (sid) {
      void this.router.navigate(['/terreno/registros', sid]);
      return;
    }
    void this.router.navigateByUrl('/terreno/registros');
  }

  async eliminarBorrador(): Promise<void> {
    const id = this.localId();
    if (!id || this.serverId()) return;
    if (!confirm('¿Eliminar este borrador y sus fotos del teléfono?')) return;
    this.eliminando.set(true);
    try {
      await this.store.eliminarRegistro(id);
      this.snack.open('Borrador eliminado.', 'Cerrar', { duration: 3000 });
      void this.router.navigateByUrl('/terreno/registros');
    } catch (err) {
      this.snack.open(mensajeErrorHttp(err, 'No se pudo eliminar.'), 'Cerrar', { duration: 4000 });
    } finally {
      this.eliminando.set(false);
    }
  }

  async guardarBorrador(): Promise<void> {
    if (this.form.controls.nombreTerreno.invalid) {
      this.form.controls.nombreTerreno.markAsTouched();
      this.snack.open('Indica al menos el nombre del terreno para guardar.', 'Cerrar', {
        duration: 3500,
      });
      return;
    }
    this.guardando.set(true);
    try {
      const reg = await this.persistirLocal('borrador');
      this.localId.set(reg.localId);
      this.snack.open('Borrador guardado en este teléfono (offline).', 'Cerrar', {
        duration: 3500,
      });
    } catch (err) {
      this.snack.open(mensajeErrorHttp(err, 'No se pudo guardar el borrador.'), 'Cerrar', {
        duration: 5000,
      });
    } finally {
      this.guardando.set(false);
    }
  }

  async enviar(): Promise<void> {
    if (this.form.invalid || this.enviando()) {
      this.form.markAllAsTouched();
      return;
    }
    if (!this.validarRuido()) return;

    this.enviando.set(true);
    try {
      const reg = await this.persistirLocal('pendiente');
      this.localId.set(reg.localId);

      const resultado = await this.sync.sincronizarPendientes();
      const actualizado = await this.store.obtenerRegistro(reg.localId);

      if (resultado.sinConexion) {
        this.snack.open(
          'Sin conexión: el registro quedó pendiente y se enviará al recuperar red.',
          'Cerrar',
          { duration: 5000 },
        );
        void this.router.navigateByUrl('/terreno/registros');
        return;
      }

      if (resultado.sinSesion) {
        this.snack.open('Sesión inválida. Vuelve a iniciar sesión.', 'Cerrar', {
          duration: 5000,
        });
        return;
      }

      if (resultado.sincronizados > 0 && actualizado?.estadoSync === 'sincronizado') {
        this.snack.open(
          actualizado.serverId
            ? `Registro #${actualizado.serverId} actualizado.`
            : 'Registro sincronizado.',
          'Cerrar',
          { duration: 4000 },
        );
        if (actualizado.serverId) {
          void this.router.navigate(['/terreno/registros', actualizado.serverId]);
        } else {
          void this.router.navigateByUrl('/terreno/registros');
        }
        return;
      }

      this.snack.open(
        actualizado?.ultimoError ||
          'Quedó pendiente de sincronizar. Revisa “Mis registros” o pulsa Sync.',
        'Cerrar',
        { duration: 6500 },
      );
      void this.router.navigateByUrl('/terreno/registros');
    } catch (err) {
      this.snack.open(mensajeErrorHttp(err, 'No se pudo preparar el envío.'), 'Cerrar', {
        duration: 5500,
      });
    } finally {
      this.enviando.set(false);
    }
  }

  /** Revisa el detalle de ruido antes de enviar. false = no se envía. */
  private validarRuido(): boolean {
    if (!this.ruidoCargado()) return true; // no se envía el detalle
    const receptores = this.receptoresRuido();

    if (!this.esRuido()) {
      if (!receptores.length) return true;
      return confirm(
        `El tipo de lugar ya no es "Ruido": se borrarán ${receptores.length} medición(es) de ruido. ¿Continuar?`,
      );
    }

    const errores = validarReceptores(receptores, new Set(Object.keys(this.adjuntosRuido())));
    if (errores.length) {
      const extra = errores.length > 1 ? ` (y ${errores.length - 1} más)` : '';
      this.snack.open(`${errores[0]}${extra}`, 'Cerrar', { duration: 6500 });
      return false;
    }
    if (!receptores.length) {
      return confirm('No agregaste mediciones de ruido. ¿Enviar el registro de todas formas?');
    }
    return true;
  }

  private async persistirLocal(estado: 'borrador' | 'pendiente'): Promise<RegistroLocal> {
    const v = this.form.getRawValue();
    const usuarioId = this.session.usuarioId();
    if (!usuarioId) throw new Error('Sesión inválida. Vuelve a iniciar sesión.');

    const servicioId = v.servicioEcoingenId > 0 ? v.servicioEcoingenId : null;
    const servicio = this.servicios().find((s) => s.id === servicioId) ?? null;
    const ahora = new Date().toISOString();
    const id = this.localId() ?? this.store.nuevoLocalId();
    const existente = await this.store.obtenerRegistro(id);

    const carpeta =
      existente?.serverId && existente.blobStorage
        ? normalizarCarpetaBlobStorage(existente.blobStorage, v.nombreTerreno.trim())
        : this.carpetaBlob() || subcarpetaBlobParaRegistro(v.nombreTerreno, servicioId);

    const registro: RegistroLocal = {
      localId: id,
      usuarioId,
      nombreTerreno: v.nombreTerreno.trim(),
      descripcion: v.descripcion,
      observacion: v.observacion.trim(),
      blobStorage: carpeta,
      servicioId,
      servicioEtiqueta: servicio ? etiquetaServicio(servicio) : existente?.servicioEtiqueta || '',
      estadoSync: estado,
      serverId: existente?.serverId ?? this.serverId(),
      ultimoError: null,
      fotosEsperadas: this.fotos().length,
      rutasAEliminar: [...this.rutasAEliminar()],
      // Copia plana (IndexedDB) del detalle; si no se pudo cargar se conserva lo que había.
      receptoresRuido: this.ruidoCargado()
        ? (JSON.parse(JSON.stringify(this.receptoresRuido())) as ReceptorRuidoLocal[])
        : existente?.receptoresRuido,
      fechaCreacion: existente?.fechaCreacion ?? ahora,
      fechaModificacion: ahora,
    };

    await this.store.guardarRegistro(registro);

    // Archivos del sonómetro pendientes: solo los de filas que siguen existiendo.
    const filas = new Set(
      (registro.receptoresRuido ?? []).flatMap((r) => r.archivos.map((a) => a.clave)),
    );
    const adjuntos = await Promise.all(
      Object.entries(this.adjuntosRuido())
        .filter(([clave]) => filas.has(clave))
        .map(async ([clave, file]) => {
          const mime = file.type || 'application/octet-stream';
          const buffer = await file.arrayBuffer();
          if (!buffer.byteLength) {
            throw new Error(`El archivo «${file.name}» quedó vacío. Vuelve a adjuntarlo.`);
          }
          return {
            archivoClave: clave,
            nombre: file.name || 'archivo',
            mimeType: mime,
            blob: new Blob([buffer], { type: mime }),
          };
        }),
    );
    await this.store.reemplazarAdjuntosRuido(id, adjuntos);

    const fotosMaterializadas = await Promise.all(
      this.fotos().map(async (f, orden) => {
        const mime = f.file.type || 'image/jpeg';
        const blob = await materializarBlob(f.file, mime);
        return {
          nombre: f.file.name || `foto_${orden + 1}.jpg`,
          mimeType: mime,
          blob,
          orden,
        };
      }),
    );
    await this.store.reemplazarFotos(id, fotosMaterializadas);
    return registro;
  }
}
