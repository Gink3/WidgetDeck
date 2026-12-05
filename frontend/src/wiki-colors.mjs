// Inline text colors are the sole author-controlled CSS property we render.
import { defaultSchema } from 'rehype-sanitize';
const names = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor inherit').split(' '));
const number = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
function channel(value, maximum) {
  const percent = value.endsWith('%'), raw = percent ? value.slice(0,-1) : value;
  if (!number.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= (percent ? 100 : maximum) ? {n,percent} : null;
}
export function textColor(value) {
  if (typeof value !== 'string' || value.length > 128) return null;
  const color = value.trim().toLowerCase();
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(color) || names.has(color)) return color;
  const match = /^(rgb|rgba|hsl|hsla)\(([^()]*)\)$/.exec(color);
  if (!match) return null;
  const [,kind,body] = match, values = body.split(',').map(v=>v.trim()), alpha = kind.endsWith('a');
  if (values.length !== (alpha ? 4 : 3)) return null;
  let result;
  if (kind.startsWith('rgb')) {
    const channels = values.slice(0,3).map(v=>channel(v,255));
    if (channels.some(v=>!v) || channels.some(v=>v.percent!==channels[0].percent)) return null;
    result = channels.map(v=>v.n+(v.percent?'%':''));
  } else {
    const hue = values[0].replace(/deg$/,''), saturation = channel(values[1],100), lightness = channel(values[2],100);
    if (!number.test(hue) || !Number.isFinite(Number(hue)) || !saturation?.percent || !lightness?.percent) return null;
    result = [((Number(hue)%360)+360)%360, saturation.n+'%', lightness.n+'%'];
  }
  if (alpha) {
    const a = channel(values[3],1); if (!a) return null;
    result.push(a.percent ? a.n/100 : a.n);
  }
  return kind+'('+result.join(', ')+')';
}
// Normalize before sanitization. No arbitrary CSS, variables, URLs or layout styles.
export default function rehypeTextColors() {
  return tree => {
    function visit(node) {
      if (node.type === 'element' && node.properties?.style !== undefined) {
        const style = node.properties.style; delete node.properties.style;
        if (node.tagName === 'span' && typeof style === 'string') {
          let color = null;
          for (const declaration of style.split(';')) {
            const match = /^\s*color\s*:\s*(.*?)\s*$/i.exec(declaration);
            const valid = match && textColor(match[1]);
            if (valid) color = valid;
          }
          if (color) node.properties.style = 'color: '+color;
        }
      }
      for (const child of node.children || []) visit(child);
    }
    visit(tree);
  };
}
export const textColorSchema = {
  ...defaultSchema,
  attributes: {...defaultSchema.attributes, span: [
    ...(defaultSchema.attributes?.span || []),
    ['style', /^color: (?:#[0-9a-f]{3,8}|[a-z]+|(?:rgb|rgba|hsl|hsla)\([0-9e.,%\s+-]+\))$/],
  ]},
};
