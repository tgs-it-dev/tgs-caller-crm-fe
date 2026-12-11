'use client'

import { useId, useState, type FormEvent } from 'react'
import { TroubleText } from '@/components/admin/dialers/parts'
import { Notice } from '@/components/admin/vicidial/parts'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { AuthError } from '@/lib/auth'
import {
  addDialer,
  daysBack,
  dialerRefusal,
  testDialer,
  updateDialer,
  type DialerItem,
  type DialerTest,
} from '@/lib/dialers'
import { formatDay } from '@/lib/format'
import { withSession } from '@/lib/session'
import { DIALER_CODE } from '@/lib/vicidialStats'

const PAST = [
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
  { days: 365, label: 'Last 12 months' },
]

/** The fields with room for what the API says about them. The rest goes at the top. */
const SHOWN_BY_FIELD = ['name', 'base_url', 'api_user', 'api_password', 'history_from']

/** Codes to tick: those in use on the dialer, those already chosen, and any other typed in. */
function CodePicker({
  legend,
  help,
  found,
  chosen,
  addLabel,
  onChange,
}: {
  legend: string
  help: string
  found: readonly { code: string; calls: number }[]
  chosen: readonly string[]
  addLabel: string
  onChange: (codes: string[]) => void
}) {
  const [typed, setTyped] = useState('')
  // Kept after unticking, so a slip can be ticked again.
  const [seen, setSeen] = useState<readonly string[]>(chosen)
  const calls = new Map(found.map(({ code, calls: count }) => [code, count]))
  const codes = [...new Set([...calls.keys(), ...seen, ...chosen])]
  const add = () => {
    const code = typed.trim()
    if (!DIALER_CODE.test(code)) return
    setSeen((held) => [...held, code])
    onChange([...new Set([...chosen, code])])
    setTyped('')
  }
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-ink">{legend}</legend>
      <p className="text-xs leading-[150%] text-slate">{help}</p>
      {codes.length > 0 && (
        <div className="flex max-h-44 flex-wrap gap-x-5 gap-y-2 overflow-y-auto">
          {codes.map((code) => (
            <Checkbox
              key={code}
              label={calls.has(code) ? `${code} (${calls.get(code)?.toLocaleString()} calls)` : code}
              checked={chosen.includes(code)}
              onChange={(event) =>
                onChange(event.target.checked ? [...chosen, code] : chosen.filter((each) => each !== code))
              }
            />
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <div className="w-40">
          <Input
            size="small"
            placeholder={addLabel}
            aria-label={`${addLabel} for ${legend}`}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              add()
            }}
          />
        </div>
        <button
          type="button"
          onClick={add}
          disabled={!DIALER_CODE.test(typed.trim())}
          className="text-sm font-semibold text-ink underline disabled:text-slate"
        >
          Add
        </button>
      </div>
    </fieldset>
  )
}

/** Adds a dialer, or edits one. New sign-in details must pass a test before they are saved. */
export function DialerDialog({
  dialer,
  serverIp,
  onClose,
  onSaved,
}: {
  /** The one being edited, or null to add one. */
  dialer: DialerItem | null
  serverIp: string | null
  onClose: () => void
  onSaved: () => void
}) {
  const formId = useId()
  const [name, setName] = useState(dialer?.name ?? '')
  const [address, setAddress] = useState(dialer?.base_url ?? '')
  const [username, setUsername] = useState(dialer?.api_user ?? '')
  const [password, setPassword] = useState('')
  const [replacing, setReplacing] = useState(!dialer)
  const [active, setActive] = useState(dialer?.active ?? true)
  const [queues, setQueues] = useState<string[]>(dialer?.closer_ingroups ?? [])
  const [sale, setSale] = useState<string[]>(dialer?.sale_statuses ?? ['SALE'])
  const [transfer, setTransfer] = useState<string[]>(dialer?.fronter_statuses ?? ['XFER', 'RAXFER'])
  const [editingCodes, setEditingCodes] = useState(false)
  // How many days back; blank keeps a saved dialer's own first day.
  const [past, setPast] = useState(dialer ? '' : '90')
  // The last test's answer, and the details it was for: changing them asks for another.
  const [test, setTest] = useState<{ key: string; result: DialerTest } | null>(null)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState<string | null>(null)

  const key = JSON.stringify([address.trim(), username.trim(), password])
  const result = test?.key === key ? test.result : null
  const moved = Boolean(dialer) && address.trim() !== dialer?.base_url
  const askPassword = replacing || moved
  const changed = !dialer || moved || username.trim() !== dialer.api_user || password !== ''
  const complete = Boolean(address.trim() && username.trim() && (password || (dialer && !moved)))
  const passed = result?.ok === true
  const canSave = Boolean(name.trim()) && complete && (!changed || passed)
  // What the last test found stays to be ticked while the details are edited again.
  const found = test?.result.ok ? test.result : null

  function showFailure(err: unknown) {
    const named = err instanceof AuthError ? err.fields.filter(({ field }) => SHOWN_BY_FIELD.includes(field ?? '')) : []
    if (named.length > 0) setProblems(Object.fromEntries(named.map(({ field, message }) => [field, message])))
    else setBanner(dialerRefusal(err))
  }

  async function runTest() {
    setTesting(true)
    setBanner(null)
    setProblems({})
    try {
      const body = {
        base_url: address.trim(),
        api_user: username.trim(),
        ...(password ? { api_password: password } : {}),
        ...(dialer ? { dialer_id: dialer.id } : {}),
      }
      setTest({ key, result: await withSession((token) => testDialer(body, token)) })
    } catch (err) {
      showFailure(err)
    } finally {
      setTesting(false)
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canSave) return
    setSaving(true)
    setBanner(null)
    setProblems({})
    const settings = {
      name: name.trim(),
      base_url: address.trim(),
      api_user: username.trim(),
      active,
      closer_ingroups: queues,
      sale_statuses: sale,
      fronter_statuses: transfer,
    }
    try {
      await withSession((token) =>
        dialer
          ? updateDialer(
              dialer.id,
              {
                ...settings,
                ...(password ? { api_password: password } : {}),
                ...(past ? { history_from: daysBack(Number(past)) } : {}),
              },
              token
            )
          : addDialer({ ...settings, api_password: password, history_from: daysBack(Number(past)) }, token)
      )
      onSaved()
    } catch (err) {
      showFailure(err)
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      title={dialer ? `Edit ${dialer.name}` : 'Add dialer'}
      onClose={onClose}
      busy={saving || testing}
      maxWidth="sm"
      actions={
        <div className="flex w-full gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving || testing}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={!canSave || testing}
            isLoading={saving}
            loadingText="Saving…"
          >
            {dialer ? 'Save changes' : 'Add dialer'}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={save} noValidate className="space-y-5 pt-1">
        {banner && <Alert>{banner}</Alert>}
        <Input
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={60}
          error={Boolean(problems.name)}
          helperText={problems.name ?? 'What people here call it.'}
          autoFocus
        />
        <Input
          label="Address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          autoCapitalize="none"
          spellCheck={false}
          error={Boolean(problems.base_url)}
          helperText={problems.base_url ?? 'Its web address, such as https://dialer.example.com.'}
        />
        {moved && (
          <Notice tone="warning" title="Is this still the same dialer?">
            Change the address only if {dialer?.name} itself moved. Add a different dialer as a new one, or
            its calls will be mixed with this one&apos;s.
          </Notice>
        )}
        <Input
          label="Username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoCapitalize="none"
          spellCheck={false}
          error={Boolean(problems.api_user)}
          helperText={problems.api_user ?? 'A VICIdial user that can read reports and nothing else.'}
        />
        {askPassword ? (
          <Input
            label="Password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={Boolean(problems.api_password)}
            helperText={problems.api_password ?? 'Stored encrypted, and never shown again.'}
          />
        ) : (
          <p className="flex items-center gap-3 text-sm text-body-text">
            <span>
              Password: <span className="font-semibold text-ink">Saved</span>
            </span>
            <button
              type="button"
              onClick={() => setReplacing(true)}
              className="font-semibold text-ink underline"
            >
              Replace
            </button>
          </p>
        )}

        <div className="space-y-3">
          <div className="w-[170px]">
            <Button
              type="button"
              variant="secondary"
              size="small"
              onClick={() => void runTest()}
              disabled={!complete || saving}
              isLoading={testing}
              loadingText="Testing…"
            >
              Test connection
            </Button>
          </div>
          {result && !result.ok && (
            <Notice tone="error" title="The test did not work.">
              <TroubleText code={result.error_code} serverIp={serverIp} />
            </Notice>
          )}
          {passed && (
            <Notice tone="info" title="It works.">
              {result.timezone_differs && (
                <p>Its clock is not on business time, so its days start and end at other hours.</p>
              )}
            </Notice>
          )}
          {changed && !result && (
            <p className="text-xs leading-[150%] text-slate">Test the connection before saving.</p>
          )}
        </div>

        {(dialer || found) && (
          <>
            <CodePicker
              legend="Closer queues"
              help={
                found
                  ? 'Tick the waiting lines where transferred calls go to a closer. Closer figures count only these.'
                  : 'The waiting lines where transferred calls go to a closer. Test the connection to see all of them.'
              }
              found={(found?.ingroups ?? []).map(({ id, calls }) => ({ code: id, calls }))}
              chosen={queues}
              addLabel="Another queue"
              onChange={setQueues}
            />
            {editingCodes ? (
              <>
                <CodePicker
                  legend="Sale codes"
                  help="What a call that ended in a sale is marked as."
                  found={found?.statuses ?? []}
                  chosen={sale}
                  addLabel="Another code"
                  onChange={setSale}
                />
                <CodePicker
                  legend="Transfer codes"
                  help="What a call a fronter passed to a closer is marked as."
                  found={found?.statuses ?? []}
                  chosen={transfer}
                  addLabel="Another code"
                  onChange={setTransfer}
                />
              </>
            ) : (
              <p className="text-sm leading-[150%] text-body-text">
                A sale is <span className="font-semibold text-ink">{sale.join(', ') || 'not set'}</span> and a
                transfer is <span className="font-semibold text-ink">{transfer.join(', ') || 'not set'}</span>.{' '}
                <button
                  type="button"
                  onClick={() => setEditingCodes(true)}
                  className="font-semibold text-ink underline"
                >
                  Change
                </button>
              </p>
            )}
          </>
        )}

        <div>
          <Select label="Past calls to bring in" value={past} onChange={(event) => setPast(event.target.value)}>
            {dialer && <option value="">From {formatDay(dialer.history_from)}, as now</option>}
            {PAST.map(({ days, label }) => (
              <option key={days} value={days}>
                {label}
              </option>
            ))}
          </Select>
          {problems.history_from && (
            <p role="alert" className="mt-2 text-xs leading-[150%] text-status-red">
              {problems.history_from}
            </p>
          )}
        </div>
        {dialer && (
          <Checkbox
            label="Bring in this dialer's calls. Turned off, what it already brought in stays."
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
          />
        )}
      </form>
    </Dialog>
  )
}
