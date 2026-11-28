// Endereços de sites dentro de um texto (os avisos da prefeitura): viram links
// de verdade, sem montar HTML. Só http e https; "www." ganha o https://.

export type TextPart = { text: string; href?: undefined } | { text: string; href: string };

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
/** Pontuação que fecha a frase, não o endereço ("veja em site.com.br.") */
const TRAILING = /[.,;:!?'"»…]$/;

/** Tira do fim o que é da frase: pontuação e o parêntese que não foi aberto no endereço. */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    if (TRAILING.test(url)) url = url.slice(0, -1);
    else if (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1);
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
    const url = trimUrl(match[0]);
    const href = hrefOf(url);
    const start = match.index ?? 0;
    if (!href || url === "") continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: url, href });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
