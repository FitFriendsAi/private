/**
 * BALUNCE wordmark and "Ā" mark, traced from the brand logo so they stay sharp
 * at any size. The bar over the A is very slightly tilted, as in the original.
 */
import Svg, { Path } from "react-native-svg";

const BAR = "M304 122.5 L521 128 L520 178 L303 172.5 Z";
const A = "M283 440 L389 175 H434 L541 440 H483 L411.5 262 L341 440 Z";

export const LETTERS = [
  // B (the two counters are cut out by the even-odd fill rule)
  "M87 175 H167 C196 175 218 181 230 194 C241 206 247 222 247 242 C247 266 236 282 221 296 C252 306 270 332 270 366 C270 389 261 409 244 422 C228 434 207 440 180 440 H87 Z " +
  "M144 220 H155 C177 220 191 231 191 248 C191 266 175 278 155 278 H144 Z " +
  "M144 323 H169 C196 323 211 338 211 360 C211 383 194 396 168 396 H144 Z",
  A,
  BAR,
  // L
  "M583 175 H639 V383 H717 V440 H583 Z",
  // U
  "M779 175 H836 V337 C836 368 854 388 882 388 C911 388 929 368 929 337 V175 H986 V345 C986 404 944 443 882 443 C820 443 779 404 779 345 Z",
  // N
  "M1038 175 H1095 L1215.5 344 V175 H1271 V440 H1216 L1095 270 V440 H1038 Z",
  // C
  "M1522 190 C1498 179 1473 172 1446 172 C1370 172 1316 235 1316 310 C1316 385 1370 443 1446 443 C1472 443 1497 437 1522 428 V365 C1499 379 1474 388 1449 388 C1405 388 1376 355 1376 310 C1376 262 1406 229 1448 229 C1473 229 1498 240 1522 255 Z",
  // E
  "M1565 175 H1714 V228 H1623 V282 H1714 V333 H1623 V388 H1714 V440 H1565 Z",
];

export const WORDMARK_BOX = { x: 87, y: 120, w: 1627, h: 325 };
const MARK_BOX = { x: 283, y: 120, w: 258, h: 322 };

export function BalunceWordmark({ width, color = "#000000" }: { width: number; color?: string }) {
  const { x, y, w, h } = WORDMARK_BOX;
  return (
    <Svg width={width} height={(width * h) / w} viewBox={`${x} ${y} ${w} ${h}`} accessibilityLabel="Balunce">
      {LETTERS.map((d, i) => (
        <Path key={i} d={d} fill={color} fillRule="evenodd" />
      ))}
    </Svg>
  );
}

export function BalunceMark({ size, color = "#000000" }: { size: number; color?: string }) {
  const { x, y, w, h } = MARK_BOX;
  return (
    <Svg width={(size * w) / h} height={size} viewBox={`${x} ${y} ${w} ${h}`} accessibilityLabel="Balunce">
      <Path d={A} fill={color} />
      <Path d={BAR} fill={color} />
    </Svg>
  );
}
