import { ReactNode } from 'react'
import { OpsShell } from '@/components/ops/OpsShell'

// No title of its own: the static page names nothing, and without a desk
// session the shell renders nothing at all.
export default function OpsLayout({ children }: { children: ReactNode }) {
  return <OpsShell>{children}</OpsShell>
}
