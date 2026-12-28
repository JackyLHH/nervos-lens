export const ink = {
  black: "#1d1c18", muted: "#605d52", red: "#ab321e", green: "#206b57",
  rule: "#c8c0af", paper: "#faf6eb", blue: "#365f80", neutral: "#aea490",
} as const;

type TextStyle = {
  color?: string; face?: "serif" | "sans" | "mono"; weight?: number;
  align?: "left" | "center" | "right"; max?: number;
};
const fonts = {
  serif: "Newsreader, Georgia, serif", sans: "Arial, sans-serif", mono: '"SFMono-Regular", Consolas, monospace',
};

export function pen(ctx: CanvasRenderingContext2D, w: number, h: number) {
  return {
    ctx, w, h,
    text(value: string, x: number, y: number, size: number, options: TextStyle = {}) {
      const { color = ink.black, face = "sans", weight = 500, align = "left", max } = options;
      ctx.font = weight + " " + size + "px " + fonts[face];
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      if (max !== undefined && ctx.measureText(value).width > max) {
        const units = Array.from(value);
        let a = 0, b = units.length;
        while (a + 1 < b) {
          const mid = (a + b) >>> 1;
          if (ctx.measureText(units.slice(0, mid).join("") + "…").width <= max) a = mid;
          else b = mid;
        }
        value = units.slice(0, a).join("").trimEnd() + "…";
      }
      ctx.fillText(value, x, y);
    },
    rect(x: number, y: number, width: number, height: number, color: string) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, width, height);
    },
    line(x1: number, y1: number, x2: number, y2: number, color: string = ink.rule, width = 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    },
  };
}
export type Pen = ReturnType<typeof pen>;
