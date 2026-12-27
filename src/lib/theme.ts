import { useColorScheme } from 'react-native';

export type Palette = {
  bg: string;
  card: string;
  text: string;
  muted: string;
  border: string;
  primary: string;
  primarySoft: string;
  onPrimary: string;
  accent: string;
  danger: string;
  success: string;
  track: string;
};

const light: Palette = {
  bg: '#F5F4FB',
  card: '#FFFFFF',
  text: '#17152E',
  muted: '#6C6985',
  border: '#E5E2F1',
  primary: '#5B4CF0',
  primarySoft: '#ECE9FF',
  onPrimary: '#FFFFFF',
  accent: '#FFB020',
  danger: '#E5484D',
  success: '#22A06B',
  track: '#E9E7F4',
};

const dark: Palette = {
  bg: '#0F0E1A',
  card: '#1A1830',
  text: '#F2F1FA',
  muted: '#A19EBB',
  border: '#2B2848',
  primary: '#8B7DFF',
  primarySoft: '#2A2550',
  onPrimary: '#0F0E1A',
  accent: '#FFC24D',
  danger: '#FF6B6F',
  success: '#3DD68C',
  track: '#2A2745',
};

export function useTheme(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export function useIsDark(): boolean {
  return useColorScheme() === 'dark';
}
