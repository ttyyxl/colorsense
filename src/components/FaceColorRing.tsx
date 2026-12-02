"use client";

interface FaceColorRingProps {
  imageSrc: string;
  colors: string[];
}

function polarPoint(angle: number, radius: number): [number, number] {
  const radians = (angle - 90) * (Math.PI / 180);
  return [50 + radius * Math.cos(radians), 50 + radius * Math.sin(radians)];
}

function sectorPath(startAngle: number, endAngle: number): string {
  const outerStart = polarPoint(startAngle, 49);
  const outerEnd = polarPoint(endAngle, 49);
  const innerEnd = polarPoint(endAngle, 37);
  const innerStart = polarPoint(startAngle, 37);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${outerStart[0]} ${outerStart[1]}`,
    `A 49 49 0 ${largeArc} 1 ${outerEnd[0]} ${outerEnd[1]}`,
    `L ${innerEnd[0]} ${innerEnd[1]}`,
    `A 37 37 0 ${largeArc} 0 ${innerStart[0]} ${innerStart[1]}`,
    "Z",
  ].join(" ");
}

export function FaceColorRing({ imageSrc, colors }: FaceColorRingProps) {
  const ringColors = colors.filter(Boolean).slice(0, 12);
  if (!ringColors.length) return null;

  return (
    <div className="w-full">
      <svg viewBox="0 0 100 100" role="img" aria-label="围绕人脸的专属推荐色环" className="h-auto w-full overflow-visible">
        <defs>
          <clipPath id="face-color-ring-clip">
            <circle cx="50" cy="50" r="35" />
          </clipPath>
        </defs>
        {ringColors.map((color, index) => {
          const segment = 360 / ringColors.length;
          const gap = Math.min(2.5, segment * 0.12);
          const start = index * segment + gap / 2;
          const end = (index + 1) * segment - gap / 2;
          return <path key={`${color}-${index}`} d={sectorPath(start, end)} fill={color} />;
        })}
        <circle cx="50" cy="50" r="35.5" fill="white" />
        <image
          href={imageSrc}
          x="15"
          y="15"
          width="70"
          height="70"
          preserveAspectRatio="xMidYMid slice"
          clipPath="url(#face-color-ring-clip)"
        />
      </svg>
      <p className="mt-2 whitespace-nowrap text-center text-[9px] font-semibold tracking-[0.08em] text-[#667694]">MY BEST COLORS</p>
    </div>
  );
}
