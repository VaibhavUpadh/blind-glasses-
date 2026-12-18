"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface Position {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
}

export function useGeolocation() {
  const [position, setPosition] = useState<Position | null>(null);
  const [watching, setWatching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchId = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (watchId.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId.current);
    }
    watchId.current = null;
    setWatching(false);
  }, []);

  const start = useCallback(() => {
    setError(null);
    if (!("geolocation" in navigator)) {
      setError("Geolocation is not supported by this browser.");
      return;
    }
    if (watchId.current !== null) return;

    watchId.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setPosition({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
          speed: coords.speed,
        });
        setError(null);
        setWatching(true);
      },
      (geoError) => {
        setError(geoError.message || "Unable to read your location.");
        if (geoError.code === geoError.PERMISSION_DENIED) stop();
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
    );
    setWatching(true);
  }, [stop]);

  useEffect(() => () => stop(), [stop]);

  return { position, watching, error, start, stop };
}
