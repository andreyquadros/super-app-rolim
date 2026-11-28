import { Fragment } from "react";
import { splitLinks } from "@/lib/linkify";
import classes from "./LinkedText.module.css";

/**
 * Texto com os endereços de sites clicáveis (abrem em outra aba, o que o
 * leitor de tela anuncia). O resto do texto, quebras de linha inclusive,
 * fica como veio.
 */
export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((part, index) =>
        part.href ? (
          <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className={classes.link}>
            {part.text}
            <span className="visually-hidden"> (abre em outra aba)</span>
          </a>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
