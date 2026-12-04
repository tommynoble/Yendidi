// The tab bar's idle colour is a see-through brown (rgba). Where an icon's strokes overlap, a see-through stroke would double up and look
// darker than the other icons, so custom icons split the colour into a solid colour plus one opacity applied to the whole drawing.
export function splitColor(color: string): { solid: string; opacity: number } {
    const m = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
    if (!m) return { solid: color, opacity: 1 };
    return { solid: `rgb(${m[1]}, ${m[2]}, ${m[3]})`, opacity: m[4] === undefined ? 1 : parseFloat(m[4]) };
}
