import { Sun, Moon, Cloud, CloudSun, CloudMoon, CloudFog, CloudDrizzle, CloudRain, CloudSnow, CloudLightning } from "lucide-react-native";
import { weatherKind } from "@/lib/weather";

/** Thin line icon for a WMO weather code, with day and night variants. */
export function WeatherIcon({ code, isDay = true, size = 24, color, strokeWidth = 1.25 }: {
  code: number; isDay?: boolean; size?: number; color: string; strokeWidth?: number;
}) {
  const p = { size, color, strokeWidth };
  switch (weatherKind(code)) {
    case "clear":   return isDay ? <Sun {...p} /> : <Moon {...p} />;
    case "partly":  return isDay ? <CloudSun {...p} /> : <CloudMoon {...p} />;
    case "fog":     return <CloudFog {...p} />;
    case "drizzle": return <CloudDrizzle {...p} />;
    case "rain":    return <CloudRain {...p} />;
    case "snow":    return <CloudSnow {...p} />;
    case "storm":   return <CloudLightning {...p} />;
    default:        return <Cloud {...p} />;
  }
}
