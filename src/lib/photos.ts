import type { ImageMetadata } from 'astro';
import descriptions from '@/data/photo-descriptions.json';

const files = import.meta.glob<{ default: ImageMetadata }>('../assets/photography/*.webp', { eager: true });
export function photo(name: string) {
  const asset = files['../assets/photography/' + name + '.webp']?.default;
  if (!asset) throw new Error('Missing church photograph: ' + name);
  return { src: asset, alt: descriptions[name as keyof typeof descriptions] };
}
