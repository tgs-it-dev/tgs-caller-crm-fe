import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { ACCESS_TOKEN_KEY } from '@/lib/auth'
import { followSocket, type SocketFrame } from '@/lib/realtimeSocket'

// Everything in a tab that follows the socket shares one connection.

class FakeSocket {
  static made: FakeSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  closed = false
  constructor(public url: string) {
    FakeSocket.made.push(this)
  }
  close() {
    this.closed = true
  }
}

const server = setupServer(
  rest.post('http://api.test/realtime/ticket', (_req, res, ctx) => res(ctx.json({ ticket: 't', expires_in: 30 })))
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  FakeSocket.made = []
  vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.test')
  vi.stubGlobal('WebSocket', FakeSocket)
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('opens one socket for every follower, and closes it when the last one stops', async () => {
  const heard: string[] = []
  const follower = (name: string) =>
    followSocket({
      pollMs: 15_000,
      onRead: async () => {
        heard.push(`${name} read`)
      },
      onFinal: () => {},
      onFrame: (frame: SocketFrame) => heard.push(`${name} ${frame.type}`),
    })

  const stopDashboard = follower('dashboard')
  await vi.waitFor(() => expect(FakeSocket.made).toHaveLength(1))
  const stopBell = follower('bell')
  expect(FakeSocket.made).toHaveLength(1)

  const socket = FakeSocket.made[0]
  socket.onmessage?.({ data: JSON.stringify({ type: 'ping' }) })
  socket.onmessage?.({ data: JSON.stringify({ type: 'notification.created', data: {} }) })
  expect(heard).toEqual(['dashboard read', 'bell read', 'dashboard notification.created', 'bell notification.created'])

  stopDashboard()
  expect(socket.closed).toBe(false)
  stopBell()
  expect(socket.closed).toBe(true)
})
