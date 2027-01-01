import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// 100% keyless, verified HTTP 200 public map tiles (ZERO "API KEY REQUIRED" watermarks!)
const TILE_LAYERS = {
  dark: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
    className: 'rc-osm-dark-tiles',
  },
  light: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
    className: '',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
    className: '',
    labelsUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  },
  terrain: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data &copy; OpenStreetMap, SRTM | &copy; OpenTopoMap',
    maxZoom: 17,
    className: '',
  },
};

const OPEN_RAILWAY_MAP_URL = 'https://tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png';

function buildStationIcon(status, isTerminal) {
  const color =
    status === 'completed'
      ? '#10b981'
      : status === 'current'
      ? '#f59e0b'
      : isTerminal
      ? '#38bdf8'
      : '#94a3b8';
  const size = isTerminal || status === 'current' ? 16 : 11;
  return L.divIcon({
    className: 'rc-map-station-icon',
    html: `<span style="
      display:block;
      width:${size}px;
      height:${size}px;
      border-radius:50%;
      background:${color};
      border:2.5px solid #0f172a;
      box-shadow:0 0 ${status === 'current' ? '14px' : '8px'} ${color};
    "></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function buildTrainIcon(bearing = 0, color = '#10b981', title = 'Train position') {
  const rot = typeof bearing === 'number' && !Number.isNaN(bearing) ? Math.round(bearing) : 0;
  return L.divIcon({
    className: 'rc-map-train-icon',
    html: `
      <div class="rc-train-marker-wrap">
        <div class="rc-train-marker-pulse" style="border-color:${color}"></div>
        <div class="rc-train-marker-core" style="background:${color}; transform: rotate(${rot}deg);" title="${title}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3l6 15-6-3-6 3 6-15z" />
          </svg>
        </div>
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

function buildPopupHtml(stop) {
  const delayBadge =
    typeof stop.delayMinutes === 'number'
      ? stop.delayMinutes > 0
        ? `<span style="color:#fda4af;font-weight:600;">+${stop.delayMinutes} min late</span>`
        : `<span style="color:#6ee7b7;font-weight:600;">On Time</span>`
      : '';
  const platformLine = stop.platform
    ? `<div style="margin-top:4px;font-size:12px;"><strong>Platform (Live):</strong> PF ${stop.platform}</div>`
    : stop.usualPlatform
    ? `<div style="margin-top:4px;font-size:12px;"><strong>Usual Platform:</strong> PF ${stop.usualPlatform} <span style="opacity:0.7;">(verify at station)</span></div>`
    : '';
  const actualLine =
    stop.actualArrival || stop.actualDeparture
      ? `<div style="margin-top:4px;font-size:12px;"><strong>Actual:</strong> ${stop.actualArrival || '—'} / ${stop.actualDeparture || '—'}</div>`
      : '';

  return `
    <div style="font-family:'Plus Jakarta Sans',sans-serif;min-width:195px;">
      <div style="font-weight:700;font-size:14px;margin-bottom:2px;">${stop.station}</div>
      <div style="font-size:11px;opacity:0.75;margin-bottom:6px;">
        ${stop.stationCode ? `${stop.stationCode} · ` : ''}Day ${stop.day} · ${stop.distanceFromOrigin} km
      </div>
      <div style="font-size:12px;">
        <strong>Scheduled:</strong> ${stop.scheduledArrival || 'Origin'} / ${stop.scheduledDeparture || 'Dest'}
      </div>
      ${actualLine}
      ${platformLine}
      ${delayBadge ? `<div style="margin-top:5px;font-size:12px;">${delayBadge}</div>` : ''}
    </div>
  `;
}

const LiveTrainMap = ({
  tracking,
  mapStyle = 'dark', // dark | light | satellite | terrain
  showRailTracks = true,
  deviceGps = null,
  focusedStop,
  fitTrigger,
  centerTrainTrigger,
}) => {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const labelsRef = useRef(null);
  const railOverlayRef = useRef(null);
  const routeLayerRef = useRef(null);
  const stationMarkersRef = useRef(new Map());
  const trainMarkerRef = useRef(null);
  const gpsMarkerRef = useRef(null);
  const prevPosRef = useRef(null);
  const animFrameRef = useRef(null);
  const lastTrainNoRef = useRef(null);

  const stopsWithCoords = useMemo(() => {
    const stops = tracking?.stops || [];
    return stops.filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number');
  }, [tracking]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [22.5, 79.0],
      zoom: 5,
      zoomControl: true,
    });
    const cfg = TILE_LAYERS[mapStyle] || TILE_LAYERS.dark;
    tileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      className: cfg.className,
    }).addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Ensure Leaflet sizes properly on mount and across any window/split-screen resize
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(containerRef.current);
    setTimeout(() => map.invalidateSize(), 150);

    const stationMarkersMap = stationMarkersRef.current;

    return () => {
      resizeObserver.disconnect();
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      labelsRef.current = null;
      railOverlayRef.current = null;
      routeLayerRef.current = null;
      stationMarkersMap.clear();
      trainMarkerRef.current = null;
      gpsMarkerRef.current = null;
      prevPosRef.current = null;
      lastTrainNoRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch Dark / Street / Satellite / Terrain basemap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cfg = TILE_LAYERS[mapStyle] || TILE_LAYERS.dark;

    if (tileRef.current && map.hasLayer(tileRef.current)) map.removeLayer(tileRef.current);
    if (labelsRef.current && map.hasLayer(labelsRef.current)) {
      map.removeLayer(labelsRef.current);
      labelsRef.current = null;
    }

    tileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      className: cfg.className,
    }).addTo(map);
    tileRef.current.bringToBack();

    if (cfg.labelsUrl) {
      labelsRef.current = L.tileLayer(cfg.labelsUrl, {
        maxZoom: cfg.maxZoom,
        opacity: 0.9,
        zIndex: 3,
      }).addTo(map);
    }
  }, [mapStyle]);

  // Toggle OpenRailwayMap real Indian Railways tracks overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Toggle OpenRailwayMap real Indian Railways tracks overlay
    if (showRailTracks && !railOverlayRef.current) {
      railOverlayRef.current = L.tileLayer(OPEN_RAILWAY_MAP_URL, {
        attribution: '&copy; OpenRailwayMap (CC-BY-SA)',
        maxZoom: 19,
        opacity: mapStyle === 'satellite' ? 0.92 : mapStyle === 'dark' ? 0.85 : 0.72,
        zIndex: 2,
      }).addTo(map);
    } else if (!showRailTracks && railOverlayRef.current) {
      map.removeLayer(railOverlayRef.current);
      railOverlayRef.current = null;
    } else if (railOverlayRef.current) {
      railOverlayRef.current.setOpacity(
        mapStyle === 'satellite' ? 0.92 : mapStyle === 'dark' ? 0.85 : 0.72
      );
    }
  }, [showRailTracks, mapStyle]);

  // Draw route polylines & station markers
  useEffect(() => {
    const map = mapRef.current;
    const routeGroup = routeLayerRef.current;
    if (!map || !routeGroup) return;

    routeGroup.clearLayers();
    stationMarkersRef.current.clear();
    if (stopsWithCoords.length === 0) return;

    const currentIdx = stopsWithCoords.findIndex((s) => s.status === 'current');
    const allLatLngs = stopsWithCoords.map((s) => [s.lat, s.lng]);

    if (currentIdx >= 0 && tracking?.currentPosition) {
      const completed = stopsWithCoords.slice(0, currentIdx + 1).map((s) => [s.lat, s.lng]);
      // Connect completed polyline right up to the current interpolated/live train point
      completed.push([tracking.currentPosition.lat, tracking.currentPosition.lng]);
      const remaining = [
        [tracking.currentPosition.lat, tracking.currentPosition.lng],
        ...stopsWithCoords.slice(currentIdx + 1).map((s) => [s.lat, s.lng]),
      ];

      if (completed.length >= 2) {
        L.polyline(completed, {
          color: '#10b981',
          weight: 5.5,
          opacity: 0.96,
          lineCap: 'round',
        }).addTo(routeGroup);
      }
      if (remaining.length >= 2) {
        L.polyline(remaining, {
          color: '#38bdf8',
          weight: 4.5,
          opacity: 0.9,
          dashArray: '8 9',
          lineCap: 'round',
        }).addTo(routeGroup);
      }
    } else {
      L.polyline(allLatLngs, {
        color: '#38bdf8',
        weight: 4.5,
        opacity: 0.9,
        lineCap: 'round',
      }).addTo(routeGroup);
    }

    stopsWithCoords.forEach((stop, idx) => {
      const isTerminal = idx === 0 || idx === stopsWithCoords.length - 1;
      const marker = L.marker([stop.lat, stop.lng], {
        icon: buildStationIcon(stop.status, isTerminal),
      }).bindPopup(buildPopupHtml(stop));
      marker.addTo(routeGroup);
      stationMarkersRef.current.set(stop.stationCode || stop.station, marker);
    });

    const trainNo = tracking?.train?.trainNumber;
    if (trainNo && trainNo !== lastTrainNoRef.current) {
      lastTrainNoRef.current = trainNo;
      prevPosRef.current = null;
      const bounds = L.latLngBounds(allLatLngs);
      map.invalidateSize({ animate: false });
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 10 });
    }
  }, [tracking, stopsWithCoords]);

  // Animate train marker smoothly (emerald = live API GPS, amber = scheduled IST position)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const pos = tracking?.currentPosition;
    if (!pos || typeof pos.lat !== 'number' || typeof pos.lng !== 'number') {
      if (trainMarkerRef.current) {
        map.removeLayer(trainMarkerRef.current);
        trainMarkerRef.current = null;
      }
      prevPosRef.current = null;
      return;
    }

    const isLive = tracking.liveAvailable;
    const isDelayed = isLive && typeof tracking.delayMinutes === 'number' && tracking.delayMinutes > 5;
    const color = isLive ? (isDelayed ? '#f43f5e' : '#10b981') : '#f59e0b';
    const label = isLive
      ? tracking.locationSource === 'gps'
        ? 'Live API GPS Feed'
        : 'Verified Station Report (API)'
      : 'Scheduled IST Position (Timetable)';
    const icon = buildTrainIcon(tracking.bearingDegrees || 0, color, label);
    const popupHtml = `<div style="font-family:'Plus Jakarta Sans',sans-serif;">
      <strong>#${tracking.train.trainNumber} · ${tracking.train.trainName}</strong><br/>
      <span>${tracking.currentLocationLabel}</span><br/>
      <small style="color:${color};font-weight:600;">${label}</small>
    </div>`;

    // Ensure train marker always belongs to the active map instance (React StrictMode safe!)
    if (trainMarkerRef.current && !map.hasLayer(trainMarkerRef.current)) {
      trainMarkerRef.current = null;
      prevPosRef.current = null;
    }

    if (!trainMarkerRef.current) {
      trainMarkerRef.current = L.marker([pos.lat, pos.lng], { icon, zIndexOffset: 1000 })
        .bindPopup(popupHtml)
        .addTo(map);
      prevPosRef.current = { lat: pos.lat, lng: pos.lng };
      return;
    }

    trainMarkerRef.current.setIcon(icon);
    trainMarkerRef.current.setPopupContent(popupHtml);
    const hadPrev = Boolean(prevPosRef.current);
    const start = prevPosRef.current || { lat: pos.lat, lng: pos.lng };
    const end = { lat: pos.lat, lng: pos.lng };
    prevPosRef.current = end;

    // Avoid cross-country animation when jumping to a different train
    if (!hadPrev || Math.abs(start.lat - end.lat) > 3 || Math.abs(start.lng - end.lng) > 3) {
      trainMarkerRef.current.setLatLng([end.lat, end.lng]);
      return;
    }

    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    const startTime = performance.now();
    const duration = 900;

    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      trainMarkerRef.current?.setLatLng([
        start.lat + (end.lat - start.lat) * eased,
        start.lng + (end.lng - start.lng) * eased,
      ]);
      if (t < 1) animFrameRef.current = requestAnimationFrame(step);
    };
    animFrameRef.current = requestAnimationFrame(step);
  }, [tracking]);

  // Genuine device GPS marker (Onboard mode)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!deviceGps || typeof deviceGps.lat !== 'number' || typeof deviceGps.lng !== 'number') {
      if (gpsMarkerRef.current) {
        map.removeLayer(gpsMarkerRef.current);
        gpsMarkerRef.current = null;
      }
      return;
    }

    const icon = buildTrainIcon(deviceGps.heading || 0, '#38bdf8', 'Your onboard GPS location');
    const html = `<div style="font-family:'Plus Jakarta Sans',sans-serif;">
      <strong>Your Live GPS Location</strong><br/>
      <span>${deviceGps.lat.toFixed(4)}, ${deviceGps.lng.toFixed(4)}</span>
      ${typeof deviceGps.speedKmph === 'number' ? `<br/><strong>Speed:</strong> ${deviceGps.speedKmph} km/h` : ''}
      ${deviceGps.nearestStation ? `<br/><small>Nearest stop: ${deviceGps.nearestStation} (${deviceGps.nearestKm} km)</small>` : ''}
    </div>`;

    if (gpsMarkerRef.current && !map.hasLayer(gpsMarkerRef.current)) {
      gpsMarkerRef.current = null;
    }

    if (!gpsMarkerRef.current) {
      gpsMarkerRef.current = L.marker([deviceGps.lat, deviceGps.lng], { icon, zIndexOffset: 1100 })
        .bindPopup(html)
        .addTo(map);
      map.flyTo([deviceGps.lat, deviceGps.lng], 11, { duration: 0.8 });
    } else {
      gpsMarkerRef.current.setLatLng([deviceGps.lat, deviceGps.lng]);
      gpsMarkerRef.current.setIcon(icon);
      gpsMarkerRef.current.setPopupContent(html);
    }
  }, [deviceGps]);

  useEffect(() => {
    if (!focusedStop || !mapRef.current) return;
    if (typeof focusedStop.lat === 'number' && typeof focusedStop.lng === 'number') {
      mapRef.current.flyTo([focusedStop.lat, focusedStop.lng], 11, { duration: 0.7 });
      const marker = stationMarkersRef.current.get(focusedStop.stationCode || focusedStop.station);
      if (marker) setTimeout(() => marker.openPopup(), 450);
    }
  }, [focusedStop]);

  useEffect(() => {
    if (!fitTrigger || !mapRef.current || stopsWithCoords.length === 0) return;
    mapRef.current.fitBounds(L.latLngBounds(stopsWithCoords.map((s) => [s.lat, s.lng])), {
      padding: [46, 46],
      maxZoom: 10,
    });
  }, [fitTrigger, stopsWithCoords]);

  useEffect(() => {
    if (!centerTrainTrigger || !mapRef.current) return;
    if (deviceGps && typeof deviceGps.lat === 'number') {
      mapRef.current.flyTo([deviceGps.lat, deviceGps.lng], 11, { duration: 0.7 });
      gpsMarkerRef.current?.openPopup();
      return;
    }
    if (tracking?.currentPosition) {
      mapRef.current.flyTo([tracking.currentPosition.lat, tracking.currentPosition.lng], 9, {
        duration: 0.7,
      });
      trainMarkerRef.current?.openPopup();
    }
  }, [centerTrainTrigger, tracking, deviceGps]);

  return (
    <div className={`rc-leaflet-shell ${mapStyle === 'light' || mapStyle === 'terrain' ? 'light' : 'dark'}`}>
      <div ref={containerRef} className="rc-leaflet-map" />
      {stopsWithCoords.length === 0 && (
        <div className="rc-map-empty-overlay">
          <strong>Route coordinates pending</strong>
          <span>Run station geocoding to plot markers on the map.</span>
        </div>
      )}
    </div>
  );
};

export default LiveTrainMap;
