/** Minúsculas y sin tildes, para comparar "Concepción" con "concepcion". */
export function normalizar(texto: string | number | null | undefined): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Palabras de la búsqueda (todas deben aparecer, en cualquier campo y orden). */
export function terminos(q: string): string[] {
  return normalizar(q).split(/\s+/).filter(Boolean);
}

export function coincide(campos: (string | number | null | undefined)[], q: string[]): boolean {
  if (!q.length) return true;
  const texto = campos.map(normalizar).join(' ');
  return q.every((t) => texto.includes(t));
}

export interface Segmento {
  texto: string;
  marcado: boolean;
}

/** Parte el texto en tramos marcados/no marcados según los términos buscados (ignora tildes). */
export function resaltar(texto: string | null | undefined, q: string[]): Segmento[] {
  const original = texto ?? '';
  if (!original || !q.length) return [{ texto: original, marcado: false }];

  // normalizar() conserva la longitud carácter a carácter salvo por las tildes combinadas,
  // que se quitan; se normaliza cada carácter por separado para mantener las posiciones.
  const chars = [...original];
  const plano = chars.map((c) => normalizar(c) || c.toLowerCase()).join('');
  if (plano.length !== original.length) return [{ texto: original, marcado: false }];

  const marca = new Array<boolean>(original.length).fill(false);
  for (const t of q) {
    let i = plano.indexOf(t);
    while (i >= 0) {
      for (let k = i; k < i + t.length; k++) marca[k] = true;
      i = plano.indexOf(t, i + t.length);
    }
  }

  const segmentos: Segmento[] = [];
  for (let i = 0; i < original.length; i++) {
    const ultimo = segmentos[segmentos.length - 1];
    if (ultimo && ultimo.marcado === marca[i]) ultimo.texto += original[i];
    else segmentos.push({ texto: original[i], marcado: marca[i] });
  }
  return segmentos;
}

/** Iniciales para el avatar ("Ecoingen Ltda" → "EL"). */
export function iniciales(texto: string | null | undefined): string {
  const palabras = (texto ?? '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((p) => p.length > 1 || /\d/.test(p));
  if (!palabras.length) return '?';
  return (palabras[0][0] + (palabras[1]?.[0] ?? '')).toUpperCase();
}
