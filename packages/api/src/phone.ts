import type { ApiContext, ApiHost } from './context'
import { callHost, runApi } from './run-api'

/**
 * Native communication APIs: phone call, SMS composer, contact and calendar
 * entries. The iOS host drives the system UI; other hosts fail honestly
 * because they cannot place calls or write the address book.
 */
export function createPhoneApi(context: ApiContext): ApiHost {
  return {
    makePhoneCall: (params: unknown = {}) => runApi(params, 'makePhoneCall', () => callHost(
      context,
      'device.phoneCall',
      { phoneNumber: String((params as { phoneNumber?: unknown }).phoneNumber ?? '') },
    )),
    sendSms: (params: unknown = {}) => runApi(params, 'sendSms', () => {
      const options = (params ?? {}) as { phoneNumber?: unknown; content?: unknown }
      return callHost(context, 'device.sms', {
        phoneNumber: String(options.phoneNumber ?? ''),
        content: String(options.content ?? ''),
      })
    }),
    addPhoneContact: (params: unknown = {}) => runApi(params, 'addPhoneContact', () => (
      callHost(context, 'device.addContact', params as Record<string, unknown>)
    )),
    addPhoneCalendar: (params: unknown = {}) => runApi(params, 'addPhoneCalendar', () => (
      callHost(context, 'device.addCalendar', { ...(params as Record<string, unknown>), repeat: false })
    )),
    addPhoneRepeatCalendar: (params: unknown = {}) => runApi(params, 'addPhoneRepeatCalendar', () => (
      callHost(context, 'device.addCalendar', { ...(params as Record<string, unknown>), repeat: true })
    )),
  }
}
