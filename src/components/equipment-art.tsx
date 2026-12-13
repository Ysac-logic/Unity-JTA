"use client";

// Ilustrações vetoriais dos equipamentos; máquinas mostram o GIF do ExerciseDB (Option.gif).
import { useState } from "react";
import type { Option } from "@/lib/onboarding";

const plate = (x: number) => `M${x} 16v16M${x + (x < 24 ? 4 : -4)} 19v10`;

const ART: Record<string, string> = {
  bench: "M8 26h32M13 26v12M35 26v12M9 38h8M31 38h8",
  incline: "M10 14l12 18h18M16 38l6-6M36 32v6M12 38h8M32 38h8",
  benchrack: "M10 8v32M38 8v32M10 14h28M7 11v6M41 11v6M14 30h20M17 30v10M31 30v10",
  barbell: `M4 24h40${plate(8)}${plate(40)}`,
  ezbar: `M4 24h12l4-4 4 6 4-6 4 4h12${plate(8)}${plate(40)}`,
  hexbar: "M4 24h8l6-10h12l6 10h8M12 24l6 10h12l6-10M8 18v12M40 18v12",
  rack: "M11 6v36M37 6v36M11 8h26M7 42h8M33 42h8M5 22h38M8 17v10M40 17v10",
  cable: "M12 6v36M12 8h20M32 8v8M8 42h16M32 16a2 2 0 110 4 2 2 0 010-4M32 20v10M26 32h12M17 22h6v14h-6z",
  crossover: "M6 8v34M42 8v34M6 8h36M10 12l12 14M38 12L26 26M19 28h6M23 28h6M3 42h8M37 42h8",
  press: "M12 10v22h14M12 32v10M26 32v10M8 42h24M12 18h16l10-8M36 6l6 8M18 12a3 3 0 110-6 3 3 0 010 6",
  row: "M6 36h36M10 36v6M38 36v6M14 36v-6h8M38 36V14M38 18H22M22 14v8",
  pullup: "M10 8v34M38 8v34M6 10h36M18 10v6M30 10v6M6 42h8M34 42h8M16 30h6M26 30h6",
  scott: "M12 16l16 8-3 7-16-8zM24 30v12M17 42h16M32 14l8 8M30 18l8-8M10 34h10M15 34v8",
  legpress: "M6 40h36M10 40l22-24M26 8l14 16M30 12l-8 9M8 32l8 6",
  legmachine: "M10 12v18h16M10 30v12M26 30v12M6 42h24M26 30l12 8M38 34a4 4 0 110 8 4 4 0 010-8",
  calf: "M14 8h20M24 8v14M16 22h16M12 36h24v6H12zM18 22v8M30 22v8",
  wheel: "M24 14a14 14 0 110 28 14 14 0 010-28M24 24a4 4 0 110 8 4 4 0 010-8M8 28h32",
  mat: "M6 34h28M6 34l8-14h28L34 34M34 34a5 5 0 105-8",
  treadmill: "M6 38h30a4 4 0 000-8H8M36 30L30 10h10M10 38v4M34 38v4",
  bike: "M13 26a8 8 0 110 16 8 8 0 010-16M35 30a6 6 0 110 12 6 6 0 010-12M13 34l10-12h12v14M23 22l-3-8h-5M35 22l4-10h-5",
  elliptical: "M12 28a8 8 0 110 16 8 8 0 010-16M12 36l24 4M20 36L28 8M28 40L34 12M24 8h8M30 12h8",
  stairs: "M6 42h8v-8h8v-8h8v-8h12M42 18v24H14M30 6l10 6",
  rope: "M10 8v8M38 8v8M10 16c0 36 28 36 28 0",
  band: "M24 8c12 0 16 10 16 16s-6 16-16 16S8 32 8 24 12 8 24 8M24 14c7 0 10 6 10 10s-4 10-10 10-10-6-10-10 3-10 10-10",
  kettlebell: "M18 18v-4a6 6 0 0112 0v4M18 18c-6 3-8 8-8 13 0 4 2 8 5 11h18c3-3 5-7 5-11 0-5-2-10-8-13z",
  trx: "M24 4v8M24 12L14 34M24 12l10 22M9 34h10l-5 8zM29 34h10l-5 8z",
  ball: "M24 8a16 16 0 110 32 16 16 0 010-32M12 14c8 6 16 6 24 0M12 34c8-6 16-6 24 0",
  peckdeck: "M24 8v34M16 42h16M18 28h12M24 16c-4-6-12-4-14 2l4 8M24 16c4-6 12-4 14 2l-4 8",
  shoulderpress: "M16 20v18h16V20M12 42h24M16 20L10 8M32 20l6-12M5 8h10M33 8h10M24 18a3 3 0 110-6 3 3 0 010 6",
  lateral: "M24 10v32M16 42h16M24 20L8 26M24 20l16 6M5 22v8M43 22v8M18 32h12",
  rowmachine: "M36 8v34M30 42h12M8 30h12v12M24 14v16M24 22h12M24 22l-12-4M12 14v8",
  abmachine: "M12 42h24M16 42V28h14M30 28V10M30 14c-8 0-14 4-14 12M12 22h8",
  graviton: "M12 6v36M36 6v36M8 10h32M18 10v6M30 10v6M16 30h16M24 30v8M8 42h32",
  cage: "M8 6v36M16 10v32M32 10v32M40 6v36M8 6h32M16 10h16M6 22h36M16 34h16",
  hack: "M8 42h32M12 42L30 8M20 42L38 8M18 22l14 8M30 8h8M32 40h10v-6",
  glute: "M8 42h30M12 42V18h14M26 18v14M26 32l14-8M40 18v12",
  abductor: "M24 8v20M16 28h16M20 28L8 42M28 28l12 14M10 30L6 34M38 30l4 4",
  adductor: "M24 8v20M16 28h16M18 28l4 14M30 28l-4 14M6 34h10M32 34h10M12 30l4 4-4 4M36 30l-4 4 4 4",
  lyingcurl: "M6 24h30M10 24v16M30 24v16M36 24c6 0 6-12 0-12M36 12a4 4 0 100 .1M6 40h30",
  seatedcalf: "M10 20h16M12 20v22M26 20v10h12M34 22h10M38 30v12M32 42h12",
  curlmachine: "M14 18l14 10-4 6-12-8zM24 34v8M16 42h20M28 28l12-14M36 10l8 8",
  dumbbell: "M16 24h16M10 14v20M16 17v14M32 17v14M38 14v20M6 20v8M42 20v8",
  plates: "M18 10a14 14 0 110 28 14 14 0 010-28M18 20a4 4 0 110 8 4 4 0 010-8M28 12a14 14 0 010 24",
  none: "M24 8a16 16 0 110 32 16 16 0 010-32M13 13l22 22",
};

export function EquipmentArt({ option, className = "size-12" }: { option: Option; className?: string }) {
  const [gifFailed, setGifFailed] = useState(false);
  if (option.gif && !gifFailed) {
    return (
      <span className="block aspect-square w-full max-w-32 overflow-hidden rounded-lg bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://static.exercisedb.dev/media/${option.gif}.gif`} alt="" loading="lazy" decoding="async" width={128} height={128} onError={() => setGifFailed(true)} className="size-full object-contain" />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  if (option.img) return <img src={option.img} alt="" loading="lazy" className={`${className} rounded-lg object-cover`} />;
  if (!option.art) return null;
  return (
    <svg aria-hidden viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={ART[option.art] ?? ART.dumbbell} />
    </svg>
  );
}
