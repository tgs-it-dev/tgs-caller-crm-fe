'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { FullPageLoader } from '@/components/ui/FullPageLoader'

/** Where the page goes while the feature is off: back to the admin desk. */
export function BackToDesk() {
  const router = useRouter()
  useEffect(() => {
    router.replace('/admin')
  }, [router])
  return <FullPageLoader label="Loading…" />
}
