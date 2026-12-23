import type { PublicGrid } from "./shared-note";
import { widgetText } from "@luma/contracts";
import { shareLanguage } from "@luma/contracts/share-language";
import type { Block } from "@luma/contracts";
import { html } from "hono/html";

// Render a fixed set of nodes. Private references never resolve on this route.
export function publicNote(
  b: Block,
  english: boolean,
  maps?: Map<string, import("@luma/contracts").PublicMap>,
  grids?: Map<string, PublicGrid>,
): ReturnType<typeof html> {
  if (b.type === "noteWidget")
    return html`<p>${widgetText(b.attrs?.widget)}</p>`;
  const data = maps?.get(String(b.attrs?.block_id));
  if (data && (b.type === "placeMap" || b.type === "resourceEmbed"))
    return html`<div
      class="published-map"
      data-places="${JSON.stringify(data)}"
    ></div>`;
  if (b.type === "resourceEmbed" && grids) {
    const grid = grids.get(String(b.attrs?.block_id));
    return grid
      ? html`<section
          class="shared-grid"
          data-grid="${JSON.stringify(grid)}"
        ></section>`
      : html``;
  }
  if (b.type === "placeMap")
    return grids
      ? html``
      : html`<small>${shareLanguage(english)("私有地图")}</small>`;
  if (b.type === "resourceEmbed")
    return html`<small>${shareLanguage(english)("私有引用")}</small>`;
  if (b.type === "text") {
    let text = html`${b.text ?? ""}`;
    for (const mark of b.marks ?? []) {
      switch (mark.type) {
        case "bold":
          text = html`<strong>${text}</strong>`;
          break;
        case "italic":
          text = html`<em>${text}</em>`;
          break;
        case "underline":
          text = html`<u>${text}</u>`;
          break;
        case "strike":
          text = html`<s>${text}</s>`;
          break;
        case "highlight":
          text = html`<mark>${text}</mark>`;
          break;
        case "code":
          text = html`<code>${text}</code>`;
          break;
        case "link": {
          const href = mark.attrs?.href;
          if (typeof href === "string" && /^https?:\/\//i.test(href))
            text = html`<a href="${href}" rel="noopener noreferrer nofollow"
              >${text}</a
            >`;
          break;
        }
      }
    }
    return text;
  }
  const body = html`${b.content?.map((n) => publicNote(n, english, maps, grids)) ?? []}`;
  switch (b.type) {
    case "heading":
      switch (b.attrs?.level) {
        case 1:
          return html`<h1>${body}</h1>`;
        case 2:
          return html`<h2>${body}</h2>`;
        case 3:
          return html`<h3>${body}</h3>`;
        case 4:
          return html`<h4>${body}</h4>`;
        case 5:
          return html`<h5>${body}</h5>`;
        default:
          return html`<h6>${body}</h6>`;
      }
    case "table":
      return html`<div class="table-scroll">
        <table>
          <tbody>
            ${body}
          </tbody>
        </table>
      </div>`;
    case "tableRow":
      return html`<tr>
        ${body}
      </tr>`;
    case "tableHeader":
      return html`<th>${body}</th>`;
    case "tableCell":
      return html`<td>${body}</td>`;
    case "callout":
      return html`<aside>${body}</aside>`;
    case "details":
      return b.attrs?.open
        ? html`<details open>${body}</details>`
        : html`<details>${body}</details>`;
    case "detailsSummary":
      return html`<summary>${body}</summary>`;
    case "paragraph":
      return html`<p>${body}</p>`;
    case "blockquote":
      return html`<blockquote>${body}</blockquote>`;
    case "codeBlock":
      return html`<pre><code>${body}</code></pre>`;
    case "hardBreak":
      return html`<br />`;
    case "horizontalRule":
      return html`<hr />`;
    case "taskList":
      return html`<ul class="tasks">
        ${body}
      </ul>`;
    case "taskItem":
      return html`<li class="${b.attrs?.checked ? "done" : "pending"}">
        <span class="box">${b.attrs?.checked ? "☑" : "☐"}</span>${body}
      </li>`;
    case "bulletList":
      return html`<ul>
        ${body}
      </ul>`;
    case "orderedList":
      return html`<ol start="${Number(b.attrs?.start) || 1}">
        ${body}
      </ol>`;
    case "listItem":
      return html`<li>${body}</li>`;
    default:
      return body;
  }
}
