import Link from "next/link";

export default function TembolWordmark({ large = false }: { large?: boolean }) {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-3 text-black dark:text-white"
      aria-label="Tembol · Kan"
    >
      <span
        aria-hidden="true"
        className={`aspect-[2500/891] bg-[url('/tembol-black.webp')] bg-contain bg-center bg-no-repeat dark:bg-[url('/tembol-white.webp')] ${large ? "w-36" : "w-20"}`}
      />
      <span className="border-l border-current pl-3 text-xs font-bold uppercase tracking-[0.14em]">
        Kan
      </span>
    </Link>
  );
}
