import { describe, expect, test } from 'vitest'
import type { ApiContext } from '../src'
import { createApiHost } from '../src'

function createHost(handlers: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = []
  const connection = {
    sendDiagnostic: () => undefined,
    call: (domain: string, method: string, params: Record<string, unknown> = {}) => {
      calls.push({ method, params })
      return Promise.resolve(handlers[method]?.(params) ?? { errMsg: `${method}:ok` })
    },
    callSync: () => undefined,
  }
  const context = {
    connection,
    apiName: 'wx',
    apiNamespaces: ['wx'],
    launchOptions: {},
    getCurrentPagePath: () => 'pages/index/index',
    pageId: 'page-1',
  } as unknown as ApiContext
  return {
    host: createApiHost(context) as unknown as Record<string, (...args: unknown[]) => any>,
    calls,
  }
}

describe('phone, SMS, contacts and calendar', () => {
  test('makePhoneCall forwards the number', async () => {
    const { host, calls } = createHost()
    await host.makePhoneCall({ phoneNumber: '+86 138 0000 0000' })
    expect(calls[0]).toMatchObject({
      method: 'device.phoneCall',
      params: { phoneNumber: '+86 138 0000 0000' },
    })
  })

  test('sendSms forwards recipients and body', async () => {
    const { host, calls } = createHost()
    await host.sendSms({ phoneNumber: '10086', content: 'hello' })
    expect(calls[0]).toMatchObject({
      method: 'device.sms',
      params: { phoneNumber: '10086', content: 'hello' },
    })
  })

  test('calendar APIs set the repeat flag', async () => {
    const { host, calls } = createHost()
    await host.addPhoneCalendar({ title: 'once', startTime: 1_700_000_000_000 })
    await host.addPhoneRepeatCalendar({ title: 'daily', startTime: 1_700_000_000_000, repeatInterval: 'day' })
    expect(calls[0].params).toMatchObject({ repeat: false, title: 'once' })
    expect(calls[1].params).toMatchObject({ repeat: true, repeatInterval: 'day' })
  })

  test('addPhoneContact forwards the contact fields', async () => {
    const { host, calls } = createHost()
    await host.addPhoneContact({ firstName: 'Tiny', lastName: 'Host', mobilePhoneNumber: '13800000000' })
    expect(calls[0].method).toBe('device.addContact')
    expect(calls[0].params).toMatchObject({ firstName: 'Tiny', lastName: 'Host' })
  })
})
