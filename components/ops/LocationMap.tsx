'use client'

import Link from 'next/link'
import { ipHref } from '@/components/ops/parts'
import { placeName } from '@/lib/ops/format'
import { WORLD_HEIGHT, WORLD_OUTLINE, WORLD_WIDTH } from '@/lib/ops/worldOutline'
import type { IpInfo } from '@/lib/ops/types'

export type MapPlace = IpInfo & { count: number }

type Pin = {
  key: string
  x: number
  y: number
  count: number
  hosting: boolean
  name: string
  ips: string[]
}

// Never zoom in closer than this many degrees across, or one city fills the map.
const MIN_SPAN = 40

/**
 * A world map with one pin per city, the count beside it, red where the
 * provider is a hosting company (possibly a VPN). Zoomed to fit its pins.
 * Locations from an IP are city level at best, which the caption says.
 */
export function LocationMap({ places, unit = 'sessions' }: { places: MapPlace[]; unit?: string }) {
  const pins = new Map<string, Pin>()
  for (const place of places) {
    if (place.latitude == null || place.longitude == null) continue
    const x = place.longitude + 180
    const y = 90 - place.latitude
    const key = `${x.toFixed(1)},${y.toFixed(1)}`
    const pin = pins.get(key) ?? {
      key,
      x,
      y,
      count: 0,
      hosting: false,
      name: placeName(place) ?? 'Unknown place',
      ips: [],
    }
    pin.count += place.count
    pin.hosting ||= place.possibly_vpn
    pin.ips.push(place.ip)
    pins.set(key, pin)
  }
  const list = [...pins.values()]
  const unplaced = places.filter((p) => p.latitude == null || p.longitude == null).length

  // Fit the pins with room around them, keeping the map's 2:1 shape.
  let view = { x: 0, y: 0, w: WORLD_WIDTH, h: WORLD_HEIGHT }
  if (list.length) {
    const xs = list.map((p) => p.x)
    const ys = list.map((p) => p.y)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2
    let w = Math.max(MIN_SPAN, (Math.max(...xs) - Math.min(...xs)) * 1.4)
    w = Math.max(w, (Math.max(...ys) - Math.min(...ys)) * 1.4 * 2)
    w = Math.min(w, WORLD_WIDTH)
    const h = w / 2
    view = {
      x: Math.min(Math.max(cx - w / 2, 0), WORLD_WIDTH - w),
      y: Math.min(Math.max(cy - h / 2, 0), WORLD_HEIGHT - h),
      w,
      h,
    }
  }
  const r = view.w / 140
  const font = view.w / 55

  return (
    <figure>
      <div className="overflow-hidden rounded-lg border-hairline border-slate bg-[#EEF3F8]">
        <svg
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          preserveAspectRatio="xMidYMid meet"
          className="block h-auto w-full"
          role="img"
          aria-label={
            list.length
              ? `Map of ${list.length} place${list.length === 1 ? '' : 's'}: ${list.map((p) => `${p.name}, ${p.count} ${unit}`).join('; ')}`
              : 'Map with no places'
          }
        >
          <path d={WORLD_OUTLINE} fill="#DCE2E9" stroke="#FFFFFF" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
          {list.map((pin) => {
            const dot = (
              <g>
                <title>{`${pin.name} (approximate): ${pin.count} ${unit}${pin.hosting ? ', possibly a VPN' : ''}`}</title>
                <circle
                  cx={pin.x}
                  cy={pin.y}
                  r={r * (pin.count > 1 ? 1.4 : 1)}
                  fill={pin.hosting ? '#B5504A' : '#1F3A5F'}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
                <text x={pin.x + r * 1.9} y={pin.y + font * 0.35} fontSize={font} fill="#1C2430" fontWeight={600}>
                  {pin.count}
                </text>
              </g>
            )
            return pin.ips.length === 1 ? (
              <Link key={pin.key} href={ipHref(pin.ips[0])}>
                {dot}
              </Link>
            ) : (
              <g key={pin.key}>{dot}</g>
            )
          })}
        </svg>
      </div>
      <figcaption className="mt-2 text-xs text-slate">
        {list.length
          ? 'Approximate locations from the IP address, city level at best. Red is a hosting provider, possibly a VPN.'
          : 'No locations to show.'}
        {unplaced ? ` ${unplaced} address${unplaced === 1 ? ' has' : 'es have'} no known location.` : ''}
      </figcaption>
    </figure>
  )
}
