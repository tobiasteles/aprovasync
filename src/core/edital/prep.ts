/** Limite de caracteres de texto enviados ao modelo (controla custo e fica dentro da janela de contexto). */
export const MAX_EXTRACTION_CHARS = 60_000;
export const MIN_EXTRACTION_CHARS = 200;

/** Quanto do começo do edital sempre vai junto (cargo, órgão, banca, cronograma costumam estar aqui). */
const HEAD_CHARS = 12_000;
const OMITTED_MARK = "\n\n[... parte intermediária do edital omitida ...]\n\n";

export interface PreparedText {
  text: string;
  truncated: boolean;
  originalChars: number;
}

/**
 * Procura onde começa a parte das matérias (conteúdo programático / objetos de avaliação).
 * Só considera títulos em CAIXA ALTA no começo de linha, para não confundir com tabelas de pontuação.
 * Devolve -1 se não achar nada depois do trecho inicial.
 */
function findContentStart(text: string, after: number): number {
  const patterns = [
    /\n\s*\d+(?:\.\d+)*\s+(?:DOS?\s+|DAS?\s+)?(?:OBJETOS?\s+DE\s+AVALIAÇÃO|CONTEÚDOS?\s+PROGRAMÁTICOS?|CONHECIMENTOS\b)/g,
    /\n\s*(?:ANEXO\s+[IVXLC]+\s*[-–—:]?\s*)?(?:DOS?\s+)?(?:OBJETOS?\s+DE\s+AVALIAÇÃO|CONTEÚDOS?\s+PROGRAMÁTICOS?)\b/g,
  ];
  let best = -1;
  for (const re of patterns) {
    re.lastIndex = after;
    const m = re.exec(text);
    if (m && (best === -1 || m.index < best)) best = m.index + 1; // +1 pula o "\n"
  }
  return best;
}

/**
 * Normaliza espaços/quebras de linha do texto extraído do PDF e corta no limite de caracteres.
 * Em editais longos, não manda só o começo: manda o começo + o trecho das matérias,
 * porque é lá que estão as informações que mais importam para o plano de estudos.
 */
export function prepareEditalText(
  raw: string,
  maxChars: number = MAX_EXTRACTION_CHARS,
): PreparedText {
  const normalized = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (normalized.length <= maxChars) {
    return {
      text: normalized,
      truncated: false,
      originalChars: normalized.length,
    };
  }

  const head = Math.min(HEAD_CHARS, Math.floor(maxChars * 0.25));
  const start = findContentStart(normalized, head);
  if (start !== -1) {
    const room = maxChars - head - OMITTED_MARK.length;
    const text =
      normalized.slice(0, head) +
      OMITTED_MARK +
      normalized.slice(start, start + room);
    return { text, truncated: true, originalChars: normalized.length };
  }

  return {
    text: normalized.slice(0, maxChars),
    truncated: true,
    originalChars: normalized.length,
  };
}
