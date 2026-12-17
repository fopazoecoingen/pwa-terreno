import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** Caja de búsqueda grande, con botón para limpiar. */
@Component({
  selector: 'app-buscador',
  standalone: true,
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="buscador" [class.con-texto]="valor()">
      <mat-icon class="lupa">search</mat-icon>
      <input
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        [placeholder]="placeholder()"
        [value]="valor()"
        (input)="valor.set($any($event.target).value)"
        (keydown.escape)="valor.set('')"
      />
      @if (valor()) {
        <button type="button" class="limpiar" (click)="valor.set('')" aria-label="Limpiar búsqueda">
          <mat-icon>close</mat-icon>
        </button>
      }
    </label>
  `,
  styles: `
    :host {
      display: block;
    }

    .buscador {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      height: 48px;
      padding: 0 0.4rem 0 0.85rem;
      border-radius: 14px;
      background: #fff;
      border: 1.5px solid var(--eco-border);
      box-shadow: 0 2px 8px rgba(93, 64, 55, 0.06);
      transition:
        border-color 0.15s,
        box-shadow 0.15s;

      &:focus-within {
        border-color: var(--eco-naranja);
        box-shadow: 0 0 0 3px rgba(255, 107, 53, 0.15);
      }
    }

    .lupa {
      color: var(--eco-texto-suave);
      flex: none;
    }

    input {
      flex: 1;
      min-width: 0;
      height: 100%;
      border: 0;
      outline: 0;
      background: transparent;
      font: inherit;
      /* 16px evita el zoom automático de Safari en iOS al enfocar. */
      font-size: 16px;
      color: var(--eco-texto);

      &::-webkit-search-cancel-button {
        display: none;
      }
    }

    .limpiar {
      flex: none;
      width: 36px;
      height: 36px;
      display: grid;
      place-items: center;
      border: 0;
      border-radius: 50%;
      background: #f5ece6;
      color: var(--eco-texto-suave);
      cursor: pointer;

      mat-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
      }
    }
  `,
})
export class BuscadorComponent {
  readonly valor = model('');
  readonly placeholder = input('Buscar…');
}
