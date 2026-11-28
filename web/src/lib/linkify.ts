// Endereços de sites dentro de um texto (os avisos da prefeitura): viram links
// de verdade, sem montar HTML. Só http e https; "www." ganha o https://.

export type TextPart = { text: string; href?: undefined } | { text: string; href: string };

/**
 * O endereço começa no início do texto ou depois de algo que não é letra,
 * número, "@", "." ou "-" (nada de "abcwww.site.com" nem "nome@www.site.com")
 * e vai até um espaço, aspas (retas ou curvas), « », travessão ou < >. Sem
 * lookbehind, que quebra o Safari anterior ao 16.4: o que vem antes fica no
 * grupo 1.
 */
const URL_PATTERN = /(^|[^\p{L}\p{N}@./-])((?:https?:\/\/|www\.)[^\s<>"“”‘’«»—–]+)/giu;
/** O que fecha a frase ou a formatação do WhatsApp (*negrito*, _itálico_), não o endereço */
const TRAILING = /[.,;:!?'"»…*_~]$/;

/** O fecho sobra quando há mais deles que aberturas no endereço ("(veja site.com)") */
const unbalanced = (url: string, open: string, close: string) =>
  url.endsWith(close) && url.split(open).length < url.split(close).length;

/** Tira do fim o que é da frase: pontuação e o parêntese ou colchete que não foi aberto no endereço. */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    if (TRAILING.test(url) || unbalanced(url, "(", ")") || unbalanced(url, "[", "]")) url = url.slice(0, -1);
    else return url;
  }
}

function hrefOf(url: string): string | null {
  const candidate = /^www\./i.test(url) ? `https://${url}` : url;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    // Endereço sem ponto no nome ("https://x") não é um site
    return parsed.hostname.includes(".") ? parsed.href : null;
  } catch {
    return null;
  }
}

/** O texto em pedaços: os endereços com `href`, o resto como está. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimUrl(match[2]);
    const href = hrefOf(url);
    const start = (match.index ?? 0) + match[1].length;
    if (!href || url === "") continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: url, href });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
