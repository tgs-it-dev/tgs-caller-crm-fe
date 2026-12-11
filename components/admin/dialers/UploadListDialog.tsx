'use client'

import { useState } from 'react'
import { PolicyFileDrop } from '@/components/admin/PolicyFileDrop'
import { ReasonFields, answered, noAnswer } from '@/components/admin/dialers/parts'
import { NOT_A_FILE, NoteList, ProblemList, fileMessage, isSpreadsheet } from '@/components/dataUpload/UploadParts'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { checkLinkFile, dialerRefusal, saveLinkFile, type LinkFileCheck } from '@/lib/dialers'
import { withSession } from '@/lib/session'

const SHOWN = 100

/** Reads the filled-in list, shows what it would change, and saves it on a second click. */
export function UploadListDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<LinkFileCheck | null>(null)
  const [answer, setAnswer] = useState(noAnswer)
  const [busy, setBusy] = useState<'check' | 'save' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  function pick(next: File | null) {
    if (!next) return
    const fine = isSpreadsheet(next)
    setFile(fine ? next : null)
    setProblem(fine ? null : NOT_A_FILE)
    setCheck(null)
    setFailed(null)
  }

  async function run(step: 'check' | 'save') {
    if (!file) return
    setBusy(step)
    setProblem(null)
    setFailed(null)
    try {
      if (step === 'check') setCheck(await withSession((token) => checkLinkFile(file, token)))
      else {
        const reason = asks ? answered(answer) : null
        await withSession((token) => saveLinkFile(file, reason, token))
        onSaved()
        return
      }
    } catch (err) {
      const unreadable = fileMessage(err)
      if (unreadable && step === 'check') setProblem(unreadable)
      else setFailed(dialerRefusal(err))
    }
    setBusy(null)
  }

  const asks = check !== null && check.changed > 0
  const clean = check !== null && check.problems.length === 0
  const changes = check ? check.new + check.changed : 0
  const canSave = clean && changes > 0 && (!asks || answered(answer) !== null)
  const tiles: [string, number][] = check
    ? [
        ['New links', check.new],
        ['Changed', check.changed],
        ['No change', check.unchanged],
        ['Problems', check.problems.length],
      ]
    : []

  return (
    <Dialog
      open
      title="Upload list"
      onClose={onClose}
      busy={busy !== null}
      maxWidth="sm"
      actions={
        <div className="flex w-full gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy !== null}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void run('save')}
            disabled={!canSave || busy !== null}
            isLoading={busy === 'save'}
            loadingText="Saving…"
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-5 pt-1">
        <p className="text-sm leading-[150%] text-body-text">
          Use the file from Download list. Nothing is saved until you have seen what it changes.
        </p>
        <PolicyFileDrop
          file={file}
          hint="Excel (.xlsx) or CSV"
          actionLabel="Check"
          busyLabel="Checking…"
          busy={busy === 'check'}
          problem={problem}
          onPick={pick}
          onClear={() => {
            setFile(null)
            setCheck(null)
            setFailed(null)
          }}
          onAction={() => void run('check')}
        />
        {failed && <Alert>{failed}</Alert>}
        {check && (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {tiles.map(([label, count]) => (
                <div key={label} className="rounded-xl border-hairline border-slate bg-white p-3">
                  <dt className="text-xs text-body-text">{label}</dt>
                  <dd className="mt-1 text-[23px] font-semibold tabular-nums text-ink">
                    {count.toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
            <ProblemList problems={check.problems} />
            <NoteList notes={check.notes} />
            {check.changes.length > 0 && (
              <div className="max-h-64 overflow-y-auto rounded-xl border-hairline border-slate">
                <table className="w-full text-left text-sm" aria-label="What this file changes">
                  <thead className="text-xs text-slate">
                    <tr>
                      {['User', 'Now', 'After'].map((heading) => (
                        <th key={heading} scope="col" className="px-4 py-2 font-medium">
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-grey text-ink">
                    {check.changes.slice(0, SHOWN).map((change) => (
                      <tr key={change.row}>
                        <td className="px-4 py-2">{change.name}</td>
                        <td className="px-4 py-2">{change.before ?? 'Not linked'}</td>
                        <td className="px-4 py-2">{change.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {check.changes.length > SHOWN && (
                  <p className="px-4 py-2 text-xs text-slate">
                    And {(check.changes.length - SHOWN).toLocaleString()} more.
                  </p>
                )}
              </div>
            )}
            {clean && asks && (
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-ink">
                  {check.changed === 1 ? 'One person already has' : `${check.changed} people already have`} an
                  ID. Why is it changing?
                </h3>
                <ReasonFields value={answer} onChange={setAnswer} />
              </section>
            )}
            {clean && changes === 0 && (
              <p className="text-sm text-body-text">Nothing to save: the file matches what is here.</p>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
