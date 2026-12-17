import { Component, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import type {
  ArchivoRuidoLocal,
  ReceptorRuidoLocal,
} from '../../../../core/models/offline-registro.model';
import {
  PERIODOS_RUIDO,
  TIPOS_MEDICION_RUIDO,
  archivosEsperadosRuido,
  etiquetaPeriodoRuido,
  etiquetaTipoRuido,
} from '../../../../core/models/terreno.model';
import {
  MAX_ARCHIVOS_POR_RECEPTOR,
  MAX_BYTES_ADJUNTO_RUIDO,
  archivoTieneDatos,
  extensionBloqueada,
  nuevaFilaArchivo,
  nuevoReceptor,
  tamanoLegible,
} from '../../../../core/utils/ruido';
import { UbicacionGpsComponent } from '../../../../shared/ubicacion-gps.component';

/**
 * Captura del detalle de una medición de ruido: receptores (periodo, tipo, horario, clima)
 * y, por cada uno, los archivos del sonómetro con su resultado preliminar y el archivo adjunto.
 *
 * Los receptores se editan en el mismo arreglo que recibe (ngModel); los cambios de estructura
 * (agregar/quitar) emiten un arreglo nuevo. Los archivos por subir se llevan en `adjuntos`
 * (clave de la fila → File) y el formulario los guarda en IndexedDB.
 */
@Component({
  selector: 'app-medicion-ruido',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
    UbicacionGpsComponent,
  ],
  templateUrl: './medicion-ruido.component.html',
  styleUrl: './medicion-ruido.component.scss',
})
export class MedicionRuidoComponent {
  private readonly snack = inject(MatSnackBar);

  readonly receptores = model.required<ReceptorRuidoLocal[]>();
  readonly adjuntos = model.required<Record<string, File>>();
  readonly deshabilitado = input(false);

  readonly periodos = PERIODOS_RUIDO;
  readonly tipos = TIPOS_MEDICION_RUIDO;
  readonly maxArchivos = MAX_ARCHIVOS_POR_RECEPTOR;
  readonly abiertos = signal<ReadonlySet<string>>(new Set());

  readonly etiquetaPeriodo = etiquetaPeriodoRuido;
  readonly etiquetaTipo = etiquetaTipoRuido;
  readonly tamano = tamanoLegible;

  estaAbierto(r: ReceptorRuidoLocal): boolean {
    return this.abiertos().has(r.clave);
  }

  alternar(r: ReceptorRuidoLocal): void {
    this.abiertos.update((s) => {
      const n = new Set(s);
      if (n.has(r.clave)) n.delete(r.clave);
      else n.add(r.clave);
      return n;
    });
  }

  private abrir(clave: string): void {
    this.abiertos.update((s) => new Set(s).add(clave));
  }

  agregarReceptor(): void {
    const lista = this.receptores();
    const anterior = lista[lista.length - 1];
    // Hereda periodo, tipo y clima del anterior: en terreno suelen repetirse.
    const r = nuevoReceptor(
      anterior
        ? {
            periodo: anterior.periodo,
            tipoMedicion: anterior.tipoMedicion,
            temperatura: anterior.temperatura,
            velocidadViento: anterior.velocidadViento,
            humedad: anterior.humedad,
            condicionClimatica: anterior.condicionClimatica,
          }
        : undefined,
    );
    this.receptores.set([...lista, r]);
    this.abrir(r.clave);
  }

  /** Copia el receptor para medirlo en el otro periodo (sin archivos). */
  duplicarOtroPeriodo(r: ReceptorRuidoLocal): void {
    const copia = nuevoReceptor({
      receptor: r.receptor,
      periodo: r.periodo === 'DIURNO' ? 'NOCTURNO' : 'DIURNO',
      tipoMedicion: r.tipoMedicion,
      // Mismo punto de medición.
      ubicacion: r.ubicacion ? { ...r.ubicacion } : null,
    });
    const lista = [...this.receptores()];
    lista.splice(lista.indexOf(r) + 1, 0, copia);
    this.receptores.set(lista);
    this.abrir(copia.clave);
  }

  eliminarReceptor(r: ReceptorRuidoLocal): void {
    const conDatos = r.archivos.some(
      (a) => archivoTieneDatos(a) || a.tieneAdjuntoServidor || this.adjuntos()[a.clave],
    );
    const nombre = r.receptor.trim() || 'sin nombre';
    if (conDatos && !confirm(`¿Eliminar la medición del receptor ${nombre} y sus archivos?`)) return;
    this.quitarPendientes(r.archivos.map((a) => a.clave));
    this.receptores.set(this.receptores().filter((x) => x !== r));
  }

  /** Al cambiar el tipo, completa las filas que espera (3 externa / 9 interna) sin borrar datos. */
  cambiarTipo(r: ReceptorRuidoLocal): void {
    const esperados = archivosEsperadosRuido(r.tipoMedicion);
    if (esperados && r.archivos.length < esperados) {
      r.archivos = [
        ...r.archivos,
        ...Array.from({ length: esperados - r.archivos.length }, nuevaFilaArchivo),
      ];
      this.receptores.set([...this.receptores()]);
    }
  }

  agregarArchivo(r: ReceptorRuidoLocal): void {
    if (r.archivos.length >= MAX_ARCHIVOS_POR_RECEPTOR) return;
    r.archivos = [...r.archivos, nuevaFilaArchivo()];
    this.receptores.set([...this.receptores()]);
  }

  quitarArchivo(r: ReceptorRuidoLocal, a: ArchivoRuidoLocal): void {
    const numero = a.numeroArchivo.trim();
    if (
      (a.tieneAdjuntoServidor || this.adjuntos()[a.clave]) &&
      !confirm(`¿Quitar el archivo${numero ? ` ${numero}` : ''} y su adjunto?`)
    ) {
      return;
    }
    this.quitarPendientes([a.clave]);
    r.archivos = r.archivos.filter((x) => x !== a);
    this.receptores.set([...this.receptores()]);
  }

  archivosConDatos(r: ReceptorRuidoLocal): number {
    return r.archivos.filter(archivoTieneDatos).length;
  }

  esperados(r: ReceptorRuidoLocal): number | null {
    return archivosEsperadosRuido(r.tipoMedicion);
  }

  resumenHorario(r: ReceptorRuidoLocal): string {
    if (r.horaInicio && r.horaFin) return `${r.horaInicio}–${r.horaFin}`;
    return r.horaInicio || r.horaFin || '';
  }

  // ---------------------------------------------------------------- Adjuntos

  pendiente(a: ArchivoRuidoLocal): File | undefined {
    return this.adjuntos()[a.clave];
  }

  onAdjunto(a: ArchivoRuidoLocal, event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) return;

    const ext = extensionBloqueada(file.name);
    if (ext) {
      this.snack.open(`No se permiten archivos ${ext}.`, 'Cerrar', { duration: 4000 });
      return;
    }
    if (!file.size) {
      this.snack.open('El archivo está vacío.', 'Cerrar', { duration: 4000 });
      return;
    }
    if (file.size > MAX_BYTES_ADJUNTO_RUIDO) {
      this.snack.open(
        `El archivo pesa ${tamanoLegible(file.size)}; el máximo es ${tamanoLegible(MAX_BYTES_ADJUNTO_RUIDO)}.`,
        'Cerrar',
        { duration: 5000 },
      );
      return;
    }
    // Reemplaza al del servidor al sincronizar.
    a.quitarAdjunto = false;
    this.adjuntos.set({ ...this.adjuntos(), [a.clave]: file });
  }

  quitarPendiente(a: ArchivoRuidoLocal): void {
    this.quitarPendientes([a.clave]);
  }

  marcarQuitarServidor(a: ArchivoRuidoLocal, quitar: boolean): void {
    a.quitarAdjunto = quitar;
    this.receptores.set([...this.receptores()]);
  }

  private quitarPendientes(claves: string[]): void {
    const actuales = this.adjuntos();
    if (!claves.some((c) => actuales[c])) return;
    const copia = { ...actuales };
    for (const c of claves) delete copia[c];
    this.adjuntos.set(copia);
  }
}
