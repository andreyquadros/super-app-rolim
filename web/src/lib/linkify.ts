// Endereços de sites dentro de um texto (os avisos da prefeitura): viram links
// de verdade, sem montar HTML. Só http e https; "www." ganha o https://.

export type TextPart = { text: string; href?: undefined } | { text: string; href: string };

/**
 * O endereço começa no início do texto ou depois de algo que não é letra,
 * número, "@" ou "/" (nada de "abcwww.site.com" nem "nome@www.site.com"; mas
 * "site...https://…" e "-https://…" valem) e vai até um espaço, aspas (retas
 * ou curvas), « », travessão ou < >. Sem lookbehind, que quebra o Safari
 * anterior ao 16.4: o que vem antes fica no grupo 1.
 */
const URL_PATTERN = /(^|[^\p{L}\p{N}@/])((?:https?:\/\/|www\.)[^\s<>"“”‘’«»—–]+)/giu;
/** Pontuação que fecha a frase, não o endereço ("veja em site.com.br.") */
const TRAILING = /[.,;:!?'"»…]$/;
/** Formatação do WhatsApp: só sai do fim se também abriu antes do endereço ("*site.com*") */
const FORMATTING = new Set(["*", "_", "~"]);

/** O fecho sobra quando há mais deles que aberturas no endereço ("(veja site.com)") */
const unbalanced = (url: string, open: string, close: string) =>
  url.endsWith(close) && url.split(open).length < url.split(close).length;

/**
 * As marcas de formatação abertas na linha antes do endereço (número ímpar
 * delas): "*Inscrições: https://…*" abriu o negrito lá no começo da frase.
 */
function openFormatting(text: string, start: number): Set<string> {
  const line = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
  return new Set([...FORMATTING].filter((mark) => (line.split(mark).length - 1) % 2 === 1));
}

/**
 * Tira do fim o que é da frase: pontuação, o parêntese ou colchete que não foi
 * aberto no endereço e a formatação aberta antes dele (`open`). Um "_" do
 * próprio endereço ("youtu.be/AbCdEfGhIj_") fica.
 */
function trimUrl(raw: string, open: Set<string>): string {
  let url = raw;
  for (;;) {
    const closesFormatting = open.has(url.slice(-1));
    if (TRAILING.test(url) || closesFormatting || unbalanced(url, "(", ")") || unbalanced(url, "[", "]")) url = url.slice(0, -1);
    else return url;
  }
}

function hrefOf(url: string): string | null {
  const candidate = /^www\./i.test(url) ? `https://${url}` : url;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    // "joao.www.silva@gmail.com" daria um link para o gmail.com: endereço com usuário não é aviso de site
    if (parsed.username !== "" || parsed.password !== "") return null;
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
    const start = (match.index ?? 0) + match[1].length;
    const url = trimUrl(match[2], openFormatting(text, start));
    const href = hrefOf(url);
    if (!href || url === "") continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: url, href });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
