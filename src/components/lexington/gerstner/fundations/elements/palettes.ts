export type Colors = [string, string, string, string];
export const palettes = {
  ember: ['#2a0014', '#ff0a6c', '#ff3d00', '#ffae00'],
  electric: ['#09122e', '#273ec7', '#376af5', '#a6cfff'],
} satisfies Record<string, Colors>;
export type Palette = keyof typeof palettes;
