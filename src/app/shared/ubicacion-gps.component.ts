import { ChangeDetectionStrategy, Component, inject, input, model, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type Ubicacion,
  calidadGps,
  formatoCoordenadas,
  obtenerUbicacion,
  urlMapa,
} from '../core/utils/ubicacion';

/** Captura y muestra la ubicación GPS del teléfono (botón, precisión y enlace al mapa). */
@Component({
  selector: 'app-ubicacion-gps',
  standalone: true,
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="gps" [class.compacto]="compacto()">
      @if (buscando()) {
        <div class="estado buscando">
          <span class="loader" aria-hidden="true"></span>
          <div class="textos">
            <strong>Buscando señal GPS…</strong>
            @if (parcial(); as p) {
              <small>Precisión actual ±{{ p.precision ?? '?' }} m</small>
            } @else {
              <small>Puede tardar unos segundos; mejor al aire libre.</small>
            }
          </div>
          @if (parcial()) {
            <button type="button" class="accion" (click)="detener()">Usar esta</button>
          }
        </div>
      } @else if (ubicacion(); as u) {
        <div class="estado listo" [class]="'calidad-' + calidad(u.precision)">
          <mat-icon>location_on</mat-icon>
          <div class="textos">
            <strong>{{ coordenadas(u) }}</strong>
            <small>
              @if (u.precision !== null) {
                Precisión ±{{ u.precision }} m ·
              }
              <a [href]="mapa(u)" target="_blank" rel="noopener">Ver en mapa</a>
            </small>
          </div>
          @if (!deshabilitado()) {
            <button type="button" class="icono" (click)="capturar()" aria-label="Volver a capturar">
              <mat-icon>my_location</mat-icon>
            </button>
            <button type="button" class="icono" (click)="quitar()" aria-label="Quitar ubicación">
              <mat-icon>close</mat-icon>
            </button>
          }
        </div>
      } @else if (!deshabilitado()) {
        <button type="button" class="btn-capturar" (click)="capturar()">
          <mat-icon>my_location</mat-icon>
          {{ etiqueta() }}
        </button>
      } @else {
        <span class="sin">Sin ubicación</span>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .btn-capturar {
      max-width: 100%;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      height: 40px;
      padding: 0 0.9rem;
      border-radius: 10px;
      border: 1.5px dashed #9fb8cf;
      background: #f3f8fc;
      color: #1f4e79;
      font: inherit;
      font-size: 0.88rem;
      font-weight: 700;
      cursor: pointer;

      mat-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
      }
    }

    .estado {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      padding: 0.5rem 0.4rem 0.5rem 0.7rem;
      border-radius: 10px;
      background: #f3f8fc;
      border: 1px solid #d6e4f0;

      > mat-icon {
        flex: none;
        color: #1f4e79;
      }
    }

    .textos {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;

      strong {
        font-size: 0.88rem;
        color: #263238;
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
      }

      small {
        font-size: 0.76rem;
        color: #607d8b;
      }

      a {
        color: #e64a19;
        font-weight: 700;
      }
    }

    .calidad-buena > mat-icon {
      color: #2e7d32;
    }

    .calidad-media > mat-icon {
      color: #f57c00;
    }

    .calidad-baja {
      background: #fff8f6;
      border-color: #ffccbc;

      > mat-icon {
        color: #c62828;
      }
    }

    .icono {
      flex: none;
      width: 34px;
      height: 34px;
      display: grid;
      place-items: center;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: #78909c;
      cursor: pointer;

      mat-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
      }
    }

    .accion {
      flex: none;
      border: 0;
      background: transparent;
      color: #e64a19;
      font: inherit;
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
    }

    .loader {
      flex: none;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      border: 2.5px solid #1f4e79;
      border-right-color: transparent;
      animation: girar 0.7s linear infinite;
    }

    .sin {
      font-size: 0.82rem;
      color: #90a4ae;
    }

    @keyframes girar {
      to {
        transform: rotate(360deg);
      }
    }
  `,
})
export class UbicacionGpsComponent {
  private readonly snack = inject(MatSnackBar);

  readonly ubicacion = model<Ubicacion | null>(null);
  readonly deshabilitado = input(false);
  readonly compacto = input(false);
  readonly etiqueta = input('Capturar ubicación GPS');

  readonly buscando = signal(false);
  readonly parcial = signal<Ubicacion | null>(null);

  readonly coordenadas = formatoCoordenadas;
  readonly mapa = urlMapa;
  readonly calidad = calidadGps;

  /** Cambia al detener: la búsqueda anterior ya no escribe su resultado. */
  private intento = 0;

  async capturar(): Promise<void> {
    if (this.buscando()) return;
    const mio = ++this.intento;
    this.buscando.set(true);
    this.parcial.set(null);
    try {
      const u = await obtenerUbicacion((p) => {
        if (mio === this.intento) this.parcial.set(p);
      });
      if (mio !== this.intento) return;
      this.ubicacion.set(u);
      if (calidadGps(u.precision) === 'baja') {
        this.snack.open(
          `Precisión baja (±${u.precision} m). Si puedes, vuelve a capturar al aire libre.`,
          'Cerrar',
          { duration: 5000 },
        );
      }
    } catch (err) {
      if (mio !== this.intento) return;
      this.snack.open(err instanceof Error ? err.message : 'No se pudo obtener la ubicación.', 'Cerrar', {
        duration: 6000,
      });
    } finally {
      if (mio === this.intento) {
        this.buscando.set(false);
        this.parcial.set(null);
      }
    }
  }

  /** Acepta la mejor lectura que haya hasta ahora sin esperar más. */
  detener(): void {
    const p = this.parcial();
    this.intento++;
    if (p) this.ubicacion.set(p);
    this.buscando.set(false);
    this.parcial.set(null);
  }

  quitar(): void {
    this.ubicacion.set(null);
  }
}
