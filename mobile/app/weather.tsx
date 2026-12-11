import { useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable, Modal, TextInput, ActivityIndicator, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Navigation, Search, X, Sun, Moon } from "lucide-react-native";
import { C, inkA } from "@/lib/theme";
import {
  useWeather, locateMe, savePlace, searchCities, canLocate, type Place, type CityResult,
  clockLabel, hourLabel, uvLabel, visibilityLabel, pressureLabel,
} from "@/lib/weather";
import { WeatherIcon } from "@/components/weather/WeatherIcon";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function WeatherScreen() {
  const router = useRouter();
  const { data: w, place, placeFetched, units, isLoading, error, refetch } = useWeather();
  const [picking, setPicking] = useState(false);
  const { width: winW, height: winH } = useWindowDimensions();
  const contentW = Math.min(winW, 560) - 56;

  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)"));

  // Date line at the place ("Thursday, December 10")
  const dateLine = w ? new Date(`${w.now.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) : "";
  const tempStr = w ? `${w.temp}°` : "";
  // As big as fits the width, like the reference (shrinks for "-12°" or "104°")
  const bigSize = Math.min(230, Math.floor(contentW / (tempStr.length <= 3 ? 1.5 : 2.05)));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 28, paddingTop: 22, paddingBottom: 34, width: "100%", maxWidth: 560, alignSelf: "center", flexGrow: 1, minHeight: winH - 40 }}
        showsVerticalScrollIndicator={false}>
        {/* Place + date, day/night mark, close */}
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }}>
          <Pressable onPress={() => setPicking(true)} hitSlop={6} style={{ flex: 1 }} accessibilityLabel="Change location">
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 22, color: C.text, letterSpacing: -0.5 }} numberOfLines={1}>
                {place?.name ?? "Weather"}
              </Text>
              <ChevronDown size={16} color={C.muted} />
            </View>
            {!!dateLine && <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted, marginTop: 4 }}>{dateLine}</Text>}
          </Pressable>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 18, paddingTop: 2 }}>
            {w ? (w.isDay ? <Sun size={28} color={C.text} strokeWidth={1.25} /> : <Moon size={28} color={C.text} strokeWidth={1.25} />) : null}
            <Pressable onPress={back} hitSlop={10} accessibilityLabel="Close">
              <X size={22} color={C.muted} strokeWidth={1.5} />
            </Pressable>
          </View>
        </View>

        {!placeFetched || (place && isLoading) ? (
          <ActivityIndicator color={C.muted} style={{ marginTop: 120 }} />
        ) : !place ? (
          <ChoosePlace onPicked={() => {}} />
        ) : error || !w ? (
          <View style={{ marginTop: 80 }}>
            <Text style={{ fontFamily: "Sora", fontSize: 14, color: C.muted }}>Weather is unavailable right now.</Text>
            <Pressable onPress={() => refetch()} style={{ marginTop: 14 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.text }}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ flex: 1, justifyContent: "space-between", paddingTop: 18 }}>
            {/* Giant temperature */}
            <Text accessibilityLabel={`${w.temp} degrees`}
              style={{ fontFamily: "Sora-Bold", fontSize: bigSize, lineHeight: bigSize * 0.98, color: C.text, letterSpacing: -bigSize * 0.07, marginLeft: -bigSize * 0.04 }}>
              {tempStr}
            </Text>

            {/* Hourly */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 16, marginHorizontal: -28, flexGrow: 0 }}
              contentContainerStyle={{ paddingHorizontal: 28, gap: 6 }}>
              {w.hours.map((h, i) => (
                <View key={h.time} style={{ width: 52, alignItems: "flex-start" }}>
                  <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted }}>{i === 0 ? "Now" : hourLabel(h.time)}</Text>
                  <View style={{ marginVertical: 9 }}><WeatherIcon code={h.code} isDay={h.isDay} size={28} color={C.text} /></View>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 16, color: C.text }}>{h.temp}°</Text>
                </View>
              ))}
            </ScrollView>

            {/* Details */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 28, rowGap: 22 }}>
              <Stat label="Sunrise" value={clockLabel(w.sunrise)} />
              <Stat label="Sunset" value={clockLabel(w.sunset)} />
              <Stat label="Feels like" value={`${w.feelsLike}°`} />
              <Stat label="Wind" value={`${w.windSpeed} ${units === "imperial" ? "mph" : "km/h"} ${w.windDir}`} />
              <Stat label="Humidity" value={`${w.humidity}%`} />
              <Stat label="Atmospheric pressure" value={pressureLabel(w.pressureHpa, units)} />
              <Stat label="Visibility" value={visibilityLabel(w.visibilityM, units)} />
              <Stat label="Ultraviolet" value={`${w.uv} ${uvLabel(w.uv)}`} />
            </View>

            {/* Next six days */}
            <View>
            <View style={{ flexDirection: "row", marginTop: 28, marginHorizontal: -4 }}>
              {w.days.slice(1, 7).map(d => (
                <View key={d.date} style={{ flex: 1, paddingHorizontal: 2 }}>
                  <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted }} numberOfLines={1}>{`${Number(d.date.slice(8, 10))} ${MONTHS[Number(d.date.slice(5, 7)) - 1]}`}</Text>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, letterSpacing: -0.5, color: C.text, marginTop: 5 }} numberOfLines={1} adjustsFontSizeToFit>{d.min}°/{d.max}°</Text>
                </View>
              ))}
            </View>

            <Text style={{ fontFamily: "Sora", fontSize: 10, color: C.faint, marginTop: 14 }}>Weather data by Open-Meteo.com</Text>
            </View>
          </View>
        )}
      </ScrollView>

      <PlaceSheet visible={picking} onClose={() => setPicking(false)} current={place ?? null} />
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ width: "50%", paddingRight: 8 }}>
      <Text style={{ fontFamily: "Sora", fontSize: 13, color: C.muted }} numberOfLines={1}>{label}</Text>
      <Text style={{ fontFamily: "Sora-Medium", fontSize: 22, color: C.text, marginTop: 5, letterSpacing: -0.4 }}>{value}</Text>
    </View>
  );
}

/** Location chooser: device location or a city search. Used inline (first visit) and in the sheet. */
function ChoosePlace({ onPicked }: { onPicked: () => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CityResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => { searchCities(q).then(setResults).catch(() => setResults([])); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const pick = async (p: Place) => {
    await savePlace(p);
    qc.setQueryData(["weather-place"], p);
    onPicked();
  };
  const locate = async () => {
    setBusy(true); setMsg(null);
    try { const p = await locateMe(); qc.setQueryData(["weather-place"], p); onPicked(); }
    catch (e: any) { setMsg(e?.message ?? "Couldn't find your location."); }
    finally { setBusy(false); }
  };

  return (
    <View style={{ marginTop: 28 }}>
      {canLocate && (
        <Pressable onPress={locate} disabled={busy}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: C.text, borderRadius: 999, paddingVertical: 14, opacity: pressed || busy ? 0.7 : 1 })}>
          {busy ? <ActivityIndicator color={C.bg} size="small" /> : <Navigation size={16} color={C.bg} />}
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: C.bg }}>Use my location</Text>
        </Pressable>
      )}
      {msg && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.danger, marginTop: 10 }}>{msg}</Text>}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 14, paddingHorizontal: 14, marginTop: 14 }}>
        <Search size={16} color={C.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search for a city" placeholderTextColor={C.muted} autoCorrect={false}
          style={{ flex: 1, paddingVertical: 13, fontFamily: "Sora", fontSize: 14, color: C.text, outlineStyle: "none" } as any} />
      </View>
      {results.map(r => (
        <Pressable key={`${r.lat},${r.lon}`} onPress={() => pick({ lat: r.lat, lon: r.lon, name: r.name, source: "search" })}
          style={({ pressed }) => ({ paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line, opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: C.text }}>{r.name}</Text>
          <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 2 }}>{r.detail}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function PlaceSheet({ visible, onClose, current }: { visible: boolean; onClose: () => void; current: Place | null }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: inkA(0.35) }} onPress={onClose} />
      <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 36, maxHeight: "80%", width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 20, color: C.text }}>Location</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close"><X size={20} color={C.text} /></Pressable>
        </View>
        {current && <Text style={{ fontFamily: "Sora", fontSize: 12, color: C.muted, marginTop: 4 }}>Now showing {current.name}</Text>}
        <ScrollView keyboardShouldPersistTaps="handled"><ChoosePlace onPicked={onClose} /></ScrollView>
      </View>
    </Modal>
  );
}
