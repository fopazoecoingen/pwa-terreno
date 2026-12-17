import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { resaltar } from '../core/utils/busqueda';

/** Muestra un texto marcando las partes que coinciden con la búsqueda. */
@Component({
  selector: 'app-resaltado',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (s of segmentos(); track $index) {@if (s.marcado) {<mark>{{ s.texto }}</mark>} @else {<span>{{ s.texto }}</span>}}`,
  styles: `
    mark {
      background: #ffe0b2;
      color: inherit;
      border-radius: 3px;
      padding: 0 1px;
    }
  `,
})
export class ResaltadoComponent {
  readonly texto = input<string | null | undefined>('');
  readonly terminos = input<string[]>([]);
  readonly segmentos = computed(() => resaltar(this.texto(), this.terminos()));
}
