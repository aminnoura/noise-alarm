import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/** The app mark: a calm circle holding a sound equalizer, with fading sound waves. */
export function Logo({ size = 96, rounded = true }: { size?: number; rounded?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Defs>
        <LinearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#7B6CFF" />
          <Stop offset="1" stopColor="#4330D9" />
        </LinearGradient>
      </Defs>
      <Rect width={1024} height={1024} rx={rounded ? 230 : 0} fill="url(#bg)" />
      <LogoMark />
    </Svg>
  );
}

export function LogoMark({ barColor = '#5B4CF0', fg = '#FFFFFF' }: { barColor?: string; fg?: string }) {
  const bars = [
    { x: 372, h: 130 },
    { x: 442, h: 240 },
    { x: 512, h: 340 },
    { x: 582, h: 240 },
    { x: 652, h: 130 },
  ];
  return (
    <>
      <Path d="M122 287 A450 450 0 0 0 122 737" stroke={fg} strokeOpacity={0.35} strokeWidth={40} strokeLinecap="round" fill="none" />
      <Path d="M902 287 A450 450 0 0 1 902 737" stroke={fg} strokeOpacity={0.35} strokeWidth={40} strokeLinecap="round" fill="none" />
      <Path d="M209 300 A370 370 0 0 0 209 724" stroke={fg} strokeOpacity={0.7} strokeWidth={40} strokeLinecap="round" fill="none" />
      <Path d="M815 300 A370 370 0 0 1 815 724" stroke={fg} strokeOpacity={0.7} strokeWidth={40} strokeLinecap="round" fill="none" />
      <Circle cx={512} cy={512} r={290} fill={fg} />
      {bars.map((b) => (
        <Rect key={b.x} x={b.x - 22} y={512 - b.h / 2} width={44} height={b.h} rx={22} fill={barColor} />
      ))}
      <Circle cx={735} cy={300} r={62} fill="#FFB020" stroke={fg} strokeWidth={18} />
    </>
  );
}
