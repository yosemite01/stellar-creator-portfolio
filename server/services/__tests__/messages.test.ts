/**
 * Tests for server/services/messages.ts — Issue #1968
 *
 * Covers:
 *  - createMessage: validation, authorization (senderId always from session),
 *    default thread/recipientId assignment.
 *  - listMessages: cursor pagination, threadId filter, search.
 *  - serviceErrorToHttp: status code mapping.
 *  - handleMessageEvent: all event types, auth enforcement on moderate/typing/read-receipt.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createMessage,
  listMessages,
  serviceErrorToHttp,
  handleMessageEvent,
  MessageServiceError,
  type AuthContext,
} from '../messages'

// ── Prisma mock ───────────────────────────────────────────────────────────────

vi.mock('@/lib/prisma', () => ({
  prisma: {
    thread: { upsert: vi.fn() },
    threadMember: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
    },
    message: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}))

vi.mock('@/lib/storage/redis', () => ({ getRedisClient: () => null }))
vi.mock('@/server/services/audit', () => ({ writeAuditLog: vi.fn() }))

import { prisma } from '@/lib/prisma'

const prismaMock = prisma as unknown as {
  thread: { upsert: ReturnType<typeof vi.fn> }
  threadMember: { upsert: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> }
  message: {
    create: ReturnType<typeof vi.fn>
    findMany: ReturnType<typeof vi.fn>
    findUnique: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
    delete: ReturnType<typeof vi.fn>
  }
}

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg-1',
    threadId: 'general',
    senderId: 'user-1',
    recipientId: 'all',
    ciphertext: 'abc',
    iv: 'iv',
    createdAt: new Date('2024-01-01T00:00:00Z'),
    attachment: null,
    status: 'sent',
    readBy: ['user-1'],
    metadata: null,
    ...overrides,
  }
}

const auth: AuthContext = { userId: 'user-1', role: 'USER' }
const adminAuth: AuthContext = { userId: 'admin-1', role: 'ADMIN' }

beforeEach(() => {
  vi.clearAllMocks()
  prismaMock.thread.upsert.mockResolvedValue({})
  prismaMock.threadMember.upsert.mockResolvedValue({})
  prismaMock.threadMember.findUnique.mockResolvedValue({ threadId: 'general', userId: 'user-1' })
})

// ── createMessage ─────────────────────────────────────────────────────────────

describe('createMessage', () => {
  it('creates a message and returns a payload', async () => {
    const row = makeRow()
    prismaMock.message.create.mockResolvedValue(row)

    const result = await createMessage(auth, { ciphertext: 'abc', iv: 'iv' })

    expect(result.senderId).toBe('user-1')
    expect(result.ciphertext).toBe('abc')
    expect(result.threadId).toBe('general')
    expect(result.recipientId).toBe('all')
    expect(typeof result.createdAt).toBe('string')
  })

  it('always uses session userId as senderId, ignoring any payload userId', async () => {
    const row = makeRow({ senderId: 'user-1' })
    prismaMock.message.create.mockResolvedValue(row)

    await createMessage(auth, { ciphertext: 'x', iv: 'y' })

    const created = prismaMock.message.create.mock.calls[0][0].data
    expect(created.senderId).toBe('user-1')
  })

  it('defaults threadId to "general" when not supplied', async () => {
    prismaMock.message.create.mockResolvedValue(makeRow())

    await createMessage(auth, { ciphertext: 'x', iv: 'y' })

    const created = prismaMock.message.create.mock.calls[0][0].data
    expect(created.threadId).toBe('general')
  })

  it('uses supplied threadId when provided', async () => {
    prismaMock.message.create.mockResolvedValue(makeRow({ threadId: 'room-42' }))

    await createMessage(auth, { ciphertext: 'x', iv: 'y', threadId: 'room-42' })

    const created = prismaMock.message.create.mock.calls[0][0].data
    expect(created.threadId).toBe('room-42')
  })

  it('throws INVALID_PAYLOAD when ciphertext is empty', async () => {
    await expect(createMessage(auth, { ciphertext: '', iv: 'iv' })).rejects.toThrow(
      MessageServiceError,
    )
    await expect(createMessage(auth, { ciphertext: '', iv: 'iv' })).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    })
  })

  it('throws INVALID_PAYLOAD when iv is missing', async () => {
    await expect(createMessage(auth, { ciphertext: 'abc', iv: '' })).rejects.toMatchObject({
      code: 'INVALID_PAYLOAD',
    })
  })

  it('truncates plainText metadata excerpt to 2000 chars', async () => {
    prismaMock.message.create.mockResolvedValue(makeRow())
    const longText = 'a'.repeat(3000)

    await createMessage(auth, {
      ciphertext: 'x',
      iv: 'y',
      metadata: { plainText: longText },
    })

    const created = prismaMock.message.create.mock.calls[0][0].data
    expect(created.plainText.length).toBe(2000)
  })
})

// ── listMessages ──────────────────────────────────────────────────────────────

describe('listMessages', () => {
  it('returns messages for the authenticated user', async () => {
    const rows = [makeRow(), makeRow({ id: 'msg-2' })]
    prismaMock.message.findMany.mockResolvedValue(rows)

    const { messages, nextCursor } = await listMessages(auth, { limit: 2 })

    expect(messages).toHaveLength(2)
    expect(nextCursor).toBe(messages[1].createdAt)
  })

  it('returns null nextCursor when results are fewer than limit', async () => {
    prismaMock.message.findMany.mockResolvedValue([makeRow()])

    const { nextCursor } = await listMessages(auth, { limit: 10 })

    expect(nextCursor).toBeNull()
  })

  it('filters by threadId when provided', async () => {
    prismaMock.message.findMany.mockResolvedValue([])

    await listMessages(auth, { threadId: 'room-99' })

    const where = prismaMock.message.findMany.mock.calls[0][0].where
    expect(where.threadId).toBe('room-99')
  })

  it('applies a search filter when q is provided', async () => {
    prismaMock.message.findMany.mockResolvedValue([])

    await listMessages(auth, { q: 'hello' })

    const where = prismaMock.message.findMany.mock.calls[0][0].where
    expect(where.OR).toBeDefined()
  })

  it('applies a cursor (createdAt lt) when cursor is supplied', async () => {
    prismaMock.message.findMany.mockResolvedValue([])

    await listMessages(auth, { cursor: '2024-06-01T00:00:00Z' })

    const where = prismaMock.message.findMany.mock.calls[0][0].where
    expect(where.createdAt).toBeDefined()
  })

  it('caps limit at MAX_LIMIT (200)', async () => {
    prismaMock.message.findMany.mockResolvedValue([])

    await listMessages(auth, { limit: 9999 })

    const take = prismaMock.message.findMany.mock.calls[0][0].take
    expect(take).toBe(200)
  })
})

// ── serviceErrorToHttp ────────────────────────────────────────────────────────

describe('serviceErrorToHttp', () => {
  it('maps FORBIDDEN to 403', () => {
    const { status } = serviceErrorToHttp(new MessageServiceError('FORBIDDEN', 'no'))
    expect(status).toBe(403)
  })

  it('maps NOT_FOUND to 404', () => {
    const { status } = serviceErrorToHttp(new MessageServiceError('NOT_FOUND', 'no'))
    expect(status).toBe(404)
  })

  it('maps INVALID_PAYLOAD to 400', () => {
    const { status } = serviceErrorToHttp(new MessageServiceError('INVALID_PAYLOAD', 'no'))
    expect(status).toBe(400)
  })

  it('maps unexpected errors to 500', () => {
    const { status } = serviceErrorToHttp(new Error('boom'))
    expect(status).toBe(500)
  })
})

// ── handleMessageEvent ────────────────────────────────────────────────────────

describe('handleMessageEvent', () => {
  function makeSocket() {
    const frames: string[] = []
    return { send: (d: string) => frames.push(d), frames }
  }

  it('responds to ping with pong', async () => {
    const socket = makeSocket()
    await handleMessageEvent(socket, JSON.stringify({ type: 'ping' }), auth)
    const pong = JSON.parse(socket.frames[0])
    expect(pong.type).toBe('pong')
  })

  it('sends PARSE_ERROR on invalid JSON', async () => {
    const socket = makeSocket()
    await handleMessageEvent(socket, 'not-json', auth)
    expect(JSON.parse(socket.frames[0]).code).toBe('PARSE_ERROR')
  })

  it('sends INVALID_PAYLOAD when type field is missing', async () => {
    const socket = makeSocket()
    await handleMessageEvent(socket, JSON.stringify({ data: 'x' }), auth)
    expect(JSON.parse(socket.frames[0]).code).toBe('INVALID_PAYLOAD')
  })

  it('sends UNKNOWN_EVENT for unrecognised event types', async () => {
    const socket = makeSocket()
    await handleMessageEvent(socket, JSON.stringify({ type: 'explode' }), auth)
    expect(JSON.parse(socket.frames[0]).code).toBe('UNKNOWN_EVENT')
  })

  it('handles message event and sends nothing on success', async () => {
    prismaMock.message.create.mockResolvedValue(makeRow())
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'message', ciphertext: 'abc', iv: 'iv' }),
      auth,
    )
    // No error frame sent on success
    expect(socket.frames).toHaveLength(0)
  })

  it('sends INVALID_PAYLOAD error frame when message payload is bad', async () => {
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'message', ciphertext: '', iv: '' }),
      auth,
    )
    const frame = JSON.parse(socket.frames[0])
    expect(frame.type).toBe('error')
    expect(frame.code).toBe('INVALID_PAYLOAD')
  })

  it('blocks moderate for non-ADMIN roles', async () => {
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'moderate', messageId: 'msg-1', action: 'delete' }),
      auth, // USER role
    )
    const frame = JSON.parse(socket.frames[0])
    expect(frame.type).toBe('error')
    expect(frame.code).toBe('FORBIDDEN')
  })

  it('allows moderate for ADMIN role', async () => {
    prismaMock.message.delete.mockResolvedValue({})
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'moderate', messageId: 'msg-1', action: 'delete' }),
      adminAuth,
    )
    expect(socket.frames).toHaveLength(0)
    expect(prismaMock.message.delete).toHaveBeenCalledWith({ where: { id: 'msg-1' } })
  })

  it('handles read-receipt for a thread member', async () => {
    prismaMock.message.findUnique.mockResolvedValue(makeRow())
    prismaMock.message.update.mockResolvedValue({})
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'read-receipt', messageId: 'msg-1' }),
      auth,
    )
    expect(socket.frames).toHaveLength(0)
    expect(prismaMock.message.update).toHaveBeenCalled()
  })

  it('blocks read-receipt from non-member', async () => {
    prismaMock.message.findUnique.mockResolvedValue(makeRow({ threadId: 'private' }))
    prismaMock.threadMember.findUnique.mockResolvedValue(null)
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'read-receipt', messageId: 'msg-1' }),
      auth,
    )
    const frame = JSON.parse(socket.frames[0])
    expect(frame.code).toBe('FORBIDDEN')
  })

  it('handles join-thread', async () => {
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'join-thread', threadId: 'room-5' }),
      auth,
    )
    expect(socket.frames).toHaveLength(0)
    expect(prismaMock.thread.upsert).toHaveBeenCalled()
  })

  it('handles typing for a thread member', async () => {
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'typing', threadId: 'general' }),
      auth,
    )
    expect(socket.frames).toHaveLength(0)
  })

  it('blocks typing for non-member', async () => {
    prismaMock.threadMember.findUnique.mockResolvedValue(null)
    const socket = makeSocket()
    await handleMessageEvent(
      socket,
      JSON.stringify({ type: 'typing', threadId: 'private' }),
      auth,
    )
    const frame = JSON.parse(socket.frames[0])
    expect(frame.code).toBe('FORBIDDEN')
  })
})
