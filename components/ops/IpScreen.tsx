'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LocationMap } from '@/components/ops/LocationMap'
import {
  BrowserChip,
  EventsTable,
  Facts,
  LoadState,
  MapLink,
  PersonLink,
  Section,
  SessionsTable,
  useDesk,
} from '@/components/ops/parts'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { DeskSessionEnded, deskFetch } from '@/lib/ops/desk'
import { formatWhen, placeName } from '@/lib/ops/format'
import type { IpDetail } from '@/lib/ops/types'

const MAX_LABEL = 60

export function IpScreen({ ip }: { ip: string }) {
  const { data, loading, error, notFound, reload } = useDesk<IpDetail>(`/ops/ips/${encodeURIComponent(ip)}`)

  if (!data) {
    return <LoadState loading={loading} error={error} notFound={notFound} what="IP address" onRetry={reload} />
  }
  const info = data.ip
  const ipv6 = info.label_key.includes('/')

  return (
    <>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <div className="flex flex-col gap-5 xl:col-span-3">
          <Section title={info.label ?? info.ip} actions={<MapLink ip={info} />}>
            <Facts
              rows={[
                ['Address', info.ip],
                ['Place', placeName(info) ? `${placeName(info)} (approximate)` : 'Unknown'],
                ['Region', info.region ?? '-'],
                ['Provider', info.provider ?? '-'],
                ['Network number (ASN)', info.asn ?? '-'],
                [
                  'Hosting provider',
                  info.possibly_vpn ? <Badge key="v" tone="amber">Yes, possibly a VPN</Badge> : 'No',
                ],
              ]}
            />
          </Section>
          <LabelEditor
            key={`${info.label_key}:${info.label ?? ''}`}
            ip={info.ip}
            current={info.label}
            ipv6={ipv6}
            labelKey={info.label_key}
            setBy={data.label_set_by}
            updatedAt={data.label_updated_at}
            onSaved={reload}
          />
        </div>
        <div className="xl:col-span-2">
          <Section title="On the map">
            <LocationMap places={[{ ...info, count: data.sessions.length }]} />
          </Section>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Section title={`Accounts from this IP (${data.accounts.length})`}>
          {data.accounts.length ? (
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              {data.accounts.map((p, i) => (
                <PersonLink key={p?.id ?? i} person={p} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate">No account signed in from here.</p>
          )}
        </Section>
        <Section title={`Browsers from this IP (${data.browsers.length})`}>
          {data.browsers.length ? (
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              {data.browsers.map((b, i) => (
                <BrowserChip key={b?.id ?? i} browser={b} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate">No browser with a device ID from here.</p>
          )}
        </Section>
      </div>

      <SessionsTable title="Sessions from this IP" rows={data.sessions} />
      <EventsTable title="Events from this IP" rows={data.events} />
    </>
  )
}

function LabelEditor({
  ip,
  current,
  ipv6,
  labelKey,
  setBy,
  updatedAt,
  onSaved,
}: {
  ip: string
  current: string | null
  ipv6: boolean
  labelKey: string
  setBy: string | null
  updatedAt: string | null
  onSaved: () => void
}) {
  const router = useRouter()
  const [value, setValue] = useState(current ?? '')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function save(label: string) {
    setSaving(true)
    setProblem(null)
    try {
      await deskFetch(`/ops/ips/${encodeURIComponent(ip)}/label`, { method: 'PUT', body: { label } })
      onSaved()
    } catch (err) {
      if (err instanceof DeskSessionEnded) {
        router.replace('/login')
        return
      }
      setProblem(err instanceof Error && err.message ? err.message : 'Could not save the nickname.')
    } finally {
      setSaving(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void save(value.trim())
  }

  return (
    <Section
      title="Nickname"
      note={
        ipv6
          ? `Names the whole network ${labelKey}, since phones and home routers change the rest of an IPv6 address. Only the desk sees it.`
          : 'A name for this address, such as "Office main line". Only the desk sees it.'
      }
    >
      {problem ? <Alert>{problem}</Alert> : null}
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="w-72">
          <Input
            label="Nickname"
            value={value}
            maxLength={MAX_LABEL}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Office main line"
            helperText={`${value.length} of ${MAX_LABEL}`}
          />
        </div>
        <div className="mb-6 flex gap-2">
          <div className="w-28">
            <Button type="submit" size="small" isLoading={saving} disabled={value.trim() === (current ?? '')}>
              Save
            </Button>
          </div>
          {current ? (
            <div className="w-28">
              <Button type="button" variant="secondary" size="small" disabled={saving} onClick={() => void save('')}>
                Remove
              </Button>
            </div>
          ) : null}
        </div>
      </form>
      {current && setBy ? (
        <p className="text-xs text-slate">
          Set by {setBy}
          {updatedAt ? `, ${formatWhen(updatedAt)}` : ''}
        </p>
      ) : null}
    </Section>
  )
}
