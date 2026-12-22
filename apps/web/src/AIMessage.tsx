import { Streamdown } from "streamdown";
import { createLowlight, common } from "lowlight";
import type { ReactNode } from "react";
const highlighter = createLowlight(common);
function tokens(
  nodes: ReturnType<typeof highlighter.highlight>["children"],
): ReactNode {
  return nodes.map((n, index) =>
    n.type === "text" ? (
      n.value
    ) : n.type === "element" ? (
      <span
        key={index}
        className={String(n.properties.className ?? "").replaceAll(",", " ")}
      >
        {tokens(n.children)}
      </span>
    ) : null,
  );
}
import { math } from "@streamdown/math";
import "katex/dist/katex.min.css";
import "streamdown/styles.css";
export default function AIMessage({
  text,
  running,
}: {
  text: string;
  running: boolean;
}) {
  return (
    <Streamdown
      plugins={{ math }}
      skipHtml
      rehypePlugins={[]}
      isAnimating={running}
      mode={running ? "streaming" : "static"}
      components={{
        pre: ({ children }) => (
          <pre className="rounded-lg p-3 bg-muted">{children}</pre>
        ),
        code: ({ children, className }) => {
          const lang = className?.match(/language-([\w-]+)/)?.[1];
          if (
            lang &&
            typeof children === "string" &&
            !running &&
            highlighter.registered(lang)
          ) {
            try {
              return (
                <code>
                  {tokens(highlighter.highlight(lang, children).children)}
                </code>
              );
            } catch {
              /* Plain text still renders if a grammar fails. */
            }
          }
          return <code>{children}</code>;
        },
        img: () => null,
        a: ({ href, children }) =>
          href?.match(/^#memo=[\w-]+$/) ? (
            <a href={href}>{children}</a>
          ) : href?.startsWith("https://") ? (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ) : (
            <span>{children}</span>
          ),
      }}
    >
      {text}
    </Streamdown>
  );
}
