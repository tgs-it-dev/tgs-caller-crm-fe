'use client'

import Autocomplete from '@mui/material/Autocomplete'
import TextField from '@mui/material/TextField'
import type { KnownId } from '@/lib/dialers'
import { DIALER_CODE } from '@/lib/vicidialStats'

/**
 * A dialer user ID, chosen from the ones seen on that dialer or typed.
 *
 * Typing is always allowed: the list holds only IDs that have logged in on the
 * days brought in, and VICIdial has no way to ask for the rest.
 */
export function DialerIdBox({
  label,
  ids,
  takenBy,
  value,
  onChange,
  disabled = false,
  error = false,
  size,
  ...aria
}: {
  label?: string
  'aria-label'?: string
  ids: readonly KnownId[]
  /** Whose an ID is, when it is somebody else's: shown, but not offered. */
  takenBy: (id: string) => string | null
  value: string
  onChange: (id: string) => void
  disabled?: boolean
  error?: boolean
  size?: 'small'
}) {
  const calls = new Map(ids.filter(({ ignored }) => !ignored).map((id) => [id.vicidial_user_id, id.calls]))
  const options = [...calls.keys()].sort(
    (a, b) =>
      Number(takenBy(a) !== null) - Number(takenBy(b) !== null) ||
      (calls.get(b) ?? 0) - (calls.get(a) ?? 0) ||
      a.localeCompare(b, undefined, { numeric: true })
  )

  function says(id: string): string {
    const holder = takenBy(id)
    if (holder) return `Taken by ${holder}`
    const count = calls.get(id)
    if (count === undefined) return 'Use this ID'
    if (count === 0) return 'No calls in 30 days'
    return `${count.toLocaleString()} ${count === 1 ? 'call' : 'calls'} in 30 days`
  }

  return (
    <Autocomplete
      freeSolo
      forcePopupIcon
      disableClearable
      fullWidth
      // As tall, and its text as far in, as the Select it sits beside.
      sx={{
        '& .MuiOutlinedInput-root.MuiInputBase-root': { height: 49, py: 0, pl: '15px' },
        '& .MuiOutlinedInput-root .MuiAutocomplete-input': { p: 0 },
      }}
      options={options}
      disabled={disabled}
      value={value}
      inputValue={value}
      onInputChange={(_event, next) => onChange(next)}
      filterOptions={(all, { inputValue }) => {
        const text = inputValue.trim()
        const found = all.filter((id) => id.toLowerCase().includes(text.toLowerCase()))
        return text && DIALER_CODE.test(text) && !all.includes(text) ? [...found, text] : found
      }}
      getOptionDisabled={(id) => takenBy(id) !== null}
      renderOption={({ key, ...props }, id) => (
        <li key={key} {...props}>
          <span className="flex w-full items-baseline justify-between gap-4 text-sm">
            <span className="font-semibold tabular-nums text-ink">{id}</span>
            <span className="truncate text-xs text-body-text">{says(id)}</span>
          </span>
        </li>
      )}
      // Wider than the box, which in a table row is only as wide as an ID.
      slotProps={{ popper: { placement: 'bottom-start', style: { width: 260 } } }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          variant="outlined"
          size={size ?? 'medium'}
          error={error}
          placeholder={disabled ? undefined : 'Choose or type'}
          slotProps={{
            ...params.slotProps,
            htmlInput: {
              ...params.slotProps.htmlInput,
              ...aria,
              autoCapitalize: 'none',
              autoComplete: 'off',
              spellCheck: false,
            },
          }}
        />
      )}
    />
  )
}
