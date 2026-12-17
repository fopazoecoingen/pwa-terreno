import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { TerrenoApiService } from '../../../core/services/terreno-api.service';
import { OfflineStoreService } from '../../../core/services/offline-store.service';
import { SessionService } from '../../../core/services/session.service';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { ServicioTerreno } from '../../../core/models/terreno.model';
import { mensajeErrorHttp } from '../../../core/utils/http-error';
import { coincide, iniciales, normalizar, terminos } from '../../../core/utils/busqueda';
import { BuscadorComponent } from '../../../shared/buscador.component';
import { ResaltadoComponent } from '../../../shared/resaltado.component';

type OrdenServicios = 'plazo' | 'empresa' | 'levantamientos';
type Urgencia = 'vencido' | 'pronto' | 'normal' | null;

const DIA_MS = 24 * 60 * 60 * 1000;

@Component({
  selector: 'app-servicios-page',
  standalone: true,
  imports: [
    DatePipe,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    BuscadorComponent,
    ResaltadoComponent,
  ],
  templateUrl: './servicios.page.html',
  styleUrl: './servicios.page.scss',
})
export class ServiciosPage implements OnInit {
  private readonly api = inject(TerrenoApiService);
  private readonly store = inject(OfflineStoreService);
  private readonly session = inject(SessionService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);

  readonly cargando = signal(false);
  readonly servicios = signal<ServicioTerreno[]>([]);
  readonly desdeCache = signal(false);
  readonly online = this.connectivity.online;

  // Filtros
  readonly filtro = signal('');
  readonly anyo = signal<number | null>(null);
  readonly tipo = signal<string | null>(null);
  readonly soloSinLevantamientos = signal(false);
  readonly orden = signal<OrdenServicios>('plazo');

  readonly terminos = computed(() => terminos(this.filtro()));

  readonly anyos = computed(() =>
    [...new Set(this.servicios().map((s) => s.anyo).filter((a) => a > 0))].sort((a, b) => b - a),
  );

  /** Tipos de contrato con su cantidad, de más a menos frecuente. */
  readonly tipos = computed(() => {
    const conteo = new Map<string, number>();
    for (const s of this.servicios()) {
      const t = s.tipoContrato.trim();
      if (t) conteo.set(t, (conteo.get(t) ?? 0) + 1);
    }
    return [...conteo.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
      .map(([nombre, n]) => ({ nombre, n }));
  });

  readonly filtrados = computed(() => {
    const q = this.terminos();
    const anyo = this.anyo();
    const tipo = this.tipo();
    const sinLev = this.soloSinLevantamientos();
    const lista = this.servicios().filter(
      (s) =>
        (anyo === null || s.anyo === anyo) &&
        (tipo === null || s.tipoContrato.trim() === tipo) &&
        (!sinLev || s.levantamientos === 0) &&
        coincide(
          [s.empresa, s.sucursal, s.tipoContrato, s.encargado, s.estadoServicio, s.anyo, s.id],
          q,
        ),
    );
    return this.ordenar(lista);
  });

  readonly hayFiltros = computed(
    () =>
      !!this.filtro().trim() ||
      this.anyo() !== null ||
      this.tipo() !== null ||
      this.soloSinLevantamientos(),
  );

  readonly iniciales = iniciales;

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.desdeCache.set(false);
    const usuarioId = this.session.usuarioId();
    try {
      const lista = await new Promise<ServicioTerreno[]>((resolve, reject) => {
        this.api.listarServicios().subscribe({ next: resolve, error: reject });
      });
      this.servicios.set(lista);
      if (usuarioId) await this.store.cachearServicios(usuarioId, lista);
    } catch (err) {
      if (usuarioId) {
        const cache = await this.store.leerServiciosCache(usuarioId);
        this.servicios.set(cache);
        this.desdeCache.set(cache.length > 0);
      }
      if (!this.desdeCache()) {
        this.snack.open(mensajeErrorHttp(err, 'No se pudieron cargar los servicios.'), 'Cerrar', {
          duration: 5000,
        });
      } else {
        this.snack.open('Sin red: servicios desde caché del teléfono.', 'Cerrar', {
          duration: 3500,
        });
      }
    } finally {
      this.cargando.set(false);
    }
  }

  private ordenar(lista: ServicioTerreno[]): ServicioTerreno[] {
    const porEmpresa = (a: ServicioTerreno, b: ServicioTerreno) =>
      normalizar(a.empresa).localeCompare(normalizar(b.empresa), 'es') ||
      normalizar(a.sucursal).localeCompare(normalizar(b.sucursal), 'es');

    switch (this.orden()) {
      case 'empresa':
        return [...lista].sort(porEmpresa);
      case 'levantamientos':
        return [...lista].sort((a, b) => a.levantamientos - b.levantamientos || porEmpresa(a, b));
      default: {
        // Plazo más cercano primero; los sin plazo al final.
        const t = (s: ServicioTerreno) => this.tiempoPlazo(s) ?? Number.POSITIVE_INFINITY;
        return [...lista].sort((a, b) => t(a) - t(b) || porEmpresa(a, b));
      }
    }
  }

  private tiempoPlazo(s: ServicioTerreno): number | null {
    if (!s.fechaPlazo) return null;
    const t = new Date(s.fechaPlazo).getTime();
    return Number.isFinite(t) ? t : null;
  }

  urgencia(s: ServicioTerreno): Urgencia {
    const t = this.tiempoPlazo(s);
    if (t === null) return null;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const dias = Math.floor((t - hoy.getTime()) / DIA_MS);
    if (dias < 0) return 'vencido';
    if (dias <= 7) return 'pronto';
    return 'normal';
  }

  textoPlazo(s: ServicioTerreno): string {
    const t = this.tiempoPlazo(s);
    if (t === null) return '';
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const dias = Math.floor((t - hoy.getTime()) / DIA_MS);
    if (dias < -1) return `Venció hace ${-dias} días`;
    if (dias === -1) return 'Venció ayer';
    if (dias === 0) return 'Vence hoy';
    if (dias === 1) return 'Vence mañana';
    if (dias <= 7) return `Vence en ${dias} días`;
    return '';
  }

  claseEstado(estado: string): string {
    const e = normalizar(estado);
    if (e.includes('termin') || e.includes('finaliz') || e.includes('complet')) return 'ok';
    if (e.includes('pend') || e.includes('espera')) return 'pend';
    if (e.includes('curso') || e.includes('ejecuc') || e.includes('proceso')) return 'curso';
    return '';
  }

  alternarAnyo(a: number): void {
    this.anyo.update((x) => (x === a ? null : a));
  }

  alternarTipo(t: string): void {
    this.tipo.update((x) => (x === t ? null : t));
  }

  limpiarFiltros(): void {
    this.filtro.set('');
    this.anyo.set(null);
    this.tipo.set(null);
    this.soloSinLevantamientos.set(false);
  }

  volver(): void {
    void this.router.navigateByUrl('/terreno');
  }

  nuevoEnServicio(s: ServicioTerreno): void {
    void this.router.navigate(['/terreno/nuevo'], { queryParams: { servicioId: s.id } });
  }
}
