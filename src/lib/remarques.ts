/** Retire les noms entre crochets (ex. « [DallaPalma] ») des remarques affichées. */
export function sansNoms(texte: string | null | undefined): string {
  if (!texte) return ''
  return texte
    .replace(/\s*\[[^\]]*\]\s*/g, ' ')
    .replace(/\s+;/g, ';')
    .replace(/^[\s;]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
