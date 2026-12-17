import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { finalize, switchMap } from 'rxjs/operators';
import { of } from 'rxjs';
import { TerrenoApiService } from '../../../core/services/terreno-api.service';
import { OfflineStoreService } from '../../../core/services/offline-store.service';
import { SessionService } from '../../../core/services/session.service';
import {
  ArchivoRuido,
  ImagenTerreno,
  ReceptorRuido,
  RegistroTerreno,
  archivosEsperadosRuido,
  esRuido,
  etiquetaPeriodoRuido,
  etiquetaServicio,
  etiquetaTipoRuido,
} from '../../../core/models/terreno.model';
import { normalizarCarpetaBlobStorage } from '../../../core/utils/terreno-paths';
import { mensajeErrorHttp } from '../../../core/utils/http-error';
import { receptoresServidorALocal, tamanoLegible } from '../../../core/utils/ruido';
import { ubicacionDesde } from '../../../core/utils/ubicacion';
import { UbicacionGpsComponent } from '../../../shared/ubicacion-gps.component';

@Component({
  selector: 'app-detalle-page',
  standalone: true,
  imports: [
    DatePipe,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    UbicacionGpsComponent,
  ],
  templateUrl: './detalle.page.html',
  styleUrl: './detalle.page.scss',
})
export class DetallePage implements OnInit {
  private readonly api = inject(TerrenoApiService);
  private readonly store = inject(OfflineStoreService);
  private readonly session = inject(SessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);

  readonly cargando = signal(false);
  readonly preparandoEdicion = signal(false);
  readonly registro = signal<RegistroTerreno | null>(null);
  readonly imagenes = signal<{ meta: ImagenTerreno; url: string }[]>([]);
  readonly descargandoArchivo = signal<number | null>(null);

  readonly esRuido = esRuido;
  readonly etiquetaPeriodo = etiquetaPeriodoRuido;
  readonly etiquetaTipo = etiquetaTipoRuido;
  readonly tamano = tamanoLegible;
  readonly ubicacionDe = (x: { latitud: number | null; longitud: number | null; precisionGps: number | null }) =>
    ubicacionDesde(x.latitud, x.longitud, x.precisionGps);

  esperados(r: ReceptorRuido): number | null {
    return archivosEsperadosRuido(r.tipoMedicion);
  }

  clima(r: ReceptorRuido): string {
    const partes: string[] = [];
    if (r.temperatura !== null) partes.push(`${r.temperatura} °C`);
    if (r.velocidadViento !== null) partes.push(`viento ${r.velocidadViento} km/h`);
    if (r.humedad !== null) partes.push(`humedad ${r.humedad} %`);
    if (r.condicionClimatica) partes.push(r.condicionClimatica);
    return partes.join(' · ');
  }

  descargarArchivoRuido(a: ArchivoRuido): void {
    const reg = this.registro();
    if (!reg || !a.tieneAdjunto || this.descargandoArchivo()) return;
    this.descargandoArchivo.set(a.id);
    this.api
      .descargarAdjuntoRuido(reg.id, a.id)
      .pipe(finalize(() => this.descargandoArchivo.set(null)))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = a.nombreArchivoOriginal || `archivo-${a.numeroArchivo}`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 30000);
        },
        error: (err) =>
          this.snack.open(mensajeErrorHttp(err, 'No se pudo descargar el archivo.'), 'Cerrar', {
            duration: 5000,
          }),
      });
  }

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!id) {
      void this.router.navigateByUrl('/terreno/registros');
      return;
    }
    this.cargar(id);
  }

  cargar(id: number): void {
    this.cargando.set(true);
    this.api
      .obtener(id)
      .pipe(
        switchMap((reg) => {
          this.registro.set(reg);
          const carpeta = normalizarCarpetaBlobStorage(reg.blobStorage, reg.nombreTerreno);
          if (!carpeta) return of([] as ImagenTerreno[]);
          return this.api.listarImagenes(carpeta);
        }),
        finalize(() => this.cargando.set(false)),
      )
      .subscribe({
        next: (imgs) => this.cargarPreviews(imgs),
        error: (err) =>
          this.snack.open(mensajeErrorHttp(err, 'No se pudo cargar el registro.'), 'Cerrar', {
            duration: 5000,
          }),
      });
  }

  private cargarPreviews(imgs: ImagenTerreno[]): void {
    if (!imgs.length) {
      this.imagenes.set([]);
      return;
    }
    const resultados: { meta: ImagenTerreno; url: string }[] = [];
    let pendientes = imgs.length;
    for (const img of imgs) {
      const ruta = img.ruta || img.nombre;
      this.api.descargarImagen(ruta).subscribe({
        next: (blob) => {
          resultados.push({ meta: img, url: URL.createObjectURL(blob) });
          pendientes -= 1;
          if (pendientes <= 0) this.imagenes.set([...resultados]);
        },
        error: () => {
          pendientes -= 1;
          if (pendientes <= 0) this.imagenes.set([...resultados]);
        },
      });
    }
  }

  puedeEditar(): boolean {
    const r = this.registro();
    const uid = this.session.usuarioId();
    if (!r || !uid) return false;
    if (r.usuarioId > 0 && r.usuarioId !== uid) return false;
    return true;
  }

  async editar(): Promise<void> {
    const r = this.registro();
    const uid = this.session.usuarioId();
    if (!r || !uid) {
      this.snack.open('Sesión inválida. Vuelve a iniciar sesión.', 'Cerrar', { duration: 4000 });
      return;
    }
    if (r.usuarioId > 0 && r.usuarioId !== uid) {
      this.snack.open('Este registro pertenece a otro usuario.', 'Cerrar', { duration: 4000 });
      return;
    }

    this.preparandoEdicion.set(true);
    try {
      const carpeta = normalizarCarpetaBlobStorage(r.blobStorage, r.nombreTerreno);
      const localId = await this.store.prepararEdicionDesdeServidor({
        serverId: r.id,
        usuarioId: uid,
        nombreTerreno: r.nombreTerreno,
        descripcion: r.descripcion,
        observacion: r.observacion,
        blobStorage: carpeta,
        servicioId: r.servicioEcoingenId,
        servicioEtiqueta:
          r.servicioEmpresa || r.servicioSucursal
            ? etiquetaServicio({
                id: r.servicioEcoingenId ?? 0,
                empresa: r.servicioEmpresa || '',
                sucursal: r.servicioSucursal || '',
              })
            : '',
        fechaCreacion: r.fechaCreacionRegistro,
        receptoresRuido: receptoresServidorALocal(r.receptoresRuido),
      });
      void this.router.navigate(['/terreno/nuevo'], { queryParams: { localId } });
    } catch (err) {
      this.snack.open(mensajeErrorHttp(err, 'No se pudo abrir la edición.'), 'Cerrar', {
        duration: 5000,
      });
    } finally {
      this.preparandoEdicion.set(false);
    }
  }

  volver(): void {
    void this.router.navigateByUrl('/terreno/registros');
  }

  descargarInforme(): void {
    const reg = this.registro();
    if (!reg) return;
    this.api.descargarInforme(reg.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `informe-terreno-${reg.id}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (err) =>
        this.snack.open(mensajeErrorHttp(err, 'No se pudo descargar el informe.'), 'Cerrar', {
          duration: 5000,
        }),
    });
  }
}
