import { COVERS, type Cover } from "@/lib/plans";

/** A folder drawn in its colour (design: “Lesson plans”): a tab, a sheet peeking out, a lighter front. */
export function FolderArt({ color, className = "w-28" }: { color: Cover; className?: string }) {
  const c = COVERS[color];
  return (
    <span aria-hidden className={`relative block aspect-[112/86] ${className}`}>
      <span
        className="absolute start-0 top-0 h-[21%] w-[41%] rounded-t-lg"
        style={{ background: c }}
      />
      <span
        className="absolute inset-x-0 top-[12%] bottom-0 rounded-[4px_10px_10px_10px]"
        style={{ background: c }}
      />
      <span className="absolute inset-x-[7%] top-[21%] h-[23%] rounded-[5px] bg-white/90" />
      <span
        className="absolute inset-x-0 top-[33%] bottom-0 rounded-[10px]"
        style={{ background: `color-mix(in srgb, ${c} 62%, white)` }}
      />
    </span>
  );
}

/** A notebook cover in its colour, its spine on the inline end, the name on a white label. */
export function NotebookArt({
  name,
  color,
  className = "w-36",
}: {
  name: string;
  color: Cover;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`relative block aspect-[3/4] overflow-hidden rounded-xl shadow-[0_6px_16px_rgba(27,37,64,.16)] ${className}`}
      style={{ background: COVERS[color] }}
    >
      <span className="absolute inset-y-0 end-0 w-[9%] bg-black/15" />
      {name && (
        <span className="absolute start-[12%] end-[20%] top-[14%] line-clamp-3 rounded-lg bg-white px-2 py-1.5 text-start text-xs leading-snug font-bold text-ocean">
          {name}
        </span>
      )}
    </span>
  );
}
