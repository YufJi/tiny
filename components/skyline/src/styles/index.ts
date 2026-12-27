import { SKYLINE_BASE_STYLES } from './base'
import { SKYLINE_BUTTON_STYLES } from './button'
import { SKYLINE_FORM_CONTROL_STYLES } from './form-controls'
import { SKYLINE_OVERLAY_FEEDBACK_STYLES } from './overlay-feedback'

/**
 * Default WeChat 3.17.5 Skyline built-in component styles injected by the host
 * glue layer at scope 0 ahead of user `app.wxss` so user stylesheets always win.
 */
export const SKYLINE_BUILTIN_COMPONENT_STYLES = [
  SKYLINE_BASE_STYLES,
  SKYLINE_BUTTON_STYLES,
  SKYLINE_FORM_CONTROL_STYLES,
  SKYLINE_OVERLAY_FEEDBACK_STYLES,
].join('\n')
