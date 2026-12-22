import { diffChars } from "diff";
export function TextDiff({
  before,
  after,
  signs = false,
}: {
  before: string;
  after: string;
  signs?: boolean;
}) {
  const changes = diffChars(before, after, { timeout: 60 }) ?? [
    { removed: true, added: false, value: before },
    { added: true, removed: false, value: after },
  ];
  return (
    <>
      {changes.map((s, i) => (
        <span
          key={i}
          className={
            s.added
              ? "bg-green-500/20"
              : s.removed
                ? "bg-red-500/20 line-through"
                : ""
          }
        >
          {signs && (s.added ? "+ " : s.removed ? "− " : "")}
          {s.value}
        </span>
      ))}
    </>
  );
}
