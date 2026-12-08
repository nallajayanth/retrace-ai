import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Layers, LocateFixed, MapPin, Search } from 'lucide-react';
import {
  calculateHaversineKm,
  formatShortLocation,
  GeocodeSuggestion,
  GeoLocation,
  PublicItemDTO,
} from '../../shared/domain';
import { EnrichedMatchDTO, geocodeSearch, reverseGeocode } from '../api/client';

type MapStyleId = 'osm' | 'esri' | 'satellite';

const MAP_LAYERS: Record<MapStyleId, { label: string; url: string; attribution: string }> = {
  osm: {
    label: 'OSM Street',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  esri: {
    label: 'Esri Street',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
  },
};

const QUICK_LOCATIONS: Array<{ short: string; loc: GeoLocation }> = [
  {
    short: 'MG Road, Bengaluru',
    loc: {
      latitude: 12.9756,
      longitude: 77.6066,
      formattedAddress: 'MG Road Metro Station, Bengaluru, Karnataka, India',
      city: 'Bengaluru',
      country: 'India',
      placeId: 'osm:seed-mg-road-blr',
    },
  },
  {
    short: 'Indiranagar, Bengaluru',
    loc: {
      latitude: 12.9784,
      longitude: 77.6408,
      formattedAddress: 'Indiranagar Metro Station, Bengaluru, Karnataka, India',
      city: 'Bengaluru',
      country: 'India',
      placeId: 'osm:preset-indiranagar',
    },
  },
  {
    short: 'Mumbai Airport T2',
    loc: {
      latitude: 19.0896,
      longitude: 72.8656,
      formattedAddress: 'Chhatrapati Shivaji Maharaj International Airport T2, Mumbai, India',
      city: 'Mumbai',
      country: 'India',
      placeId: 'osm:preset-bom-t2',
    },
  },
  {
    short: 'Heathrow T5, London',
    loc: {
      latitude: 51.47,
      longitude: -0.4543,
      formattedAddress: 'Heathrow Airport Terminal 5, London, United Kingdom',
      city: 'London',
      country: 'United Kingdom',
      placeId: 'osm:preset-lhr-t5',
    },
  },
];

function createPinIcon(color: string, label?: string) {
  const safeLabel = label
    ? label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    : '';
  const textHtml = safeLabel
    ? `<span style="margin-left:5px;background:#0F172A;color:#fff;padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:700;letter-spacing:0.02em;box-shadow:0 2px 6px rgba(15,23,42,0.3);white-space:nowrap;">${safeLabel}</span>`
    : '';
  return L.divIcon({
    className: 'retrace-pin',
    html: `<div style="display:inline-flex;align-items:center;white-space:nowrap;transform:translate(-9px,-9px);">
      <span style="flex-shrink:0;width:18px;height:18px;border-radius:9999px;background:${color};border:3px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.45);display:inline-block;"></span>
      ${textHtml}
    </div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

function useLeafletTileSync(mapRef: React.MutableRefObject<L.Map | null>, styleId: MapStyleId) {
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = MAP_LAYERS[styleId];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 19,
    }).addTo(map);
  }, [mapRef, styleId]);
}

function MapStyleToggle({
  styleId,
  onChange,
}: {
  styleId: MapStyleId;
  onChange: (id: MapStyleId) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Map layer style"
      className="inline-flex items-center gap-0.5 rounded-lg border border-[#CBD5E1] bg-white p-0.5"
    >
      <Layers className="mx-1.5 h-3 w-3 text-[#475569]" aria-hidden="true" />
      {(Object.keys(MAP_LAYERS) as MapStyleId[]).map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={styleId === id}
          onClick={() => onChange(id)}
          className={`rounded px-2 py-0.5 text-[10px] font-semibold transition ${
            styleId === id
              ? 'bg-[#0F172A] text-white'
              : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
          }`}
        >
          {MAP_LAYERS[id].label}
        </button>
      ))}
    </div>
  );
}

interface GlobalLocationPickerProps {
  location: GeoLocation;
  onChange?: (loc: GeoLocation) => void;
  secondaryLocation?: GeoLocation;
  primaryLabel?: string;
  secondaryLabel?: string;
  distanceKm?: number | null;
  readOnly?: boolean;
  heightClass?: string;
}

export const GlobalLocationPicker: React.FC<GlobalLocationPickerProps> = ({
  location,
  onChange,
  secondaryLocation,
  primaryLabel = 'Selected Point',
  secondaryLabel = 'Matched Point',
  distanceKm,
  readOnly = false,
  heightClass = 'h-64',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [mapStyle, setMapStyle] = useState<MapStyleId>('osm');
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [location.latitude, location.longitude],
      zoom: readOnly ? 13 : 14,
      scrollWheelZoom: !readOnly,
    });
    const group = L.layerGroup().addTo(map);

    if (!readOnly) {
      map.on('click', async (e: L.LeafletMouseEvent) => {
        const lat = Number(e.latlng.lat.toFixed(6));
        const lng = Number(e.latlng.lng.toFixed(6));
        onChangeRef.current?.({
          latitude: lat,
          longitude: lng,
          formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          city: '',
          country: '',
          placeId: null,
        });
        const rev = await reverseGeocode(lat, lng).catch(() => null);
        if (rev) {
          onChangeRef.current?.({
            latitude: lat,
            longitude: lng,
            formattedAddress: rev.formattedAddress,
            city: rev.city,
            country: rev.country,
            placeId: rev.placeId,
          });
        }
      });
    }

    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [readOnly]);

  useLeafletTileSync(mapRef, mapStyle);

  // Debounced live autocomplete as user types
  useEffect(() => {
    if (readOnly) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const hits = await geocodeSearch(trimmed);
        setSuggestions(hits);
      } finally {
        setSearching(false);
      }
    }, 360);
    return () => clearTimeout(timer);
  }, [searchQuery, readOnly]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const p1: L.LatLngExpression = [location.latitude, location.longitude];
    L.circle(p1, {
      radius: 350,
      color: '#1D4ED8',
      weight: 1,
      fillColor: '#3B82F6',
      fillOpacity: 0.12,
    }).addTo(group);
    L.marker(p1, {
      icon: createPinIcon('#1D4ED8', readOnly ? primaryLabel : undefined),
    }).addTo(group);

    if (secondaryLocation) {
      const p2: L.LatLngExpression = [
        secondaryLocation.latitude,
        secondaryLocation.longitude,
      ];
      L.circle(p2, {
        radius: 350,
        color: '#047857',
        weight: 1,
        fillColor: '#10B981',
        fillOpacity: 0.12,
      }).addTo(group);
      L.marker(p2, {
        icon: createPinIcon('#047857', readOnly ? secondaryLabel : undefined),
      }).addTo(group);

      if (
        Math.abs(location.latitude - secondaryLocation.latitude) > 0.0002 ||
        Math.abs(location.longitude - secondaryLocation.longitude) > 0.0002
      ) {
        L.polyline([p1, p2], {
          color: '#1D4ED8',
          weight: 2.5,
          dashArray: '6 5',
        }).addTo(group);
        map.fitBounds(L.latLngBounds([p1, p2]), { padding: [46, 46], maxZoom: 14 });
      } else {
        map.setView(p1, 14);
      }
    } else {
      map.setView(p1, readOnly ? 14 : Math.max(map.getZoom(), 14));
    }
  }, [
    location.latitude,
    location.longitude,
    secondaryLocation?.latitude,
    secondaryLocation?.longitude,
    primaryLabel,
    secondaryLabel,
    readOnly,
  ]);

  const handlePlaceSearch = async () => {
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    try {
      const results = await geocodeSearch(searchQuery);
      setSuggestions(results);
    } finally {
      setSearching(false);
    }
  };

  const handleSelectSuggestion = (s: GeocodeSuggestion) => {
    onChange?.({
      latitude: s.latitude,
      longitude: s.longitude,
      formattedAddress: s.formattedAddress,
      city: s.city,
      country: s.country,
      placeId: s.placeId,
    });
    setSuggestions([]);
    setSearchQuery(s.formattedAddress);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation || locating) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          const rev = await reverseGeocode(lat, lng).catch(() => null);
          onChange?.({
            latitude: lat,
            longitude: lng,
            formattedAddress: rev?.formattedAddress || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
            city: rev?.city || '',
            country: rev?.country || '',
            placeId: rev?.placeId || null,
          });
        } finally {
          setLocating(false);
        }
      },
      () => setLocating(false),
      { enableHighAccuracy: false, timeout: 6000 },
    );
  };

  const computedDistanceKm =
    distanceKm ??
    (secondaryLocation ? calculateHaversineKm(location, secondaryLocation) : null);

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A]">
          <MapPin className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
          {readOnly ? 'Global Geospatial Evidence Map' : 'Interactive Global Location Pin'}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[#475569]">
            <span>
              {primaryLabel}:{' '}
              <strong className="text-[#1D4ED8]">{formatShortLocation(location)}</strong>
            </span>
            {secondaryLocation && (
              <span>
                {secondaryLabel}:{' '}
                <strong className="text-[#047857]">
                  {formatShortLocation(secondaryLocation)}
                </strong>
              </span>
            )}
            {computedDistanceKm !== null && (
              <span className="tabular-nums rounded-full bg-white px-2 py-0.5 font-semibold text-[#0F172A] ring-1 ring-[#E2E8F0]">
                {computedDistanceKm.toFixed(1)} km apart
              </span>
            )}
          </div>
          <MapStyleToggle styleId={mapStyle} onChange={setMapStyle} />
        </div>
      </div>

      {!readOnly && (
        <div className="relative mb-2.5 space-y-2">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#475569]"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Search global address or landmark"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handlePlaceSearch();
                  }
                }}
                placeholder="Search any city, transit hub, airport, or street worldwide..."
                className="w-full rounded-lg border border-[#CBD5E1] bg-white py-2 pl-8 pr-3 text-xs text-[#0F172A] placeholder-[#475569]"
              />
            </div>
            <button
              type="button"
              onClick={handlePlaceSearch}
              disabled={searching}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-50"
            >
              {searching ? 'Searching...' : 'Find Place'}
            </button>
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={locating}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] disabled:opacity-50"
            >
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              {locating ? 'Locating...' : 'Use My Location'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-medium text-[#475569]">Quick jump:</span>
            {QUICK_LOCATIONS.map((q) => (
              <button
                key={q.short}
                type="button"
                onClick={() => {
                  onChange?.(q.loc);
                  setSearchQuery(q.loc.formattedAddress);
                  setSuggestions([]);
                }}
                className="rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 font-medium text-[#0F172A] transition hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                {q.short}
              </button>
            ))}
          </div>

          {suggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label="Place suggestions"
              className="max-h-44 overflow-y-auto rounded-lg border border-[#CBD5E1] bg-white shadow-md"
            >
              {suggestions.map((s) => (
                <li key={s.placeId}>
                  <button
                    type="button"
                    onClick={() => handleSelectSuggestion(s)}
                    className="flex w-full items-start gap-2 border-b border-[#F1F5F9] px-3 py-2 text-left text-xs text-[#0F172A] last:border-b-0 hover:bg-[#EFF6FF]"
                  >
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                    <span>{s.formattedAddress}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className={`overflow-hidden rounded-lg border border-[#E2E8F0] bg-white ${heightClass}`}>
        <div ref={containerRef} className="h-full w-full" aria-label="Interactive OpenStreetMap" />
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
        <span className="truncate max-w-full">
          {readOnly
            ? '350m privacy halo shown around reported points; distances reflect exact WGS84 coordinates.'
            : `Pinned: ${location.formattedAddress}`}
        </span>
        <span className="tabular-nums font-mono">
          {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}°
        </span>
      </div>
    </div>
  );
};

interface GlobalDiscoveryMapProps {
  items: PublicItemDTO[];
  matches?: EnrichedMatchDTO[];
  onSelectItem: (item: PublicItemDTO) => void;
  onSelectMatch?: (match: EnrichedMatchDTO) => void;
  title?: string;
  heightClass?: string;
}

export const GlobalDiscoveryMap: React.FC<GlobalDiscoveryMapProps> = ({
  items,
  matches = [],
  onSelectItem,
  onSelectMatch,
  title = 'Live Global Investigation Map',
  heightClass = 'h-64',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyleId>('osm');
  const onSelectRef = useRef(onSelectItem);
  onSelectRef.current = onSelectItem;
  const onSelectMatchRef = useRef(onSelectMatch);
  onSelectMatchRef.current = onSelectMatch;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, { center: [12.9716, 77.5946], zoom: 12, scrollWheelZoom: false });
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    groupRef.current = group;
    return () => {
      map.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useLeafletTileSync(mapRef, mapStyle);

  useEffect(() => {
    const map = mapRef.current;
    const group = groupRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (items.length === 0) return;

    const coords: L.LatLngExpression[] = [];
    for (const item of items) {
      const pos: L.LatLngExpression = [item.location.latitude, item.location.longitude];
      coords.push(pos);
      const color = item.type === 'LOST' ? '#B45309' : '#047857';
      L.circle(pos, {
        radius: 300,
        color,
        weight: 1,
        fillColor: color,
        fillOpacity: 0.1,
      }).addTo(group);
      const marker = L.marker(pos, { icon: createPinIcon(color, item.type) });
      marker.bindTooltip(`${item.title} (${formatShortLocation(item.location)})`, {
        direction: 'top',
      });
      marker.on('click', () => onSelectRef.current(item));
      marker.addTo(group);
    }

    for (const match of matches) {
      if (match.lostItem && match.foundItem) {
        const p1: L.LatLngExpression = [
          match.lostItem.location.latitude,
          match.lostItem.location.longitude,
        ];
        const p2: L.LatLngExpression = [
          match.foundItem.location.latitude,
          match.foundItem.location.longitude,
        ];
        const line = L.polyline([p1, p2], {
          color: '#1D4ED8',
          weight: 2.5,
          dashArray: '6 5',
        });
        line.bindTooltip(
          `Match ${Math.round(match.overallScore * 100)}% (${match.distanceKm?.toFixed(1) ?? '?'} km)`,
        );
        if (onSelectMatchRef.current) {
          line.on('click', () => onSelectMatchRef.current?.(match));
        }
        line.addTo(group);
      }
    }

    if (coords.length === 1) {
      map.setView(coords[0], 13);
    } else {
      map.fitBounds(L.latLngBounds(coords), { padding: [40, 40], maxZoom: 13 });
    }
  }, [items, matches]);

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-[#0F172A]">
            {title} ({items.length} pin{items.length === 1 ? '' : 's'})
          </span>
          <div className="flex items-center gap-3 text-[11px] text-[#475569]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-[#B45309]" /> Lost
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-[#047857]" /> Found
            </span>
            {matches.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3.5 bg-[#1D4ED8]" /> Linked Match
              </span>
            )}
          </div>
        </div>
        <MapStyleToggle styleId={mapStyle} onChange={setMapStyle} />
      </div>
      <div className={`overflow-hidden rounded-lg border border-[#E2E8F0] ${heightClass}`}>
        <div ref={containerRef} className="h-full w-full" aria-label="Global reports OpenStreetMap" />
      </div>
    </div>
  );
};
