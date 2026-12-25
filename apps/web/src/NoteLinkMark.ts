import { Mark } from "@tiptap/react";
import { noteLinkSchema } from "@luma/contracts";

// Store IDs, never a mutable title/path. HTML attributes are strictly validated
// and the public note renderer emits only the author-visible link label.
export const NoteLinkMark = Mark.create({
  name: "noteLink",
  priority: 1001,
  inclusive: false,
  excludes: "link noteLink",
  addAttributes: () => ({
    target: { default: null, rendered: false },
    targetBlock: { default: null, rendered: false },
  }),
  parseHTML() {
    return [
      {
        tag: "a[data-luma-note-link]",
        priority: 1001,
        getAttrs(el) {
          const target = el.getAttribute("data-luma-note-link");
          const targetBlock = el.getAttribute("data-luma-note-block");
          const parsed = noteLinkSchema.safeParse({
            target,
            ...(targetBlock ? { targetBlock } : {}),
          });
          return parsed.success ? parsed.data : false;
        },
      },
    ];
  },
  renderHTML({ mark }) {
    const parsed = noteLinkSchema.safeParse({
      target: mark.attrs.target,
      ...(mark.attrs.targetBlock
        ? { targetBlock: mark.attrs.targetBlock }
        : {}),
    });
    if (!parsed.success) return ["span", {}, 0];
    const { target, targetBlock } = parsed.data;
    return [
      "a",
      {
        href: "#" + target + (targetBlock ? "/block/" + targetBlock : ""),
        "data-luma-note-link": target,
        ...(targetBlock ? { "data-luma-note-block": targetBlock } : {}),
        class: "luma-note-link",
      },
      0,
    ];
  },
  renderMarkdown(node, helpers) {
    const target = node.attrs?.target;
    const block = node.attrs?.targetBlock;
    const label = helpers.renderChildren(node.content ?? []);
    const parsed = noteLinkSchema.safeParse({
      target,
      ...(block ? { targetBlock: block } : {}),
    });
    return parsed.success
      ? "[" +
          label.replace(/[\[\]]/g, "") +
          "](luma://resource/" +
          parsed.data.target +
          (parsed.data.targetBlock ? "/block/" + parsed.data.targetBlock : "") +
          ")"
      : label;
  },
});
