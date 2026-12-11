/**
 * The name of an icon button, shown as a small label above it on hover or keyboard focus.
 * Put it inside an element with iconButtonClass(). Pass `hidden` when the button already has
 * a longer aria-label, so screen readers don't hear both. `below` for buttons at the top edge.
 */
export function IconTip({
  text,
  hidden,
  below,
}: {
  text: string;
  hidden?: boolean;
  below?: boolean;
}) {
  return (
    <span
      data-tip
      aria-hidden={hidden || undefined}
      className={`pointer-events-none absolute inset-x-0 z-20 mx-auto w-max max-w-48 rounded-lg ${below ? "top-full mt-1.5 -translate-y-1" : "bottom-full mb-1.5 translate-y-1"} bg-ocean px-2 py-1 text-center text-xs font-bold text-white opacity-0 shadow-md transition duration-150 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 motion-reduce:transition-none`}
    >
      {text}
    </span>
  );
}
