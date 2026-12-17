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
import { OfflineSyncService } from '../../../core/services/offline-sync.service';
import { SessionService } from '../../../core/services/session.service';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { RegistroTerreno } from '../../../core/models/terreno.model';
import type { RegistroLocal } from '../../../core/models/offline-registro.model';
import { mensajeErrorHttp } from '../../../core/utils/http-error';
import { TIPOS_LUGAR } from '../../../core/config/api.config';
import { coincide, normalizar, terminos } from '../../../core/utils/busqueda';
import { BuscadorComponent } from '../../../shared/buscador.component';
import { ResaltadoComponent } from '../../../shared/resaltado.component';

@Component({
  selector: 'app-registros-page',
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
  templateUrl: './registros.page.html',
  styleUrl: './registros.page.scss',
})
export class RegistrosPage implements OnInit {
  private readonly api = inject(TerrenoApiService);
  private readonly store = inject(OfflineStoreService);
  private readonly sync = inject(OfflineSyncService);
  private readonly session = inject(SessionService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);

  readonly cargando = signal(false);
  readonly sincronizando = signal(false);
  readonly registros = signal<RegistroTerreno[]>([]);
  readonly locales = signal<RegistroLocal[]>([]);
  readonly online = this.connectivity.online;
  readonly desdeCache = signal(false);

  // Búsqueda y filtros
  readonly filtro = signal('');
  readonly tipo = signal<string | null>(null);
  readonly orden = signal<OrdenRegistros>('recientes');
  readonly terminos = computed(() => terminos(this.filtro()));
  readonly etiquetaEstado = etiquetaEstado;

  /** Tipos de lugar presentes, con su cantidad (los del catálogo primero). */
  readonly tipos = computed(() => {
    const conteo = new Map<string, number>();
    for (const r of [...this.registros(), ...this.locales()]) {
      const t = r.descripcion?.trim() || 'Sin tipo';
      conteo.set(t, (conteo.get(t) ?? 0) + 1);
    }
    const catalogo = TIPOS_LUGAR as readonly string[];
    return [...conteo.entries()]
      .sort((a, b) => {
        const ia = catalogo.indexOf(a[0]);
        const ib = catalogo.indexOf(b[0]);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a[0].localeCompare(b[0], 'es');
      })
      .map(([nombre, n]) => ({ nombre, n, icono: iconoTipo(nombre) }));
  });

  readonly localesFiltrados = computed(() =>
    this.locales().filter((r) =>
      this.pasaFiltros(r.descripcion, [r.nombreTerreno, r.descripcion, r.servicioEtiqueta, r.serverId]),
    ),
  );

  readonly registrosFiltrados = computed(() => {
    const lista = this.registros().filter((r) =>
      this.pasaFiltros(r.descripcion, [
        r.nombreTerreno,
        r.descripcion,
        r.servicioEmpresa,
        r.servicioSucursal,
        r.servicioTipoContrato,
        r.id,
      ]),
    );
    const fecha = (r: RegistroTerreno) => new Date(r.fechaCreacionRegistro).getTime() || 0;
    switch (this.orden()) {
      case 'antiguos':
        return lista.sort((a, b) => fecha(a) - fecha(b));
      case 'nombre':
        return lista.sort((a, b) =>
          normalizar(a.nombreTerreno).localeCompare(normalizar(b.nombreTerreno), 'es'),
        );
      default:
        return lista.sort((a, b) => fecha(b) - fecha(a));
    }
  });

  /** Registros del servidor agrupados por mes (o una sola lista si se ordena por nombre). */
  readonly grupos = computed(() => {
    const lista = this.registrosFiltrados();
    if (this.orden() === 'nombre') return [{ clave: 'todos', titulo: '', registros: lista }];
    const grupos: { clave: string; titulo: string; registros: RegistroTerreno[] }[] = [];
    for (const r of lista) {
      const d = new Date(r.fechaCreacionRegistro);
      const valida = Number.isFinite(d.getTime());
      const clave = valida ? `${d.getFullYear()}-${d.getMonth()}` : 'sin-fecha';
      let g = grupos[grupos.length - 1];
      if (!g || g.clave !== clave) {
        g = {
          clave,
          titulo: valida ? `${MESES[d.getMonth()]} ${d.getFullYear()}` : 'Sin fecha',
          registros: [],
        };
        grupos.push(g);
      }
      g.registros.push(r);
    }
    return grupos;
  });

  readonly hayFiltros = computed(() => !!this.filtro().trim() || this.tipo() !== null);
  readonly totalFiltrado = computed(
    () => this.localesFiltrados().length + this.registrosFiltrados().length,
  );
  readonly total = computed(() => this.locales().length + this.registros().length);

  readonly iconoTipo = iconoTipo;

  private pasaFiltros(descripcion: string, campos: (string | number | null | undefined)[]): boolean {
    const tipo = this.tipo();
    if (tipo !== null && (descripcion?.trim() || 'Sin tipo') !== tipo) return false;
    return coincide(campos, this.terminos());
  }

  alternarTipo(t: string): void {
    this.tipo.update((x) => (x === t ? null : t));
  }

  limpiarFiltros(): void {
    this.filtro.set('');
    this.tipo.set(null);
  }

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.desdeCache.set(false);
    const usuarioId = this.session.usuarioId();
    try {
      if (usuarioId) {
        this.locales.set(
          (await this.store.listarRegistrosUsuario(usuarioId)).filter(
            (r) => r.estadoSync !== 'sincronizado',
          ),
        );
      }

      if (this.online()) {
        const lista = await new Promise<RegistroTerreno[]>((resolve, reject) => {
          this.api.listarRegistros().subscribe({ next: resolve, error: reject });
        });
        this.registros.set(lista);
        if (usuarioId) await this.store.cachearRegistrosServidor(usuarioId, lista);
      } else if (usuarioId) {
        const cache = await this.store.leerRegistrosServidorCache(usuarioId);
        this.registros.set(cache);
        this.desdeCache.set(true);
      }
    } catch (err) {
      if (usuarioId) {
        const cache = await this.store.leerRegistrosServidorCache(usuarioId);
        this.registros.set(cache);
        this.desdeCache.set(true);
      }
      if (!this.desdeCache()) {
        this.snack.open(mensajeErrorHttp(err, 'No se pudieron cargar los registros.'), 'Cerrar', {
          duration: 5000,
        });
      }
    } finally {
      this.cargando.set(false);
    }
  }

  async sincronizar(): Promise<void> {
    this.sincronizando.set(true);
    try {
      const r = await this.sync.sincronizarPendientes();
      if (r.sinConexion) {
        this.snack.open('Sin conexión: no se puede sincronizar ahora.', 'Cerrar', {
          duration: 3500,
        });
        return;
      }
      this.snack.open(
        `Sincronizados: ${r.sincronizados}. Errores: ${r.conError}.`,
        'Cerrar',
        { duration: 4000 },
      );
      await this.cargar();
    } finally {
      this.sincronizando.set(false);
    }
  }

  volver(): void {
    void this.router.navigateByUrl('/terreno');
  }

  abrirServidor(r: RegistroTerreno): void {
    void this.router.navigate(['/terreno/registros', r.id]);
  }

  abrirLocal(r: RegistroLocal): void {
    void this.router.navigate(['/terreno/nuevo'], { queryParams: { localId: r.localId } });
  }

  nuevo(): void {
    void this.router.navigateByUrl('/terreno/nuevo');
  }
}

type OrdenRegistros = 'recientes' | 'antiguos' | 'nombre';

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function iconoTipo(tipo: string | null | undefined): string {
  switch (normalizar(tipo)) {
    case 'laboratorio':
      return 'science';
    case 'construccion':
      return 'construction';
    case 'ruido':
      return 'graphic_eq';
    case 'servicios':
      return 'home_repair_service';
    default:
      return 'place';
  }
}

function etiquetaEstado(estado: string): string {
  switch (estado) {
    case 'borrador':
      return 'Borrador';
    case 'pendiente':
      return 'Pendiente de envío';
    case 'error':
      return 'Error de sync';
    default:
      return estado;
  }
}
