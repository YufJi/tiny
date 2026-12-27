import { DIAGNOSTIC_CODES } from '@tiny-devkit/manifest'
import type { ApiHost, ApiContext } from './context'
import { callHost, runApi } from './run-api'

/**
 * Device, clipboard, settings, authorization and session APIs.
 *
 * Some of these are honest stubs in the P0 surface (profile, login, authorize,
 * checkSession): they keep the call shape and report what actually happened
 * through diagnostics instead of pretending to own an identity system.
 */
export function createDeviceApi(context: ApiContext): ApiHost {
  const warnStub = (code: string, message: string) => {
    context.connection.sendDiagnostic('warn', { code, message }, context.pageId)
  }
  return {
    setClipboardData: (params: unknown = {}) => runApi(
      params,
      'setClipboardData',
      () => callHost(context, 'clipboard.set', params as Record<string, unknown>),
    ),
    getClipboardData: (params: unknown = {}) => runApi(
      params,
      'getClipboardData',
      () => callHost(context, 'clipboard.get'),
    ),
    vibrateShort: (params: unknown = {}) => runApi(
      params,
      'vibrateShort',
      () => callHost(context, 'device.vibrate', { duration: 15 }),
    ),
    vibrateLong: (params: unknown = {}) => runApi(
      params,
      'vibrateLong',
      () => callHost(context, 'device.vibrate', { duration: 400 }),
    ),
    scanCode: (params: unknown = {}) => runApi(params, 'scanCode', () => callHost(
      context,
      'device.scanCode',
      params as Record<string, unknown>,
    )),
    getScreenRecordingState: (params: unknown = {}) => runApi(
      params,
      'getScreenRecordingState',
      async () => ({
        ...(await callHost(context, 'device.screenRecording') as Record<string, unknown>),
      }),
    ),
    checkIsOpenAccessibility: (params: unknown = {}) => runApi(
      params,
      'checkIsOpenAccessibility',
      async () => ({
        ...(await callHost(context, 'device.accessibility') as Record<string, unknown>),
      }),
    ),
    setEnableDebug: (params: unknown = {}) => runApi(params, 'setEnableDebug', () => callHost(
      context,
      'device.debugMode',
      { enableDebug: (params as { enableDebug?: unknown }).enableDebug !== false },
    )),
    getScreenBrightness: (params: unknown = {}) => runApi(params, 'getScreenBrightness', () => (
      callHost(context, 'screen.getBrightness')
    )),
    setScreenBrightness: (params: unknown = {}) => runApi(params, 'setScreenBrightness', () => (
      callHost(context, 'screen.setBrightness', { value: Number((params as { value?: unknown }).value ?? 0) })
    )),
    setKeepScreenOn: (params: unknown = {}) => runApi(
      params,
      'setKeepScreenOn',
      () => callHost(context, 'device.keepScreenOn', {
        keepScreenOn: (params as { keepScreenOn?: unknown }).keepScreenOn !== false,
      }),
    ),
    getSetting: (params: unknown = {}) => runApi(
      params,
      'getSetting',
      () => callHost(context, 'settings.get'),
    ),
    openSetting: (params: unknown = {}) => runApi(
      params,
      'openSetting',
      () => callHost(context, 'settings.open'),
    ),
    authorize: (params: unknown = {}) => runApi(
      params,
      'authorize',
      () => callHost(context, 'identity.authorize', params as Record<string, unknown>),
    ),
    checkSession: (params: unknown = {}) => runApi(
      params,
      'checkSession',
      () => callHost(context, 'identity.checkSession'),
    ),
    login: (params: unknown = {}) => {
      warnStub(
        DIAGNOSTIC_CODES.API_LOGIN_STUB,
        `${context.apiName}.login returns the host identity mock code; no session is created.`,
      )
      return runApi(params, 'login', () => callHost(context, 'login'))
    },
    getUserProfile: (params: unknown = {}) => {
      warnStub(
        DIAGNOSTIC_CODES.API_PROFILE_STUB,
        `${context.apiName}.getUserProfile returns the host identity mock profile.`,
      )
      return runApi(params, 'getUserProfile', () => callHost(context, 'profile.get'))
    },
    getUserInfo: (params: unknown = {}) => {
      warnStub(
        DIAGNOSTIC_CODES.API_PROFILE_STUB,
        `${context.apiName}.getUserInfo returns the host identity mock profile.`,
      )
      return runApi(params, 'getUserInfo', () => callHost(context, 'profile.get'))
    },
  }
}
